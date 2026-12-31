-- Phase 1 preservation hold. No row changes. Actual production application requires separate verified backup, current live schema/cron audit and owner approval.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
LOCK TABLE public.presets_v2,public.preset_versions_v2,public.preset_version_refs_v2,public.preset_version_content_refs_v2,public.preset_payloads_v2,kessho_studio_privacy.kessho_studio_private_payloads_v1 IN ACCESS EXCLUSIVE MODE;
DO $preflight$
BEGIN
 IF public.kessho_studio_private_presets_ready_v1() IS DISTINCT FROM TRUE
 OR pg_catalog.to_regprocedure('public.kessho_studio_preservation_ready_v1()') IS NOT NULL
 OR EXISTS (
  SELECT 1 FROM (VALUES
    ('kessho_studio_privacy.kessho_studio_save_private_graph_v1(jsonb,jsonb,jsonb,jsonb)','325430247207983efa9752bb01f4abe4',TRUE,'search_path=""'),
    ('public.kessho_assert_payload_hash_kind_consistency()','9255b89548a040043a53cc730329e240',FALSE,'search_path=public'),
    ('public.kessho_guard_preset_hard_delete_v2()','5568ec10e72dca91bfd8b091fdfeab7c',FALSE,NULL::text),
    ('public.kessho_guard_preset_recycle_update_v2()','d9d0deb2052280e9ce974a432693e067',FALSE,NULL::text),
    ('public.kessho_prune_internal_after_preset_delete_v2()','3a01594455376d2c6a618832a387ff1f',TRUE,'search_path=public'),
    ('public.kessho_prune_internal_derived_v2()','5cba5a31009e06c2a77044460fe99c5d',TRUE,'search_path=public'),
    ('public.kessho_prune_preset_versions_v2(integer)','3952d7a307702314cfedb716517bfefb',TRUE,'search_path=public'),
    ('public.kessho_purge_deleted_presets_v2(boolean,interval,interval,integer)','7323e193cf73816e0728e2b8f0a1d0f9',TRUE,'search_path=public'),
    ('public.kessho_purge_recycled_presets_v2(boolean,interval,integer)','e6cefb349babb41127373e5a21d5ca60',TRUE,'search_path=public'),
    ('public.kessho_rebase_orphaned_patch_version_v2()','81b3dc87997e636094292c53506de7b4',FALSE,'search_path=public'),
    ('public.kessho_run_preset_lifecycle_maintenance_v2()','33fac25d963f7c46be1d3e3038200012',TRUE,'search_path=public'),
    ('public.kessho_run_preset_storage_maintenance_v2(boolean,integer)','809f7faf74bfcdf11790c13c9f6b985f',TRUE,'search_path=""'),
    ('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb)','90193fb5bd3547cf873af2a1cfc2f7a8',TRUE,'search_path=public'),
    ('public.kessho_soft_delete_preset_v2(uuid)','142093abebf50abb3cdab86d57478d93',TRUE,'search_path=public'),
    ('public.kessho_studio_private_presets_ready_v1()','178735721006087d1f1e44a8d9add36e',TRUE,'search_path=""'),
    ('public.rollup_latest_version_v2()','2b4d81e41151b66c1aa483d3f9dd9d53',FALSE,NULL::text),
    ('public.set_preset_payload_bytes_v2()','8b14e8838186ecac7a8cdfdf1d2eba37',FALSE,NULL::text),
    ('public.touch_preset_updated_at_v2()','9b1889f56258bf9d6554213c05019c76',FALSE,NULL::text)
  ) e(sig,body_hash,definer,path)
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.sig)
  WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc) IS DISTINCT FROM e.body_hash
     OR p.prosecdef IS DISTINCT FROM e.definer OR p.proconfig IS DISTINCT FROM (CASE WHEN e.path IS NULL THEN NULL ELSE ARRAY[e.path] END))
 THEN RAISE EXCEPTION 'Unexpected exact R6/maintenance source; preservation migration not applied'; END IF;
END;
$preflight$;

CREATE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $guard$
BEGIN
  RAISE EXCEPTION 'Kessho preservation hold: physical deletion or truncate is disabled on %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$guard$;

CREATE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_mutation_v1()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $guard$
BEGIN
  IF TG_TABLE_NAME = 'preset_versions_v2' THEN
    -- Preserve exact musical history. The existing auth FK may null only creator metadata.
    IF pg_catalog.to_jsonb(NEW) IS DISTINCT FROM pg_catalog.to_jsonb(OLD)
       AND NOT (OLD.created_by IS NOT NULL AND NEW.created_by IS NULL
          AND (pg_catalog.to_jsonb(NEW)-'created_by') IS NOT DISTINCT FROM (pg_catalog.to_jsonb(OLD)-'created_by')) THEN
      RAISE EXCEPTION 'Kessho preservation hold: immutable preset version cannot be rewritten';
    END IF;
  ELSIF TG_TABLE_NAME = 'preset_payloads_v2' THEN
    -- Existing cache-access timestamps and derived byte counts remain writable.
    IF (pg_catalog.to_jsonb(NEW)-ARRAY['last_seen_at','payload_bytes']) IS DISTINCT FROM
       (pg_catalog.to_jsonb(OLD)-ARRAY['last_seen_at','payload_bytes']) THEN
      RAISE EXCEPTION 'Kessho preservation hold: immutable preset payload cannot be rewritten';
    END IF;
  ELSIF pg_catalog.to_jsonb(NEW) IS DISTINCT FROM pg_catalog.to_jsonb(OLD) THEN
    RAISE EXCEPTION 'Kessho preservation hold: immutable preset dependency or private provenance cannot be rewritten';
  END IF;
  RETURN NEW;
END;
$guard$;

CREATE FUNCTION kessho_studio_privacy.kessho_preservation_referenced_trash_v1()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $guard$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.preset_version_refs_v2 r
    JOIN public.preset_versions_v2 v ON v.id=r.version_id
    WHERE r.target_preset_id=OLD.id AND v.preset_id<>OLD.id) THEN
    RAISE EXCEPTION 'Cannot recycle preset: retained historical versions still reference it; restore or keep this sound until exact-revision migration';
  END IF;
  RETURN NEW;
END;
$guard$;

REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_preservation_forbid_mutation_v1() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_preservation_referenced_trash_v1() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER kessho_preservation_forbid_delete_v1 BEFORE DELETE OR TRUNCATE ON public.presets_v2 FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1();
ALTER TABLE public.presets_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_delete_v1;

CREATE TRIGGER kessho_preservation_forbid_delete_v1 BEFORE DELETE OR TRUNCATE ON public.preset_versions_v2 FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1();
ALTER TABLE public.preset_versions_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_delete_v1;

CREATE TRIGGER kessho_preservation_forbid_mutation_v1 BEFORE UPDATE ON public.preset_versions_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_mutation_v1();
ALTER TABLE public.preset_versions_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_mutation_v1;

CREATE TRIGGER kessho_preservation_forbid_delete_v1 BEFORE DELETE OR TRUNCATE ON public.preset_version_refs_v2 FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1();
ALTER TABLE public.preset_version_refs_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_delete_v1;

CREATE TRIGGER kessho_preservation_forbid_mutation_v1 BEFORE UPDATE ON public.preset_version_refs_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_mutation_v1();
ALTER TABLE public.preset_version_refs_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_mutation_v1;

CREATE TRIGGER kessho_preservation_forbid_delete_v1 BEFORE DELETE OR TRUNCATE ON public.preset_version_content_refs_v2 FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1();
ALTER TABLE public.preset_version_content_refs_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_delete_v1;

CREATE TRIGGER kessho_preservation_forbid_mutation_v1 BEFORE UPDATE ON public.preset_version_content_refs_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_mutation_v1();
ALTER TABLE public.preset_version_content_refs_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_mutation_v1;

CREATE TRIGGER kessho_preservation_forbid_delete_v1 BEFORE DELETE OR TRUNCATE ON public.preset_payloads_v2 FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1();
ALTER TABLE public.preset_payloads_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_delete_v1;

CREATE TRIGGER kessho_preservation_forbid_mutation_v1 BEFORE UPDATE ON public.preset_payloads_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_mutation_v1();
ALTER TABLE public.preset_payloads_v2 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_mutation_v1;

CREATE TRIGGER kessho_preservation_forbid_delete_v1 BEFORE DELETE OR TRUNCATE ON kessho_studio_privacy.kessho_studio_private_payloads_v1 FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_delete_v1();
ALTER TABLE kessho_studio_privacy.kessho_studio_private_payloads_v1 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_delete_v1;

CREATE TRIGGER kessho_preservation_forbid_mutation_v1 BEFORE UPDATE ON kessho_studio_privacy.kessho_studio_private_payloads_v1 FOR EACH ROW EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_forbid_mutation_v1();
ALTER TABLE kessho_studio_privacy.kessho_studio_private_payloads_v1 ENABLE ALWAYS TRIGGER kessho_preservation_forbid_mutation_v1;

CREATE TRIGGER kessho_preservation_referenced_trash_v1 BEFORE UPDATE ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_privacy.kessho_preservation_referenced_trash_v1();
ALTER TABLE public.presets_v2 ENABLE ALWAYS TRIGGER kessho_preservation_referenced_trash_v1;

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.presets_v2,public.preset_versions_v2,public.preset_version_refs_v2,public.preset_version_content_refs_v2,public.preset_payloads_v2,kessho_studio_privacy.kessho_studio_private_payloads_v1 FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.kessho_studio_preservation_ready_v1()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = ''
AS $ready$
 SELECT COALESCE(NOT EXISTS (
   SELECT 1 FROM (VALUES
    ('kessho_studio_privacy.kessho_preservation_forbid_delete_v1()','e5d4bdb2cbbb75c487da32e762edc964',FALSE,'search_path=""'),
    ('kessho_studio_privacy.kessho_preservation_forbid_mutation_v1()','37a1ccc578ab25f50957e4caf1e27637',FALSE,'search_path=""'),
    ('kessho_studio_privacy.kessho_preservation_referenced_trash_v1()','b22a6437d9fb9351bb7098655b8bb30e',TRUE,'search_path=""'),
    ('kessho_studio_privacy.kessho_studio_save_private_graph_v1(jsonb,jsonb,jsonb,jsonb)','77d06c3c6027042c98b7253f2507f42c',TRUE,'search_path=""'),
    ('public.kessho_assert_payload_hash_kind_consistency()','9255b89548a040043a53cc730329e240',FALSE,'search_path=public'),
    ('public.kessho_guard_preset_hard_delete_v2()','5568ec10e72dca91bfd8b091fdfeab7c',FALSE,NULL::text),
    ('public.kessho_guard_preset_recycle_update_v2()','d9d0deb2052280e9ce974a432693e067',FALSE,NULL::text),
    ('public.kessho_prune_internal_after_preset_delete_v2()','3a01594455376d2c6a618832a387ff1f',TRUE,'search_path=public'),
    ('public.kessho_prune_internal_derived_v2()','cca503dadf45c6b74eb50e10d6d005fa',TRUE,'search_path=public'),
    ('public.kessho_prune_preset_versions_v2(integer)','09fa6094f5b8636782e3be40a07712ff',TRUE,'search_path=public'),
    ('public.kessho_purge_deleted_presets_v2(boolean,interval,interval,integer)','f9cf3c6421bdc43edbd8e91802afca7e',TRUE,'search_path=public'),
    ('public.kessho_purge_recycled_presets_v2(boolean,interval,integer)','240e7696dc02c65c796f4a1949e44785',TRUE,'search_path=public'),
    ('public.kessho_rebase_orphaned_patch_version_v2()','81b3dc87997e636094292c53506de7b4',FALSE,'search_path=public'),
    ('public.kessho_run_preset_lifecycle_maintenance_v2()','68332a820077a07cb792e0a396ae4b0d',TRUE,'search_path=public'),
    ('public.kessho_run_preset_storage_maintenance_v2(boolean,integer)','86e8ce2215044999cfe16173c067c8b6',TRUE,'search_path=""'),
    ('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb)','f2e05f6d92783f8133b393da877ed5e9',TRUE,'search_path=public'),
    ('public.kessho_soft_delete_preset_v2(uuid)','e9d511c91f78c6dc5195a57635fcb978',TRUE,'search_path=public'),
    ('public.kessho_studio_private_presets_ready_v1()','910a680a1aaab8ea7efab0b128bb0662',TRUE,'search_path=""'),
    ('public.rollup_latest_version_v2()','2b4d81e41151b66c1aa483d3f9dd9d53',FALSE,NULL::text),
    ('public.set_preset_payload_bytes_v2()','8b14e8838186ecac7a8cdfdf1d2eba37',FALSE,NULL::text),
    ('public.touch_preset_updated_at_v2()','9b1889f56258bf9d6554213c05019c76',FALSE,NULL::text)
   ) e(sig,body_hash,definer,path)
   LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.sig)
   WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc) IS DISTINCT FROM e.body_hash
     OR p.prosecdef IS DISTINCT FROM e.definer OR p.proconfig IS DISTINCT FROM (CASE WHEN e.path IS NULL THEN NULL ELSE ARRAY[e.path] END))
 AND NOT EXISTS (
   SELECT 1 FROM (VALUES
    ('public.presets_v2','kessho_preservation_forbid_delete_v1',42,'kessho_studio_privacy.kessho_preservation_forbid_delete_v1()'),
    ('public.preset_versions_v2','kessho_preservation_forbid_delete_v1',42,'kessho_studio_privacy.kessho_preservation_forbid_delete_v1()'),
    ('public.preset_versions_v2','kessho_preservation_forbid_mutation_v1',19,'kessho_studio_privacy.kessho_preservation_forbid_mutation_v1()'),
    ('public.preset_version_refs_v2','kessho_preservation_forbid_delete_v1',42,'kessho_studio_privacy.kessho_preservation_forbid_delete_v1()'),
    ('public.preset_version_refs_v2','kessho_preservation_forbid_mutation_v1',19,'kessho_studio_privacy.kessho_preservation_forbid_mutation_v1()'),
    ('public.preset_version_content_refs_v2','kessho_preservation_forbid_delete_v1',42,'kessho_studio_privacy.kessho_preservation_forbid_delete_v1()'),
    ('public.preset_version_content_refs_v2','kessho_preservation_forbid_mutation_v1',19,'kessho_studio_privacy.kessho_preservation_forbid_mutation_v1()'),
    ('public.preset_payloads_v2','kessho_preservation_forbid_delete_v1',42,'kessho_studio_privacy.kessho_preservation_forbid_delete_v1()'),
    ('public.preset_payloads_v2','kessho_preservation_forbid_mutation_v1',19,'kessho_studio_privacy.kessho_preservation_forbid_mutation_v1()'),
    ('kessho_studio_privacy.kessho_studio_private_payloads_v1','kessho_preservation_forbid_delete_v1',42,'kessho_studio_privacy.kessho_preservation_forbid_delete_v1()'),
    ('kessho_studio_privacy.kessho_studio_private_payloads_v1','kessho_preservation_forbid_mutation_v1',19,'kessho_studio_privacy.kessho_preservation_forbid_mutation_v1()'),
    ('public.presets_v2','kessho_preservation_referenced_trash_v1',19,'kessho_studio_privacy.kessho_preservation_referenced_trash_v1()')
   ) e(rel,n,kind,fn)
   LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(e.rel) AND t.tgname=e.n
   WHERE t.oid IS NULL OR t.tgenabled IS DISTINCT FROM 'A'::"char" OR t.tgtype::integer IS DISTINCT FROM e.kind
     OR t.tgfoid IS DISTINCT FROM pg_catalog.to_regprocedure(e.fn) OR t.tgisinternal OR t.tgnargs<>0
     OR t.tgqual IS NOT NULL OR t.tgconstraint<>0 OR t.tgattr::text<>'')
 AND (SELECT count(*) FROM pg_catalog.pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN (SELECT pg_catalog.to_regclass(rel) FROM unnest(ARRAY['public.presets_v2','public.preset_versions_v2','public.preset_version_refs_v2','public.preset_version_content_refs_v2','public.preset_payloads_v2','kessho_studio_privacy.kessho_studio_private_payloads_v1']) rel))=20
 AND NOT EXISTS (SELECT 1 FROM (VALUES
    ('public.preset_payloads_v2','preset_payloads_v2_hash_kind_consistency','CREATE TRIGGER preset_payloads_v2_hash_kind_consistency BEFORE INSERT OR UPDATE OF hash, payload_kind ON public.preset_payloads_v2 FOR EACH ROW EXECUTE FUNCTION public.kessho_assert_payload_hash_kind_consistency()'),
    ('public.preset_payloads_v2','preset_payloads_v2_set_bytes','CREATE TRIGGER preset_payloads_v2_set_bytes BEFORE INSERT OR UPDATE ON public.preset_payloads_v2 FOR EACH ROW EXECUTE FUNCTION public.set_preset_payload_bytes_v2()'),
    ('public.preset_versions_v2','preset_versions_v2_rebase_orphaned_patch','CREATE TRIGGER preset_versions_v2_rebase_orphaned_patch BEFORE UPDATE OF parent_version_id ON public.preset_versions_v2 FOR EACH ROW EXECUTE FUNCTION public.kessho_rebase_orphaned_patch_version_v2()'),
    ('public.preset_versions_v2','preset_versions_v2_rollup_latest','CREATE TRIGGER preset_versions_v2_rollup_latest AFTER INSERT ON public.preset_versions_v2 FOR EACH ROW EXECUTE FUNCTION public.rollup_latest_version_v2()'),
    ('public.presets_v2','presets_v2_guard_hard_delete','CREATE TRIGGER presets_v2_guard_hard_delete BEFORE DELETE ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION public.kessho_guard_preset_hard_delete_v2()'),
    ('public.presets_v2','presets_v2_guard_recycle_update','CREATE TRIGGER presets_v2_guard_recycle_update BEFORE UPDATE OF deleted_at ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION public.kessho_guard_preset_recycle_update_v2()'),
    ('public.presets_v2','presets_v2_prune_internal_after_delete','CREATE TRIGGER presets_v2_prune_internal_after_delete AFTER DELETE ON public.presets_v2 FOR EACH STATEMENT EXECUTE FUNCTION public.kessho_prune_internal_after_preset_delete_v2()'),
    ('public.presets_v2','presets_v2_touch_updated_at','CREATE TRIGGER presets_v2_touch_updated_at BEFORE UPDATE ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION public.touch_preset_updated_at_v2()')
 ) e(rel,n,definition) LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(e.rel) AND t.tgname=e.n
 WHERE t.oid IS NULL OR t.tgenabled IS DISTINCT FROM 'O'::"char" OR t.tgisinternal OR pg_catalog.pg_get_triggerdef(t.oid) IS DISTINCT FROM e.definition)
 AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['public.presets_v2','public.preset_versions_v2','public.preset_version_refs_v2','public.preset_version_content_refs_v2','public.preset_payloads_v2','kessho_studio_privacy.kessho_studio_private_payloads_v1']) rel
 CROSS JOIN unnest(ARRAY['anon','authenticated']) actor WHERE pg_catalog.has_table_privilege(actor,rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='kessho_studio_privacy' AND p.proname LIKE 'kessho_preservation_%'
      AND (pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')))
 AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
    'public.kessho_prune_internal_derived_v2()',
    'public.kessho_purge_deleted_presets_v2(boolean,interval,interval,integer)',
    'public.kessho_purge_recycled_presets_v2(boolean,interval,integer)',
    'public.kessho_run_preset_storage_maintenance_v2(boolean,integer)',
    'public.kessho_run_preset_lifecycle_maintenance_v2()',
    'public.kessho_prune_preset_versions_v2(integer)'
 ]) sig WHERE pg_catalog.has_function_privilege('anon',sig,'EXECUTE') OR pg_catalog.has_function_privilege('authenticated',sig,'EXECUTE')),
 FALSE);
$ready$;

REVOKE EXECUTE ON FUNCTION public.kessho_studio_preservation_ready_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.kessho_studio_preservation_ready_v1() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.kessho_save_preset_v2(identity_payload jsonb, version_payload jsonb, payloads_payload jsonb DEFAULT '[]'::jsonb, refs_payload jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  target_preset_id UUID := NULLIF(identity_payload->>'id', '')::UUID;
  target_scope TEXT := NULLIF(identity_payload->>'scope', '');
  target_owner_key TEXT := 'public';
  target_type public.preset_level_v2 := NULLIF(identity_payload->>'type', '')::public.preset_level_v2;
  target_name TEXT := NULLIF(identity_payload->>'name', '');
  target_tags TEXT[] := ARRAY[]::TEXT[];
  target_visibility public.preset_visibility_v2 := 'public'::public.preset_visibility_v2;
  target_is_internal_derived BOOLEAN := FALSE;
  target_version_no INTEGER := NULLIF(version_payload->>'version_no', '')::INTEGER;
  version_created_at TIMESTAMPTZ := COALESCE(NULLIF(version_payload->>'created_at', '')::TIMESTAMPTZ, now());
  preset_row public.presets_v2%ROWTYPE;
  version_row public.preset_versions_v2%ROWTYPE;
  payload_row JSONB;
  ref_row JSONB;
  ref_target_id UUID;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to save presets';
  END IF;
  IF NOT public.kessho_studio_preservation_ready_v1() THEN
    RAISE EXCEPTION 'Preset preservation capability unavailable';
  END IF;

  IF target_type IS NULL THEN
    RAISE EXCEPTION 'Preset type is required';
  END IF;

  IF target_name IS NULL THEN
    RAISE EXCEPTION 'Preset name is required';
  END IF;

  IF target_version_no IS NULL OR target_version_no < 1 THEN
    RAISE EXCEPTION 'Preset version_no must be >= 1';
  END IF;

  IF identity_payload ? 'tags' AND jsonb_typeof(identity_payload->'tags') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Preset tags must be an array';
  END IF;

  target_tags := COALESCE(
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(identity_payload->'tags', '[]'::jsonb))),
    ARRAY[]::TEXT[]
  );
  target_is_internal_derived := target_name LIKE '__derived__/%' OR 'internal-derived' = ANY(target_tags);
  target_visibility := COALESCE(
    NULLIF(identity_payload->>'visibility', '')::public.preset_visibility_v2,
    'public'::public.preset_visibility_v2
  );

  IF target_visibility = 'private'::public.preset_visibility_v2 AND NOT target_is_internal_derived THEN
    target_visibility := 'public'::public.preset_visibility_v2;
  END IF;

  IF identity_payload->>'visibility' = 'private' AND
     (COALESCE(identity_payload->>'owner_key','') LIKE 'user:%' OR NULLIF(identity_payload->>'owner_user_id','') IS NOT NULL) THEN
    RAISE EXCEPTION 'Owner-private saves must use the Studio private preset RPC';
  END IF;

  IF jsonb_typeof(payloads_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'payloads_payload must be an array';
  END IF;

  IF jsonb_typeof(refs_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'refs_payload must be an array';
  END IF;

  FOR payload_row IN SELECT value FROM jsonb_array_elements(payloads_payload)
  LOOP
    IF payload_row->>'hash' IS NULL OR payload_row->>'hash' !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Invalid preset payload hash';
    END IF;

    IF payload_row->>'payload_kind' NOT IN ('override', 'metadata', 'resolved', 'patch', 'refs_override') THEN
      RAISE EXCEPTION 'Invalid preset payload kind: %', payload_row->>'payload_kind';
    END IF;

    PERFORM public.kessho_assert_payload_hash_matches(
      payload_row->>'hash',
      COALESCE(payload_row->'payload', '{}'::jsonb)
    );

    INSERT INTO public.preset_payloads_v2(hash, payload_kind, payload)
    VALUES (
      payload_row->>'hash',
      payload_row->>'payload_kind',
      COALESCE(payload_row->'payload', '{}'::jsonb)
    )
    ON CONFLICT (hash) DO UPDATE
      SET last_seen_at = now()
      WHERE public.preset_payloads_v2.last_seen_at < now() - INTERVAL '7 days';
  END LOOP;

  IF NULLIF(identity_payload->>'forked_from', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.presets_v2 fork_source
    WHERE fork_source.id = (identity_payload->>'forked_from')::UUID
      AND fork_source.owner_key = 'public'
  ) THEN
    RAISE EXCEPTION 'Preset fork source is unavailable';
  END IF;

  IF target_preset_id IS NOT NULL THEN
    SELECT *
      INTO preset_row
      FROM public.presets_v2
     WHERE id = target_preset_id
       AND deleted_at IS NULL
       AND owner_key = target_owner_key
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Preset % does not exist, is recycled, or is not in the shared namespace', target_preset_id;
    END IF;
  ELSE
    SELECT *
      INTO preset_row
      FROM public.presets_v2
     WHERE deleted_at IS NULL
       AND owner_key = target_owner_key
       AND type = target_type
       AND COALESCE(scope, '') = COALESCE(target_scope, '')
       AND name_key = lower(btrim(target_name))
     ORDER BY updated_at DESC
     LIMIT 1
     FOR UPDATE;
  END IF;

  IF FOUND THEN
    UPDATE public.presets_v2
       SET owner_key = target_owner_key,
           owner_user_id = NULL,
           type = target_type,
           scope = target_scope,
           name = target_name,
           author = COALESCE(NULLIF(identity_payload->>'author', ''), author),
           library = COALESCE(NULLIF(identity_payload->>'library', '')::public.preset_library_v2, library),
           creator = identity_payload->>'creator',
           description = identity_payload->>'description',
           tags = target_tags,
           visibility = target_visibility,
           family_name = identity_payload->>'family_name',
           variant_name = identity_payload->>'variant_name',
           variant_rank = NULLIF(identity_payload->>'variant_rank', '')::INTEGER,
           forked_from = NULLIF(identity_payload->>'forked_from', '')::UUID,
           rating = NULLIF(identity_payload->>'rating', '')::SMALLINT
     WHERE id = preset_row.id
     RETURNING * INTO preset_row;
  ELSE
    INSERT INTO public.presets_v2(
      owner_key,
      owner_user_id,
      type,
      scope,
      name,
      author,
      library,
      creator,
      description,
      tags,
      visibility,
      family_name,
      variant_name,
      variant_rank,
      forked_from,
      rating
    )
    VALUES (
      target_owner_key,
      NULL,
      target_type,
      target_scope,
      target_name,
      COALESCE(NULLIF(identity_payload->>'author', ''), 'user'),
      COALESCE(NULLIF(identity_payload->>'library', '')::public.preset_library_v2, 'cloud'::public.preset_library_v2),
      identity_payload->>'creator',
      identity_payload->>'description',
      target_tags,
      target_visibility,
      identity_payload->>'family_name',
      identity_payload->>'variant_name',
      NULLIF(identity_payload->>'variant_rank', '')::INTEGER,
      NULLIF(identity_payload->>'forked_from', '')::UUID,
      NULLIF(identity_payload->>'rating', '')::SMALLINT
    )
    RETURNING * INTO preset_row;
  END IF;

  PERFORM kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(ARRAY[
    NULLIF(version_payload->>'override_hash', ''),
    NULLIF(version_payload->>'metadata_hash', ''),
    NULLIF(version_payload->>'patch_from_prev_hash', ''),
    NULLIF(version_payload->>'resolved_hash', '')
  ], payloads_payload, FALSE);

  IF NULLIF(version_payload->>'parent_version_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.preset_versions_v2 version
    JOIN public.presets_v2 parent ON parent.id = version.preset_id
    WHERE version.id = (version_payload->>'parent_version_id')::UUID
      AND parent.owner_key = 'public'
  ) THEN
    RAISE EXCEPTION 'Preset parent version is unavailable';
  END IF;

  PERFORM public.kessho_assert_preset_payload_hashes_exist(ARRAY[
    NULLIF(version_payload->>'override_hash', ''),
    NULLIF(version_payload->>'metadata_hash', ''),
    NULLIF(version_payload->>'patch_from_prev_hash', ''),
    NULLIF(version_payload->>'resolved_hash', '')
  ]);

  INSERT INTO public.preset_versions_v2(
    preset_id,
    version_no,
    created_by,
    parent_version_id,
    storage_mode,
    note,
    override_hash,
    metadata_hash,
    patch_from_prev_hash,
    resolved_hash,
    is_checkpoint,
    created_at
  )
  VALUES (
    preset_row.id,
    target_version_no,
    caller_id,
    NULLIF(version_payload->>'parent_version_id', '')::UUID,
    COALESCE(NULLIF(version_payload->>'storage_mode', '')::public.preset_storage_mode_v2, 'patch'::public.preset_storage_mode_v2),
    COALESCE(version_payload->>'note', ''),
    NULLIF(version_payload->>'override_hash', ''),
    NULLIF(version_payload->>'metadata_hash', ''),
    NULLIF(version_payload->>'patch_from_prev_hash', ''),
    NULLIF(version_payload->>'resolved_hash', ''),
    COALESCE((version_payload->>'is_checkpoint')::BOOLEAN, FALSE),
    version_created_at
  )
  RETURNING * INTO version_row;

  FOR ref_row IN SELECT value FROM jsonb_array_elements(refs_payload)
  LOOP
    ref_target_id := NULLIF(ref_row->>'target_preset_id', '')::UUID;

    IF NULLIF(ref_row->>'ref_slot', '') IS NULL THEN
      RAISE EXCEPTION 'Preset ref_slot is required';
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM public.presets_v2 target
       WHERE target.id = ref_target_id
         AND target.deleted_at IS NULL
         AND target.owner_key = target_owner_key
       FOR SHARE
    ) THEN
      RAISE EXCEPTION 'Preset ref target % does not exist, is recycled, or is not shared', ref_row->>'target_preset_id';
    END IF;

    PERFORM kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(ARRAY[
      NULLIF(ref_row->>'override_hash', '')
    ], payloads_payload, FALSE);

    PERFORM public.kessho_assert_preset_payload_hashes_exist(ARRAY[
      NULLIF(ref_row->>'override_hash', '')
    ]);

    INSERT INTO public.preset_version_refs_v2(
      version_id,
      ref_slot,
      target_preset_id,
      target_version_no,
      follow_latest,
      override_hash,
      created_at
    )
    VALUES (
      version_row.id,
      ref_row->>'ref_slot',
      ref_target_id,
      NULL,
      TRUE,
      NULLIF(ref_row->>'override_hash', ''),
      COALESCE(NULLIF(ref_row->>'created_at', '')::TIMESTAMPTZ, version_created_at)
    );
  END LOOP;

  -- Phase 1 retention: preserve all existing and new revisions; display limits are not deletion.

  RETURN jsonb_build_object(
    'preset', to_jsonb(preset_row),
    'version', to_jsonb(version_row)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION kessho_studio_privacy.kessho_studio_save_private_graph_v1(identity_payload jsonb, version_payload jsonb, payloads_payload jsonb DEFAULT '[]'::jsonb, refs_payload jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  target_preset_id UUID := NULLIF(identity_payload->>'id', '')::UUID;
  target_scope TEXT := NULLIF(identity_payload->>'scope', '');
  target_owner_key TEXT := 'user:' || caller_id::TEXT;
  target_type public.preset_level_v2 := NULLIF(identity_payload->>'type', '')::public.preset_level_v2;
  target_name TEXT := NULLIF(identity_payload->>'name', '');
  target_tags TEXT[] := ARRAY[]::TEXT[];
  target_visibility public.preset_visibility_v2 := 'private'::public.preset_visibility_v2;
  target_is_internal_derived BOOLEAN := FALSE;
  target_version_no INTEGER := NULLIF(version_payload->>'version_no', '')::INTEGER;
  version_created_at TIMESTAMPTZ := COALESCE(NULLIF(version_payload->>'created_at', '')::TIMESTAMPTZ, now());
  preset_row public.presets_v2%ROWTYPE;
  version_row public.preset_versions_v2%ROWTYPE;
  payload_row JSONB;
  ref_row JSONB;
  ref_target_id UUID;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to save presets';
  END IF;

  IF target_type IS NULL THEN
    RAISE EXCEPTION 'Preset type is required';
  END IF;

  IF target_name IS NULL THEN
    RAISE EXCEPTION 'Preset name is required';
  END IF;

  IF target_version_no IS NULL OR target_version_no < 1 THEN
    RAISE EXCEPTION 'Preset version_no must be >= 1';
  END IF;

  IF identity_payload ? 'tags' AND jsonb_typeof(identity_payload->'tags') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Preset tags must be an array';
  END IF;

  target_tags := COALESCE(
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(identity_payload->'tags', '[]'::jsonb))),
    ARRAY[]::TEXT[]
  );
  target_is_internal_derived := target_name LIKE '__derived__/%' OR 'internal-derived' = ANY(target_tags);
  target_visibility := COALESCE(
    NULLIF(identity_payload->>'visibility', '')::public.preset_visibility_v2,
    'public'::public.preset_visibility_v2
  );

  IF target_visibility IS DISTINCT FROM 'private'::public.preset_visibility_v2
     OR identity_payload->>'visibility' IS DISTINCT FROM 'private'
     OR identity_payload->>'owner_key' IS DISTINCT FROM target_owner_key
     OR identity_payload->>'owner_user_id' IS DISTINCT FROM caller_id::TEXT THEN
    RAISE EXCEPTION 'Studio private save requires the authenticated private owner identity';
  END IF;

  IF jsonb_typeof(payloads_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'payloads_payload must be an array';
  END IF;

  IF jsonb_typeof(refs_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'refs_payload must be an array';
  END IF;

  FOR payload_row IN SELECT value FROM jsonb_array_elements(payloads_payload)
  LOOP
    IF payload_row->>'hash' IS NULL OR payload_row->>'hash' !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Invalid preset payload hash';
    END IF;

    IF payload_row->>'payload_kind' NOT IN ('override', 'metadata', 'resolved', 'patch', 'refs_override') THEN
      RAISE EXCEPTION 'Invalid preset payload kind: %', payload_row->>'payload_kind';
    END IF;

    PERFORM public.kessho_assert_payload_hash_matches(
      payload_row->>'hash',
      COALESCE(payload_row->'payload', '{}'::jsonb)
    );

    PERFORM kessho_studio_privacy.kessho_studio_put_private_payload_v1(
      payload_row->>'hash', payload_row->>'payload_kind', COALESCE(payload_row->'payload', '{}'::jsonb)
    );
  END LOOP;

  IF NULLIF(identity_payload->>'forked_from', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.presets_v2 fork_source
    WHERE fork_source.id = (identity_payload->>'forked_from')::UUID
      AND (fork_source.owner_key = 'public' OR
           (fork_source.owner_key = target_owner_key AND fork_source.owner_user_id = caller_id))
  ) THEN
    RAISE EXCEPTION 'Preset fork source is unavailable';
  END IF;

  IF target_preset_id IS NOT NULL THEN
    SELECT *
      INTO preset_row
      FROM public.presets_v2
     WHERE id = target_preset_id
       AND deleted_at IS NULL
       AND owner_key = target_owner_key
       AND owner_user_id = caller_id
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Studio private preset is unavailable';
    END IF;
  ELSE
    SELECT *
      INTO preset_row
      FROM public.presets_v2
     WHERE deleted_at IS NULL
       AND owner_key = target_owner_key
       AND owner_user_id = caller_id
       AND type = target_type
       AND COALESCE(scope, '') = COALESCE(target_scope, '')
       AND name_key = lower(btrim(target_name))
     ORDER BY updated_at DESC
     LIMIT 1
     FOR UPDATE;
  END IF;

  IF FOUND THEN
    UPDATE public.presets_v2
       SET owner_key = target_owner_key,
           owner_user_id = caller_id,
           type = target_type,
           scope = target_scope,
           name = target_name,
           author = COALESCE(NULLIF(identity_payload->>'author', ''), author),
           library = COALESCE(NULLIF(identity_payload->>'library', '')::public.preset_library_v2, library),
           creator = identity_payload->>'creator',
           description = identity_payload->>'description',
           tags = target_tags,
           visibility = target_visibility,
           family_name = identity_payload->>'family_name',
           variant_name = identity_payload->>'variant_name',
           variant_rank = NULLIF(identity_payload->>'variant_rank', '')::INTEGER,
           forked_from = NULLIF(identity_payload->>'forked_from', '')::UUID,
           rating = NULLIF(identity_payload->>'rating', '')::SMALLINT
     WHERE id = preset_row.id
     RETURNING * INTO preset_row;
  ELSE
    INSERT INTO public.presets_v2(
      owner_key,
      owner_user_id,
      type,
      scope,
      name,
      author,
      library,
      creator,
      description,
      tags,
      visibility,
      family_name,
      variant_name,
      variant_rank,
      forked_from,
      rating
    )
    VALUES (
      target_owner_key,
      caller_id,
      target_type,
      target_scope,
      target_name,
      COALESCE(NULLIF(identity_payload->>'author', ''), 'user'),
      COALESCE(NULLIF(identity_payload->>'library', '')::public.preset_library_v2, 'cloud'::public.preset_library_v2),
      identity_payload->>'creator',
      identity_payload->>'description',
      target_tags,
      target_visibility,
      identity_payload->>'family_name',
      identity_payload->>'variant_name',
      NULLIF(identity_payload->>'variant_rank', '')::INTEGER,
      NULLIF(identity_payload->>'forked_from', '')::UUID,
      NULLIF(identity_payload->>'rating', '')::SMALLINT
    )
    RETURNING * INTO preset_row;
  END IF;

  PERFORM kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(ARRAY[
    NULLIF(version_payload->>'override_hash', ''),
    NULLIF(version_payload->>'metadata_hash', ''),
    NULLIF(version_payload->>'patch_from_prev_hash', ''),
    NULLIF(version_payload->>'resolved_hash', '')
  ], payloads_payload, TRUE);

  IF NULLIF(version_payload->>'parent_version_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.preset_versions_v2 version
    JOIN public.presets_v2 parent ON parent.id = version.preset_id
    WHERE version.id = (version_payload->>'parent_version_id')::UUID
      AND parent.id = preset_row.id
      AND parent.owner_key = target_owner_key
      AND parent.owner_user_id = caller_id
  ) THEN
    RAISE EXCEPTION 'Preset parent version is unavailable';
  END IF;

  PERFORM public.kessho_assert_preset_payload_hashes_exist(ARRAY[
    NULLIF(version_payload->>'override_hash', ''),
    NULLIF(version_payload->>'metadata_hash', ''),
    NULLIF(version_payload->>'patch_from_prev_hash', ''),
    NULLIF(version_payload->>'resolved_hash', '')
  ]);

  INSERT INTO public.preset_versions_v2(
    preset_id,
    version_no,
    created_by,
    parent_version_id,
    storage_mode,
    note,
    override_hash,
    metadata_hash,
    patch_from_prev_hash,
    resolved_hash,
    is_checkpoint,
    created_at
  )
  VALUES (
    preset_row.id,
    target_version_no,
    caller_id,
    NULLIF(version_payload->>'parent_version_id', '')::UUID,
    COALESCE(NULLIF(version_payload->>'storage_mode', '')::public.preset_storage_mode_v2, 'patch'::public.preset_storage_mode_v2),
    COALESCE(version_payload->>'note', ''),
    NULLIF(version_payload->>'override_hash', ''),
    NULLIF(version_payload->>'metadata_hash', ''),
    NULLIF(version_payload->>'patch_from_prev_hash', ''),
    NULLIF(version_payload->>'resolved_hash', ''),
    COALESCE((version_payload->>'is_checkpoint')::BOOLEAN, FALSE),
    version_created_at
  )
  RETURNING * INTO version_row;

  FOR ref_row IN SELECT value FROM jsonb_array_elements(refs_payload)
  LOOP
    ref_target_id := NULLIF(ref_row->>'target_preset_id', '')::UUID;

    IF NULLIF(ref_row->>'ref_slot', '') IS NULL THEN
      RAISE EXCEPTION 'Preset ref_slot is required';
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM public.presets_v2 target
       WHERE target.id = ref_target_id
         AND target.deleted_at IS NULL
         AND target.owner_key = target_owner_key
         AND target.owner_user_id = caller_id
       FOR SHARE
    ) THEN
      RAISE EXCEPTION 'Studio private preset ref target is unavailable';
    END IF;

    PERFORM kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(ARRAY[
      NULLIF(ref_row->>'override_hash', '')
    ], payloads_payload, TRUE);

    PERFORM public.kessho_assert_preset_payload_hashes_exist(ARRAY[
      NULLIF(ref_row->>'override_hash', '')
    ]);

    INSERT INTO public.preset_version_refs_v2(
      version_id,
      ref_slot,
      target_preset_id,
      target_version_no,
      follow_latest,
      override_hash,
      created_at
    )
    VALUES (
      version_row.id,
      ref_row->>'ref_slot',
      ref_target_id,
      NULL,
      TRUE,
      NULLIF(ref_row->>'override_hash', ''),
      COALESCE(NULLIF(ref_row->>'created_at', '')::TIMESTAMPTZ, version_created_at)
    );
  END LOOP;

  -- Phase 1 retention: preserve all existing and new revisions; display limits are not deletion.

  RETURN jsonb_build_object(
    'preset', to_jsonb(preset_row),
    'version', to_jsonb(version_row)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_prune_internal_derived_v2()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Deliberate retention hold. All historical and recycled roots remain preserved.
  RETURN 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_soft_delete_preset_v2(target_preset_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  target_row public.presets_v2%rowtype;
  blocking_parent_names text[];
  changed_count integer := 0;
begin
  select *
    into target_row
    from public.presets_v2
   where id = target_preset_id
     and deleted_at is null
     and auth.uid() is not null
     and (owner_key = 'public' or owner_user_id = auth.uid())
   for update;

  if not found then
    return false;
  end if;

  if not public.kessho_studio_preservation_ready_v1() then
    raise exception 'Preset preservation capability unavailable';
  end if;

  with recursive active_graph(root_preset_id, preset_id, version_id) as (
    select p.id, p.id, p.latest_version_id
      from public.presets_v2 p
     where p.deleted_at is null
       and p.latest_version_id is not null
    union
    select active_graph.root_preset_id, child.id, child.latest_version_id
      from active_graph
      join public.preset_version_refs_v2 r on r.version_id = active_graph.version_id
      join public.presets_v2 child on child.id = r.target_preset_id
  )
  select array_agg(distinct root.name order by root.name)
    into blocking_parent_names
    from active_graph
    join public.presets_v2 root on root.id = active_graph.root_preset_id
   where active_graph.preset_id = target_row.id
     and active_graph.root_preset_id <> target_row.id;

  if coalesce(array_length(blocking_parent_names, 1), 0) > 0 then
    raise exception 'Cannot recycle preset "%": active latest presets still reference it (%)',
      target_row.name,
      array_to_string(blocking_parent_names, ', ');
  end if;

  -- Until V3 can load retained dependencies independently of listings, refuse
  -- to hide any other retained V2 version's dependency (including trash/history).
  if exists (select 1 from public.preset_version_refs_v2 ref
    join public.preset_versions_v2 version on version.id=ref.version_id
    where ref.target_preset_id=target_row.id and version.preset_id<>target_row.id) then
    raise exception 'Cannot recycle preset: retained historical versions still reference it; restore or keep this sound until exact-revision migration';
  end if;

  perform set_config('app.kessho_allow_preset_recycle_update', 'on', true);

  update public.presets_v2
     set deleted_at = coalesce(deleted_at, now()),
         deleted_by = auth.uid(),
         archived = true
   where id = target_row.id;

  get diagnostics changed_count = row_count;
  perform public.kessho_prune_internal_derived_v2();
  return changed_count > 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_purge_deleted_presets_v2(dry_run_mode boolean DEFAULT true, private_retention interval DEFAULT '30 days'::interval, public_retention interval DEFAULT '180 days'::interval, batch_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE locked BOOLEAN;
BEGIN
  locked := pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('kessho_purge_deleted_presets_v2'));
  RAISE NOTICE 'Kessho retention hold: no physical purge; requested operation treated as dry run';
  RETURN pg_catalog.jsonb_build_object('dry_run',true,'lock_acquired',locked,'preservation_hold',true,
    'candidate_presets',0,'candidate_versions',0,'candidate_refs',0,'candidate_content_refs',0,
    'orphan_payload_rows',0,'orphan_payload_bytes',0,'deleted_presets',0,'deleted_versions',0,
    'deleted_refs',0,'deleted_content_refs',0,'deleted_payload_rows',0,'deleted_payload_bytes',0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_purge_recycled_presets_v2(dry_run_mode boolean DEFAULT true, retention interval DEFAULT '30 days'::interval, limit_count integer DEFAULT 100)
 RETURNS TABLE(dry_run boolean, eligible_count bigint, purged_count bigint, blocked_by_refs_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF retention < INTERVAL '0 seconds' THEN RAISE EXCEPTION 'retention must be non-negative'; END IF;
  RAISE NOTICE 'Kessho retention hold: no physical purge; requested operation treated as dry run';
  RETURN QUERY SELECT TRUE,0::bigint,0::bigint,0::bigint;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_run_preset_storage_maintenance_v2(dry_run_mode boolean DEFAULT true, orphan_payload_limit integer DEFAULT 1000)
 RETURNS TABLE(dry_run boolean, refs_converted bigint, historical_resolved_caches_cleared bigint, orphan_payloads_deleted bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  RAISE NOTICE 'Kessho retention hold: no ref rewrite, cache compaction or payload deletion';
  RETURN QUERY SELECT TRUE,0::bigint,0::bigint,0::bigint;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_run_preset_lifecycle_maintenance_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE locked BOOLEAN;
BEGIN
  locked := pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('kessho_preset_lifecycle_v2'));
  RAISE NOTICE 'Kessho retention hold: no scheduled prune, purge, compaction or payload deletion';
  RETURN pg_catalog.jsonb_build_object('lock_acquired',locked,'preservation_hold',true,'pruned_internal_presets',0,
    'purge',pg_catalog.jsonb_build_object('dry_run',true,'preservation_hold',true,'deleted_presets',0,'deleted_versions',0,'deleted_refs',0,'deleted_content_refs',0,'deleted_payload_rows',0,'deleted_payload_bytes',0),
    'storage',pg_catalog.jsonb_build_object('dry_run',true,'refs_converted',0,'historical_resolved_caches_cleared',0,'orphan_payloads_deleted',0));
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_prune_preset_versions_v2(keep_count integer DEFAULT 5)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF keep_count < 1 THEN RAISE EXCEPTION 'keep_count must be >= 1'; END IF;
  RAISE NOTICE 'Kessho retention hold: no saved versions pruned';
  RETURN 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_studio_private_presets_ready_v1()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(
    pg_catalog.to_regclass('kessho_studio_privacy.kessho_studio_private_payloads_v1') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid = pg_catalog.to_regclass('kessho_studio_privacy.kessho_studio_private_payloads_v1') AND relrowsecurity)
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid = 'public.preset_payloads_v2'::regclass AND relrowsecurity)
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid = 'public.preset_payloads_v2'::regclass AND p.polname = 'kessho_studio_private_payload_guard_v1' AND NOT p.polpermissive
      AND p.polcmd = 'r' AND p.polroles = ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='authenticated')]
      AND pg_catalog.pg_get_expr(p.polqual,p.polrelid) = 'kessho_studio_privacy.kessho_studio_payload_visible_v1(hash)')
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.presets_v2'::regclass AND c.conname = 'kessho_studio_owner_visibility_v1' AND c.convalidated
      AND pg_catalog.pg_get_constraintdef(c.oid) = 'CHECK (((owner_key !~~ ''user:%''::text) OR (NOT (visibility IS DISTINCT FROM ''private''::public.preset_visibility_v2))))')
    AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['presets_v2','preset_payloads_v2','preset_versions_v2','preset_version_refs_v2','preset_version_content_refs_v2']) rel
      CROSS JOIN unnest(ARRAY['anon','authenticated']) actor
      WHERE pg_catalog.has_table_privilege(actor, 'public.' || rel, 'INSERT,UPDATE,DELETE,SELECT'))
    AND NOT EXISTS (
      SELECT 1 FROM (VALUES
      ('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb)','f2e05f6d92783f8133b393da877ed5e9',TRUE,'search_path=public'),
      ('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)','068db61a880a04897cdfb8dddecec225',TRUE,'search_path=public'),
      ('public.increment_plays(uuid)','0c4ab1b35320bba86e00c96435f3fb73',TRUE,'search_path=public'),
      ('public.kessho_prune_internal_derived_v2()','cca503dadf45c6b74eb50e10d6d005fa',TRUE,'search_path=public'),
      ('kessho_studio_privacy.kessho_studio_save_private_graph_v1(jsonb,jsonb,jsonb,jsonb)','77d06c3c6027042c98b7253f2507f42c',TRUE,'search_path=""'),
      ('kessho_studio_privacy.kessho_studio_save_private_graph_v1(jsonb,jsonb,jsonb,jsonb,jsonb)','d37ef80d9bf997178b0b3572a32a9532',TRUE,'search_path=""'),
      ('kessho_studio_privacy.kessho_studio_payload_referenced_v1(text,boolean)','6cc07b0d74045becf689c42bb01f4cd5',FALSE,'search_path=""'),
      ('kessho_studio_privacy.kessho_studio_payload_visible_v1(text)','dedd0bb81e7b48a842f1d9023cd78151',TRUE,'search_path=""'),
      ('kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(text[],jsonb,boolean)','d6ffbc920f1530762443bda54ada9783',FALSE,'search_path=""'),
      ('kessho_studio_privacy.kessho_studio_put_private_payload_v1(text,text,jsonb)','7ccdf325177a12813d0eb4e3c9da98ae',FALSE,'search_path=""'),
      ('public.kessho_save_studio_private_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)','7b8ea63031c505d31560963dab023da0',TRUE,'search_path=""'),
      ('public.kessho_get_preset_payloads_v2(text[])','59441f7657a1e581362e2af804a6226b',TRUE,'search_path=public'),
      ('public.kessho_get_missing_preset_payloads_v2(text[])','ad3a092c01fb0e96fb6d003a232ef63f',TRUE,'search_path=public'),
      ('public.kessho_get_preset_detail_v2(uuid,text,text,text[],integer)','8f82750571ca78da12e69c285d811d3c',TRUE,'search_path=public'),
      ('public.kessho_get_preset_latest_manifest_v2(uuid)','ae26b85bec3fc3a8d0925c2f2b7db457',TRUE,'search_path=public'),
      ('public.kessho_get_preset_card_v2(uuid)','37b35bf8ee5da41552b358c8859eca1a',TRUE,'search_path=public'),
      ('public.kessho_get_preset_versions_v2(uuid)','d4eadb456d4892923b887fab9c72d4f6',TRUE,'search_path=public'),
      ('public.kessho_get_preset_version_ref_keys_v2(uuid)','f6f3039100f85a1a8626166a2932d2a0',TRUE,'search_path=public'),
      ('public.kessho_get_preset_storage_stats_v2()','e7d28a3673519a75a036290c43e781d8',TRUE,'search_path=public'),
      ('public.kessho_lookup_preset_id_v2(text,text,text,text)','ccc1374d98e6a4264ab58e3172e9c4d6',TRUE,'search_path=public'),
      ('public.kessho_lookup_preset_rows_v2(uuid,text,text,text[],boolean,text,uuid,boolean,boolean,boolean,boolean,integer,integer)','651d72f3fd95acdc81e41ea0ba3753c3',TRUE,'search_path=public'),
      ('public.kessho_exists_preset_logical_key_v2(text,text,text)','4f0c5f293125b8db2bbd60a234689fe8',TRUE,'search_path=public'),
      ('public.kessho_find_preset_references_v2(text,text)','baa0b0c97d4a0ad1486f09934ff0b886',TRUE,'search_path=public'),
      ('public.kessho_update_preset_metadata_v2(uuid,jsonb,timestamp with time zone)','ec7ea2c4329be306f146de38e14a2be1',TRUE,'search_path=""'),
      ('public.kessho_rename_preset_v2(uuid,jsonb)','2ccbd8ba62277dced2ca39649fcc88ec',TRUE,'search_path=public'),
      ('public.kessho_restore_preset_v2(uuid)','466d596a4ecf241c299d144a0d8e1d77',TRUE,'search_path=public'),
      ('public.kessho_soft_delete_preset_v2(uuid)','e9d511c91f78c6dc5195a57635fcb978',TRUE,'search_path=public'),
      ('public.kessho_find_journey_state_referrers_v2(uuid)','ba6b7e7441d6e1f8470abe597968d63d',TRUE,'search_path=""'),
      ('public.kessho_get_latest_ref_targets_v2(uuid)','9bdfc616131d6c7a38b87c6a090ad5b3',TRUE,'search_path=public'),
      ('public.kessho_assert_payload_hash_matches(text,jsonb)','8ecd790614956d885cfab89c0d385066',FALSE,'search_path=public'),
      ('public.kessho_assert_preset_payload_hashes_exist(text[])','350f5642dd6cc8cb1e6a13e0ee5a88b6',FALSE,'search_path=public'),
      ('public.kessho_assert_payload_hash_kind_consistency()','9255b89548a040043a53cc730329e240',FALSE,'search_path=public'),
      ('public.kessho_canonical_jsonb_text(jsonb)','4d3c29d5796cb4b2a3012c11a40f83da',FALSE,'search_path=public')
      ) AS expected(signature,body_hash,definer,path)
      LEFT JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(expected.signature)
      WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc) IS DISTINCT FROM expected.body_hash
         OR p.prosecdef IS DISTINCT FROM expected.definer OR p.proconfig IS DISTINCT FROM ARRAY[expected.path]
    )
    AND public.kessho_studio_preservation_ready_v1()
    AND NOT pg_catalog.has_table_privilege('authenticated','kessho_studio_privacy.kessho_studio_private_payloads_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    AND NOT pg_catalog.has_table_privilege('anon','kessho_studio_privacy.kessho_studio_private_payloads_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    AND NOT pg_catalog.has_function_privilege('anon','public.kessho_save_studio_private_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)','EXECUTE')
    AND pg_catalog.has_function_privilege('authenticated','public.kessho_save_studio_private_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)','EXECUTE')
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='kessho_studio_privacy' AND p.proname <> 'kessho_studio_payload_visible_v1'
        AND (pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE'))
    ), FALSE);
$function$;

DO $verify$
BEGIN
 IF public.kessho_studio_preservation_ready_v1() IS DISTINCT FROM TRUE
 OR public.kessho_studio_private_presets_ready_v1() IS DISTINCT FROM TRUE THEN
  RAISE EXCEPTION 'Preservation or privacy readiness false; migration rolled back';
 END IF;
END;
$verify$;
COMMIT;
