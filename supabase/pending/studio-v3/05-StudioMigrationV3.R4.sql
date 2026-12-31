-- Private owner-only staged V2→V3 mapping and old-writer cutover guard.
-- Installation alone migrates no entries, alters no legacy application rows or cron.
-- Admin activation requires independently compared per-version data from restored backup.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $pre$
BEGIN
 IF public.kessho_studio_convenience_ready_v3() IS DISTINCT FROM TRUE OR pg_catalog.to_regnamespace('kessho_studio_migration_v3') IS NOT NULL THEN
  RAISE EXCEPTION 'Verified R6, preservation, V3 graph and archive required; migration mapping not installed';
 END IF;
END;
$pre$;
CREATE SCHEMA kessho_studio_migration_v3;
REVOKE ALL ON SCHEMA kessho_studio_migration_v3 FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE kessho_studio_migration_v3.legacy_entries(
 legacy_entry_id uuid PRIMARY KEY REFERENCES public.presets_v2(id),owner_id uuid NOT NULL,v3_entry_id uuid NOT NULL,
 legacy_head_id uuid NOT NULL REFERENCES public.preset_versions_v2(id),legacy_head_no integer NOT NULL CHECK(legacy_head_no>0),
 v3_head_id uuid NOT NULL,source_fingerprint text NOT NULL CHECK(source_fingerprint~'^[0-9a-f]{64}$'),
 comparison_fingerprint text NOT NULL CHECK(comparison_fingerprint~'^[0-9a-f]{64}$'),activated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,v3_entry_id),UNIQUE(owner_id,legacy_entry_id,v3_entry_id),
 FOREIGN KEY(owner_id,v3_entry_id,v3_head_id) REFERENCES kessho_studio_v3.versions(owner_id,entry_id,version_id));
CREATE TABLE kessho_studio_migration_v3.legacy_versions(
 legacy_version_id uuid PRIMARY KEY REFERENCES public.preset_versions_v2(id),legacy_entry_id uuid NOT NULL,owner_id uuid NOT NULL,v3_entry_id uuid NOT NULL,
 legacy_version_no integer NOT NULL CHECK(legacy_version_no>0),v3_version_id uuid NOT NULL,definition_hash text NOT NULL CHECK(definition_hash~'^[0-9a-f]{64}$'),
 source_fingerprint text NOT NULL CHECK(source_fingerprint~'^[0-9a-f]{64}$'),
 classification text NOT NULL CHECK(classification IN ('verified','reconstructed')),
 comparison_fingerprint text NOT NULL CHECK(comparison_fingerprint~'^[0-9a-f]{64}$'),
 UNIQUE(owner_id,v3_version_id),UNIQUE(legacy_entry_id,legacy_version_no),
 FOREIGN KEY(owner_id,legacy_entry_id,v3_entry_id) REFERENCES kessho_studio_migration_v3.legacy_entries(owner_id,legacy_entry_id,v3_entry_id),
 FOREIGN KEY(owner_id,v3_entry_id,v3_version_id) REFERENCES kessho_studio_v3.versions(owner_id,entry_id,version_id));
ALTER TABLE kessho_studio_migration_v3.legacy_entries ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_mapping_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_migration_v3.legacy_entries FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_migration_v3.legacy_entries ENABLE ALWAYS TRIGGER v3_mapping_forbid_delete;
CREATE TRIGGER v3_mapping_forbid_mutation BEFORE UPDATE ON kessho_studio_migration_v3.legacy_entries FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_migration_v3.legacy_entries ENABLE ALWAYS TRIGGER v3_mapping_forbid_mutation;
ALTER TABLE kessho_studio_migration_v3.legacy_versions ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_mapping_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_migration_v3.legacy_versions FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_migration_v3.legacy_versions ENABLE ALWAYS TRIGGER v3_mapping_forbid_delete;
CREATE TRIGGER v3_mapping_forbid_mutation BEFORE UPDATE ON kessho_studio_migration_v3.legacy_versions FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_migration_v3.legacy_versions ENABLE ALWAYS TRIGGER v3_mapping_forbid_mutation;

-- Exact stored legacy evidence, not a reconstruction or claim of original authored precision.
-- Derived payload use timestamps excluded because ordinary reads can change them.
CREATE FUNCTION kessho_studio_migration_v3.capture_version(target_version uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE raw_version jsonb;refs jsonb;content_refs jsonb;payloads jsonb;ks text[];missing text[];candidate text;result jsonb;
BEGIN
 SELECT to_jsonb(v) INTO raw_version FROM public.preset_versions_v2 v WHERE v.id=target_version;
 IF raw_version IS NULL THEN RAISE EXCEPTION 'Legacy version unavailable';END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.ref_slot),'[]'::jsonb) INTO refs FROM public.preset_version_refs_v2 r WHERE r.version_id=target_version;
 SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.ref_slot),'[]'::jsonb) INTO content_refs FROM public.preset_version_content_refs_v2 r WHERE r.version_id=target_version;
 SELECT COALESCE(array_agg(DISTINCT h ORDER BY h) FILTER(WHERE h IS NOT NULL),ARRAY[]::text[]) INTO ks FROM (
  SELECT raw_version->>'resolved_hash' h UNION ALL SELECT raw_version->>'metadata_hash' UNION ALL SELECT raw_version->>'override_hash' UNION ALL SELECT raw_version->>'patch_from_prev_hash'
  UNION ALL SELECT x->>'override_hash' FROM jsonb_array_elements(refs) x UNION ALL SELECT x->>'content_hash' FROM jsonb_array_elements(content_refs) x
 ) all_hashes;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',p.hash,'kind',p.payload_kind,'payload',p.payload,'createdAt',p.created_at) ORDER BY p.hash),'[]'::jsonb) INTO payloads FROM public.preset_payloads_v2 p WHERE p.hash=ANY(ks);
 SELECT COALESCE(array_agg(h ORDER BY h),ARRAY[]::text[]) INTO missing FROM unnest(ks) h WHERE NOT EXISTS(SELECT 1 FROM public.preset_payloads_v2 p WHERE p.hash=h);
 candidate:=CASE WHEN cardinality(missing)>0 THEN 'unresolved-missing-payload'
  -- A materialized sound does not prove which historical named child revision
  -- was used. No current latest reference can establish original provenance.
  WHEN EXISTS(SELECT 1 FROM jsonb_array_elements(refs) r WHERE COALESCE((r->>'follow_latest')::boolean,true)) THEN
   CASE WHEN raw_version->>'resolved_hash' IS NOT NULL AND EXISTS(SELECT 1 FROM public.preset_payloads_v2 p WHERE p.hash=raw_version->>'resolved_hash' AND p.payload_kind='resolved') THEN 'unresolved-materialized-provenance' ELSE 'unresolved-latest-target' END
  WHEN raw_version->>'resolved_hash' IS NOT NULL AND EXISTS(SELECT 1 FROM public.preset_payloads_v2 p WHERE p.hash=raw_version->>'resolved_hash' AND p.payload_kind='resolved') THEN 'stored-resolved-candidate'
  WHEN raw_version->>'patch_from_prev_hash' IS NOT NULL OR raw_version->>'override_hash' IS NOT NULL OR jsonb_array_length(content_refs)>0 OR jsonb_array_length(refs)>0 THEN 'independent-reconstruction-required'
  ELSE 'unresolved-no-data' END;
 result:=jsonb_build_object('rawVersion',raw_version,'refs',refs,'contentRefs',content_refs,'payloads',payloads,'missingHashes',missing,'candidate',candidate);
 RETURN result||jsonb_build_object('fingerprint',kessho_studio_v3.request_fingerprint('legacy-version-source',result));
END;
$fn$;
CREATE FUNCTION kessho_studio_migration_v3.capture_entry(target_entry uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE raw_entry jsonb;versions jsonb;result jsonb;
BEGIN
 SELECT to_jsonb(p) INTO raw_entry FROM public.presets_v2 p WHERE p.id=target_entry;
 IF raw_entry IS NULL THEN RAISE EXCEPTION 'Legacy entry unavailable'; END IF;
 SELECT COALESCE(jsonb_agg(kessho_studio_migration_v3.capture_version(v.id) ORDER BY v.version_no),'[]'::jsonb) INTO versions FROM public.preset_versions_v2 v WHERE v.preset_id=target_entry;
 result:=jsonb_build_object('rawEntry',raw_entry,'versions',versions,'privateEligible',COALESCE(raw_entry->>'visibility'='private' AND raw_entry->>'owner_user_id' IS NOT NULL AND raw_entry->>'owner_key'='user:'||(raw_entry->>'owner_user_id') AND raw_entry->>'type' IN ('state','source','kit','engine') AND (NOT COALESCE((raw_entry->>'archived')::boolean,false) OR raw_entry->>'deleted_at' IS NOT NULL) AND NOT COALESCE(raw_entry->'tags'?'internal-derived',false),false));
 RETURN result||jsonb_build_object('fingerprint',kessho_studio_v3.request_fingerprint('legacy-entry-source',result));
END;
$fn$;
CREATE FUNCTION kessho_studio_migration_v3.inventory_page(after_entry uuid DEFAULT NULL,limit_count integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE result jsonb;
BEGIN
 IF limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Legacy inventory page bound invalid'; END IF;
 WITH page AS (SELECT p.id,p.owner_key,p.owner_user_id,p.type,p.scope,p.deleted_at,p.latest_version_id,p.latest_version_no FROM public.presets_v2 p WHERE after_entry IS NULL OR p.id>after_entry ORDER BY p.id LIMIT limit_count)
 SELECT COALESCE(jsonb_agg(jsonb_build_object('entryId',p.id,'ownerKey',p.owner_key,'ownerUserId',p.owner_user_id,'type',p.type,'scope',p.scope,'deletedAt',p.deleted_at,'headId',p.latest_version_id,'headNo',p.latest_version_no,
  'versions',(SELECT COALESCE(jsonb_agg(jsonb_build_object('versionId',v.id,'versionNo',v.version_no,'candidate',c.data->>'candidate','sourceFingerprint',c.data->>'fingerprint') ORDER BY v.version_no),'[]'::jsonb) FROM public.preset_versions_v2 v CROSS JOIN LATERAL (SELECT kessho_studio_migration_v3.capture_version(v.id) data) c WHERE v.preset_id=p.id)) ORDER BY p.id),'[]'::jsonb) INTO result FROM page p;
 RETURN result;
END;
$fn$;

-- V2 normal RPCs run READ COMMITTED. Row locks serialize activation and any
-- old private writer/target-ref insertion. A stale non-read-committed snapshot
-- is refused explicitly for private mutations; public legacy writes unchanged.
CREATE FUNCTION kessho_studio_migration_v3.guard_old_entry() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF OLD.owner_key LIKE 'user:%' THEN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Legacy private preset mutation requires READ COMMITTED during V3 cutover';END IF;
  IF EXISTS(SELECT 1 FROM kessho_studio_migration_v3.legacy_entries m WHERE m.legacy_entry_id=OLD.id) AND (
    (to_jsonb(NEW)-ARRAY['play_count','updated_at','owner_user_id','deleted_by','name_key']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['play_count','updated_at','owner_user_id','deleted_by','name_key'])
    OR (NEW.owner_user_id IS NOT NULL AND NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id)
    OR (NEW.deleted_by IS NOT NULL AND NEW.deleted_by IS DISTINCT FROM OLD.deleted_by)
  ) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Preset migrated to V3; upgrade required (legacy write rejected)';END IF;
 END IF;
 RETURN NEW;
END;
$fn$;
CREATE FUNCTION kessho_studio_migration_v3.guard_old_version() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE key text;
BEGIN
 SELECT p.owner_key INTO key FROM public.presets_v2 p WHERE p.id=NEW.preset_id FOR SHARE;
 IF key LIKE 'user:%' THEN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Legacy private preset mutation requires READ COMMITTED during V3 cutover';END IF;
  IF EXISTS(SELECT 1 FROM kessho_studio_migration_v3.legacy_entries m WHERE m.legacy_entry_id=NEW.preset_id) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Preset migrated to V3; upgrade required (legacy version rejected)';END IF;
 END IF;
 RETURN NEW;
END;
$fn$;
CREATE FUNCTION kessho_studio_migration_v3.guard_old_ref() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE parent uuid;target uuid;key text;
BEGIN
 SELECT v.preset_id INTO parent FROM public.preset_versions_v2 v WHERE v.id=NEW.version_id;
 IF TG_TABLE_NAME='preset_version_refs_v2' THEN target:=NEW.target_preset_id;END IF;
 PERFORM 1 FROM public.presets_v2 p WHERE p.id=parent OR p.id=target ORDER BY p.id FOR SHARE;
 SELECT p.owner_key INTO key FROM public.presets_v2 p WHERE p.id=parent;
 IF key LIKE 'user:%' THEN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Legacy private preset mutation requires READ COMMITTED during V3 cutover';END IF;
  IF EXISTS(SELECT 1 FROM kessho_studio_migration_v3.legacy_entries m WHERE m.legacy_entry_id=parent OR m.legacy_entry_id=target) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Preset migrated to V3; upgrade required (legacy reference rejected)';END IF;
 END IF;
 RETURN NEW;
END;
$fn$;
CREATE TRIGGER z_v3_cutover_guard BEFORE UPDATE ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_migration_v3.guard_old_entry();
ALTER TABLE public.presets_v2 ENABLE ALWAYS TRIGGER z_v3_cutover_guard;
CREATE TRIGGER z_v3_cutover_guard BEFORE INSERT ON public.preset_versions_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_migration_v3.guard_old_version();
ALTER TABLE public.preset_versions_v2 ENABLE ALWAYS TRIGGER z_v3_cutover_guard;
CREATE TRIGGER z_v3_cutover_guard BEFORE INSERT ON public.preset_version_refs_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_migration_v3.guard_old_ref();
ALTER TABLE public.preset_version_refs_v2 ENABLE ALWAYS TRIGGER z_v3_cutover_guard;
CREATE TRIGGER z_v3_cutover_guard BEFORE INSERT ON public.preset_version_content_refs_v2 FOR EACH ROW EXECUTE FUNCTION kessho_studio_migration_v3.guard_old_ref();
ALTER TABLE public.preset_version_content_refs_v2 ENABLE ALWAYS TRIGGER z_v3_cutover_guard;

-- Admin-only activation of one already compared private entry. Original rows
-- are not altered; no automatic public ownership, unresolved or current Journey remapping.
CREATE FUNCTION kessho_studio_migration_v3.activate_mapping(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE old_id uuid;new_id uuid;old_head uuid;new_head uuid;old_owner uuid;old_p public.presets_v2%ROWTYPE;new_e kessho_studio_v3.entries%ROWTYPE;
 source jsonb;source_v jsonb;old_v jsonb;row_plan jsonb;old_vid uuid;new_vid uuid;new_v kessho_studio_v3.versions%ROWTYPE;classification text;proof text;entry_proof text;expected_level smallint;expected_scope text;i integer:=0;plans jsonb;prior_id uuid;result jsonb;
BEGIN
 IF NOT public.kessho_studio_migration_ready_v3() OR current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Verified V3 migration capability and READ COMMITTED required';END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['legacyEntryId','v3EntryId','expectedLegacyHeadId','expectedV3HeadId','sourceFingerprint','comparisonFingerprint','versions'],ARRAY['legacyEntryId','v3EntryId','expectedLegacyHeadId','expectedV3HeadId','sourceFingerprint','comparisonFingerprint','versions']);
 old_id:=(request->>'legacyEntryId')::uuid;new_id:=(request->>'v3EntryId')::uuid;old_head:=(request->>'expectedLegacyHeadId')::uuid;new_head:=(request->>'expectedV3HeadId')::uuid;entry_proof:=request->>'comparisonFingerprint';plans:=request->'versions';
 IF old_id IS NULL OR new_id IS NULL OR old_head IS NULL OR new_head IS NULL OR COALESCE(entry_proof,'')!~'^[0-9a-f]{64}$' OR COALESCE(request->>'sourceFingerprint','')!~'^[0-9a-f]{64}$' OR jsonb_typeof(plans) IS DISTINCT FROM 'array' OR jsonb_array_length(plans)<1 THEN RAISE EXCEPTION 'Legacy mapping request invalid';END IF;
 SELECT * INTO old_p FROM public.presets_v2 p WHERE p.id=old_id FOR UPDATE;
 IF NOT FOUND OR old_p.owner_user_id IS NULL OR old_p.owner_key IS DISTINCT FROM 'user:'||old_p.owner_user_id::text OR old_p.visibility<>'private' OR old_p.type::text NOT IN ('state','source','kit','engine') OR (old_p.archived AND old_p.deleted_at IS NULL) OR 'internal-derived'=ANY(old_p.tags) THEN RAISE EXCEPTION 'Legacy owner-private eligible entry required';END IF;
 old_owner:=old_p.owner_user_id;
 IF EXISTS(SELECT 1 FROM kessho_studio_migration_v3.legacy_entries m WHERE m.legacy_entry_id=old_id OR (m.owner_id=old_owner AND m.v3_entry_id=new_id)) THEN RAISE EXCEPTION 'Legacy mapping already activated';END IF;
 IF old_p.latest_version_id IS DISTINCT FROM old_head THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Legacy head changed during backfill';END IF;
 SELECT * INTO new_e FROM kessho_studio_v3.entries e WHERE e.owner_id=old_owner AND e.entry_id=new_id FOR UPDATE;
 expected_level:=CASE old_p.type::text WHEN 'state' THEN 4 WHEN 'source' THEN 3 WHEN 'kit' THEN 2 WHEN 'engine' THEN 1 END;
 expected_scope:=CASE WHEN expected_level=4 THEN 'global' ELSE old_p.scope END;
 IF NOT EXISTS(SELECT 1 FROM kessho_studio_v3.scope_registry s WHERE s.level=expected_level AND s.scope=expected_scope) THEN
  expected_scope:=CASE expected_scope WHEN 'dynamicsDrift' THEN 'degradeDrift' WHEN 'dynamicsErosion' THEN 'degradeErosion' WHEN 'dynamicsEq1' THEN 'equalizer' WHEN 'dynamicsEq2' THEN 'equalizer' WHEN 'dynamicsSaturation' THEN 'saturator' ELSE expected_scope END;
 END IF;
 IF NOT FOUND OR new_e.head_version_id IS DISTINCT FROM new_head OR (new_e.level,new_e.scope) IS DISTINCT FROM (expected_level,expected_scope) THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='V3 comparison entry/head/scope unavailable or changed';END IF;
 -- Refuse cutover while an unmapped active V2 parent still intentionally
 -- follows this entry's current head (especially Journey). Migrate parents first.
 IF EXISTS(SELECT 1 FROM public.preset_version_refs_v2 r JOIN public.preset_versions_v2 v ON v.id=r.version_id JOIN public.presets_v2 parent ON parent.id=v.preset_id
   WHERE r.target_preset_id=old_id AND r.follow_latest AND parent.latest_version_id=v.id AND parent.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM kessho_studio_migration_v3.legacy_entries m WHERE m.legacy_entry_id=parent.id))
 THEN RAISE EXCEPTION 'Unmigrated active latest-follow dependency; pin/migrate parent or preserve legacy writer';END IF;
 source:=kessho_studio_migration_v3.capture_entry(old_id);
 IF source->>'fingerprint' IS DISTINCT FROM request->>'sourceFingerprint' THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Legacy stored source changed during backfill';END IF;
 IF jsonb_array_length(source->'versions')<>jsonb_array_length(plans) OR new_e.head_revision<>jsonb_array_length(plans) THEN RAISE EXCEPTION 'Every retained legacy version and destination revision must be compared';END IF;
 IF old_p.deleted_at IS DISTINCT FROM new_e.trashed_at OR old_p.name IS DISTINCT FROM new_e.name OR old_p.created_at IS DISTINCT FROM new_e.created_at OR old_p.updated_at IS DISTINCT FROM new_e.updated_at
 OR new_e.metadata->>'author' IS DISTINCT FROM old_p.author OR new_e.metadata->>'library' IS DISTINCT FROM old_p.library::text OR new_e.metadata->>'creator' IS DISTINCT FROM old_p.creator
 OR new_e.metadata->>'description' IS DISTINCT FROM old_p.description OR COALESCE(new_e.metadata->'tags','null'::jsonb) IS DISTINCT FROM to_jsonb(old_p.tags)
 OR new_e.metadata->>'familyName' IS DISTINCT FROM old_p.family_name OR new_e.metadata->>'variantName' IS DISTINCT FROM old_p.variant_name
 OR (new_e.metadata->>'variantRank')::integer IS DISTINCT FROM old_p.variant_rank OR (new_e.metadata->>'rating')::smallint IS DISTINCT FROM old_p.rating OR (new_e.metadata->>'playCount')::bigint IS DISTINCT FROM old_p.play_count
 THEN RAISE EXCEPTION 'Preserved listing metadata/time/trash comparison mismatch';END IF;
 INSERT INTO kessho_studio_migration_v3.legacy_entries(legacy_entry_id,owner_id,v3_entry_id,legacy_head_id,legacy_head_no,v3_head_id,source_fingerprint,comparison_fingerprint)
 VALUES(old_id,old_owner,new_id,old_head,old_p.latest_version_no,new_head,source->>'fingerprint',entry_proof);
 FOR source_v IN SELECT value FROM jsonb_array_elements(source->'versions') LOOP
  i:=i+1;old_v:=source_v->'rawVersion';old_vid:=(old_v->>'id')::uuid;row_plan:=plans->(i-1);
  PERFORM kessho_studio_v3.require_keys(row_plan,ARRAY['legacyVersionId','v3VersionId','sourceFingerprint','definitionHash','classification','comparisonFingerprint','matched'],ARRAY['legacyVersionId','v3VersionId','sourceFingerprint','definitionHash','classification','comparisonFingerprint','matched']);
  new_vid:=(row_plan->>'v3VersionId')::uuid;classification:=row_plan->>'classification';proof:=row_plan->>'comparisonFingerprint';
  IF (row_plan->>'legacyVersionId')::uuid IS DISTINCT FROM old_vid OR source_v->>'fingerprint' IS DISTINCT FROM row_plan->>'sourceFingerprint' OR row_plan->'matched' IS DISTINCT FROM 'true'::jsonb OR COALESCE(classification,'') NOT IN ('verified','reconstructed') OR COALESCE(proof,'')!~'^[0-9a-f]{64}$' OR (source_v->>'candidate' LIKE 'unresolved-%') OR (classification='verified' AND source_v->>'candidate'<>'stored-resolved-candidate') THEN RAISE EXCEPTION 'Legacy version comparison unresolved or source fingerprint mismatched';END IF;
  SELECT * INTO new_v FROM kessho_studio_v3.versions v WHERE v.owner_id=old_owner AND v.entry_id=new_id AND v.version_id=new_vid;
  IF NOT FOUND OR new_v.revision<>i OR new_v.parent_version_id IS DISTINCT FROM prior_id OR new_v.root_hash IS DISTINCT FROM row_plan->>'definitionHash' OR new_v.note IS DISTINCT FROM old_v->>'note' OR new_v.created_at IS DISTINCT FROM (old_v->>'created_at')::timestamptz THEN RAISE EXCEPTION 'V3 historical comparison mismatch';END IF;
  INSERT INTO kessho_studio_migration_v3.legacy_versions VALUES(old_vid,old_id,old_owner,new_id,(old_v->>'version_no')::int,new_vid,new_v.root_hash,source_v->>'fingerprint',classification,proof);
  prior_id:=new_vid;
 END LOOP;
 IF old_vid IS DISTINCT FROM old_head OR new_vid IS DISTINCT FROM new_head THEN RAISE EXCEPTION 'Legacy and V3 mapped heads do not match compared histories';END IF;
 result:=jsonb_build_object('legacyEntryId',old_id,'v3EntryId',new_id,'legacyHeadVersionId',old_head,'v3HeadVersionId',new_head,'versionCount',i,'sourceFingerprint',source->>'fingerprint','comparisonFingerprint',entry_proof,'writePath','v3');
 RETURN result;
END;
$fn$;
CREATE FUNCTION public.kessho_get_studio_legacy_mapping_v3(legacy_entry_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();m kessho_studio_migration_v3.legacy_entries%ROWTYPE;
BEGIN
 IF NOT public.kessho_studio_migration_ready_v3() THEN RAISE EXCEPTION 'V3 migration capability unavailable';END IF;
 SELECT * INTO m FROM kessho_studio_migration_v3.legacy_entries x WHERE x.owner_id=u AND x.legacy_entry_id=kessho_get_studio_legacy_mapping_v3.legacy_entry_id;
 IF NOT FOUND THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('legacyEntryId',m.legacy_entry_id,'v3EntryId',m.v3_entry_id,'legacyHeadVersionId',m.legacy_head_id,'v3HeadVersionId',m.v3_head_id,'writePath','v3','versions',(SELECT COALESCE(jsonb_agg(jsonb_build_object('legacyVersionId',v.legacy_version_id,'legacyVersionNo',v.legacy_version_no,'v3VersionId',v.v3_version_id,'definitionHash',v.definition_hash,'classification',v.classification) ORDER BY v.legacy_version_no),'[]'::jsonb) FROM kessho_studio_migration_v3.legacy_versions v WHERE v.owner_id=u AND v.legacy_entry_id=m.legacy_entry_id));
END;
$fn$;

CREATE FUNCTION public.kessho_list_studio_legacy_mappings_v3(after_legacy_entry_id uuid DEFAULT NULL,limit_count integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();result jsonb;
BEGIN
 IF NOT public.kessho_studio_migration_ready_v3() THEN RAISE EXCEPTION 'V3 migration capability unavailable';END IF;
 IF limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'V3 legacy mapping page bound invalid';END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('legacyEntryId',p.legacy_entry_id,'v3EntryId',p.v3_entry_id) ORDER BY p.legacy_entry_id),'[]'::jsonb) INTO result
 FROM (SELECT m.legacy_entry_id,m.v3_entry_id FROM kessho_studio_migration_v3.legacy_entries m WHERE m.owner_id=u AND (after_legacy_entry_id IS NULL OR m.legacy_entry_id>after_legacy_entry_id) ORDER BY m.legacy_entry_id LIMIT limit_count) p;
 RETURN result;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.kessho_studio_preservation_ready_v1()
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
    ('public.touch_preset_updated_at_v2()','9b1889f56258bf9d6554213c05019c76',FALSE,NULL::text),
    ('kessho_studio_migration_v3.guard_old_entry()','b86f0ceefd82ce2f9319e91cadc965c0',TRUE,'search_path=""'),
    ('kessho_studio_migration_v3.guard_old_version()','ee4c8f4f00c7a8a6806dde81e25136c4',TRUE,'search_path=""'),
    ('kessho_studio_migration_v3.guard_old_ref()','69c9e4650f67e6c2bcdb94c763c68f39',TRUE,'search_path=""')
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
    ('public.presets_v2','kessho_preservation_referenced_trash_v1',19,'kessho_studio_privacy.kessho_preservation_referenced_trash_v1()'),
    ('public.presets_v2','z_v3_cutover_guard',19,'kessho_studio_migration_v3.guard_old_entry()'),
    ('public.preset_versions_v2','z_v3_cutover_guard',7,'kessho_studio_migration_v3.guard_old_version()'),
    ('public.preset_version_refs_v2','z_v3_cutover_guard',7,'kessho_studio_migration_v3.guard_old_ref()'),
    ('public.preset_version_content_refs_v2','z_v3_cutover_guard',7,'kessho_studio_migration_v3.guard_old_ref()')
   ) e(rel,n,kind,fn)
   LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(e.rel) AND t.tgname=e.n
   WHERE t.oid IS NULL OR t.tgenabled IS DISTINCT FROM 'A'::"char" OR t.tgtype::integer IS DISTINCT FROM e.kind
     OR t.tgfoid IS DISTINCT FROM pg_catalog.to_regprocedure(e.fn) OR t.tgisinternal OR t.tgnargs<>0
     OR t.tgqual IS NOT NULL OR t.tgconstraint<>0 OR t.tgattr::text<>'')
 AND (SELECT count(*) FROM pg_catalog.pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN (SELECT pg_catalog.to_regclass(rel) FROM unnest(ARRAY['public.presets_v2','public.preset_versions_v2','public.preset_version_refs_v2','public.preset_version_content_refs_v2','public.preset_payloads_v2','kessho_studio_privacy.kessho_studio_private_payloads_v1']) rel))=24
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
 ]) sig WHERE pg_catalog.has_function_privilege('anon',sig,'EXECUTE') OR pg_catalog.has_function_privilege('authenticated',sig,'EXECUTE'))
 AND NOT EXISTS (SELECT 1 FROM (VALUES ('kessho_studio_migration_v3.legacy_entries','v3_mapping_forbid_delete',42,'kessho_studio_v3.deny_delete()'),
    ('kessho_studio_migration_v3.legacy_entries','v3_mapping_forbid_mutation',19,'kessho_studio_v3.deny_mutation()'),
    ('kessho_studio_migration_v3.legacy_versions','v3_mapping_forbid_delete',42,'kessho_studio_v3.deny_delete()'),
    ('kessho_studio_migration_v3.legacy_versions','v3_mapping_forbid_mutation',19,'kessho_studio_v3.deny_mutation()')) e(rel,n,kind,fn)
 LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(e.rel) AND t.tgname=e.n
 WHERE t.oid IS NULL OR t.tgenabled IS DISTINCT FROM 'A'::"char" OR t.tgtype::integer IS DISTINCT FROM e.kind
 OR t.tgfoid IS DISTINCT FROM pg_catalog.to_regprocedure(e.fn) OR t.tgisinternal OR t.tgnargs<>0 OR t.tgqual IS NOT NULL OR t.tgconstraint<>0 OR t.tgattr::text<>'')
 AND (SELECT count(*) FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_migration_v3' AND NOT t.tgisinternal)=4
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_migration_v3' AND c.relkind='r' AND
  (NOT c.relrowsecurity OR EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid)
   OR EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role) WHERE pg_catalog.has_table_privilege(r.role,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))))
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role) WHERE pg_catalog.has_schema_privilege(r.role,'kessho_studio_migration_v3','USAGE,CREATE'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='kessho_studio_migration_v3' AND (pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')))
,
 FALSE);
$ready$;
CREATE FUNCTION public.kessho_studio_migration_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_convenience_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_convenience_ready_v3()') AND pg_catalog.md5(p.prosrc)='eca49d8e28f6a08dac2699d5b5e4ccb5' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_preservation_ready_v1()') AND pg_catalog.md5(p.prosrc)='92e41594d0f7f172d11ae51c7352288b' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND (SELECT count(*)=2 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_migration_v3' AND c.relkind='r')
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('kessho_studio_migration_v3.capture_version(uuid)','0ad567007ae95bca85332c34c2e3562e',false,false),
('kessho_studio_migration_v3.capture_entry(uuid)','6e00623cb9d9d6810d135a7edaa08545',false,false),
('kessho_studio_migration_v3.inventory_page(uuid,integer)','7163a76c4533428334f2c417f0b45dbb',false,false),
('kessho_studio_migration_v3.guard_old_entry()','b86f0ceefd82ce2f9319e91cadc965c0',true,false),
('kessho_studio_migration_v3.guard_old_version()','ee4c8f4f00c7a8a6806dde81e25136c4',true,false),
('kessho_studio_migration_v3.guard_old_ref()','69c9e4650f67e6c2bcdb94c763c68f39',true,false),
('kessho_studio_migration_v3.activate_mapping(jsonb)','01ae279c9242c6519bbf82b54a1849d2',false,false),
('public.kessho_get_studio_legacy_mapping_v3(uuid)','ed69fa3fe86f6be9f8b37f98e55db0a8',true,true),
('public.kessho_list_studio_legacy_mappings_v3(uuid,integer)','aa0cf8681e0d9cb8e5a1fae1ed93aa72',true,true)) f(sig,body,definer,api)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR p.prosecdef<>f.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')<>f.api
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),false);
$ready$;
REVOKE ALL ON ALL TABLES IN SCHEMA kessho_studio_migration_v3 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA kessho_studio_migration_v3 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kessho_get_studio_legacy_mapping_v3(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_legacy_mapping_v3(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_list_studio_legacy_mappings_v3(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_list_studio_legacy_mappings_v3(uuid,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_studio_migration_ready_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_studio_migration_ready_v3() TO anon, authenticated;
DO $verify$
BEGIN IF public.kessho_studio_migration_ready_v3() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'V3 migration readiness failed; transaction rolled back';END IF;END;
$verify$;
COMMIT;
