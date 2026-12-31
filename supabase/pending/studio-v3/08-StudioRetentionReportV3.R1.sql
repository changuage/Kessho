-- Read-only retention planning, no delete/purge or maintenance re-enable.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $pre$
BEGIN IF public.kessho_studio_full_archive_ready_v3() IS DISTINCT FROM TRUE OR pg_catalog.to_regprocedure('public.kessho_studio_retention_report_ready_v3()') IS NOT NULL THEN RAISE EXCEPTION 'Verified full Studio archive prerequisite required';END IF;END;
$pre$;
CREATE FUNCTION public.kessho_get_studio_retention_report_v3(after_graph_hash text DEFAULT NULL,after_journey_hash text DEFAULT NULL,limit_count integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();result jsonb;
BEGIN
 IF NOT public.kessho_studio_retention_report_ready_v3() THEN RAISE EXCEPTION 'Studio retention report capability unavailable';END IF;
 IF limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 OR (after_graph_hash IS NOT NULL AND after_graph_hash!~'^[0-9a-f]{64}$') OR (after_journey_hash IS NOT NULL AND after_journey_hash!~'^[0-9a-f]{64}$') THEN RAISE EXCEPTION 'Studio retention report page invalid';END IF;
 -- All versions are retained roots, including hidden listings, Trash,
 -- historical exact bindings, and every captured/pinned Journey endpoint.
 WITH RECURSIVE reach(h) AS (
  SELECT root_hash FROM kessho_studio_v3.versions v WHERE v.owner_id=u
  UNION SELECT e.child_hash FROM reach r JOIN kessho_studio_v3.definition_edges e ON e.owner_id=u AND e.parent_hash=r.h
 ), graph_rows AS (
  SELECT d.definition_hash h,octet_length(d.encoded) bytes,EXISTS(SELECT 1 FROM reach r WHERE r.h=d.definition_hash) protected FROM kessho_studio_v3.definitions d WHERE d.owner_id=u
 ), journey_rows AS (
  SELECT d.document_hash h,octet_length(d.encoded) bytes,EXISTS(SELECT 1 FROM kessho_studio_journey_v3.versions v WHERE v.owner_id=u AND v.document_hash=d.document_hash) protected FROM kessho_studio_journey_v3.documents d WHERE d.owner_id=u
 )
 SELECT jsonb_build_object('policy','retain-all-until-explicit-policy','physicalDeletionEnabled',false,
  'graph',jsonb_build_object('entries',(SELECT count(*) FROM kessho_studio_v3.entries e WHERE e.owner_id=u),'trashedEntries',(SELECT count(*) FROM kessho_studio_v3.entries e WHERE e.owner_id=u AND e.trashed_at IS NOT NULL),'retainedVersions',(SELECT count(*) FROM kessho_studio_v3.versions v WHERE v.owner_id=u),
   'protectedCount',(SELECT count(*) FROM graph_rows WHERE protected),'protectedBytes',(SELECT COALESCE(sum(bytes),0) FROM graph_rows WHERE protected),'unreachableCount',(SELECT count(*) FROM graph_rows WHERE NOT protected),'unreachableBytes',(SELECT COALESCE(sum(bytes),0) FROM graph_rows WHERE NOT protected),
   'candidates',(SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',p.h,'bytes',p.bytes) ORDER BY p.h),'[]'::jsonb) FROM (SELECT h,bytes FROM graph_rows WHERE NOT protected AND (after_graph_hash IS NULL OR h>after_graph_hash) ORDER BY h LIMIT limit_count) p)),
  'journeys',jsonb_build_object('entries',(SELECT count(*) FROM kessho_studio_journey_v3.entries e WHERE e.owner_id=u),'trashedEntries',(SELECT count(*) FROM kessho_studio_journey_v3.entries e WHERE e.owner_id=u AND e.trashed_at IS NOT NULL),'retainedVersions',(SELECT count(*) FROM kessho_studio_journey_v3.versions v WHERE v.owner_id=u),
   'protectedCount',(SELECT count(*) FROM journey_rows WHERE protected),'protectedBytes',(SELECT COALESCE(sum(bytes),0) FROM journey_rows WHERE protected),'unreachableCount',(SELECT count(*) FROM journey_rows WHERE NOT protected),'unreachableBytes',(SELECT COALESCE(sum(bytes),0) FROM journey_rows WHERE NOT protected),
   'candidates',(SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',p.h,'bytes',p.bytes) ORDER BY p.h),'[]'::jsonb) FROM (SELECT h,bytes FROM journey_rows WHERE NOT protected AND (after_journey_hash IS NULL OR h>after_journey_hash) ORDER BY h LIMIT limit_count) p)),
  'protectedJourneyBindings',(SELECT count(*) FROM kessho_studio_journey_v3.bindings b WHERE b.owner_id=u),
  'namedProvenanceBindings',(SELECT count(*) FROM kessho_studio_v3.version_bindings b WHERE b.owner_id=u)) INTO result;
 RETURN result;
END;
$fn$;
-- Administrator-only report on a restored authorized legacy copy. All stored
-- revisions, patch bases, content and override hashes protected irrespective of
-- archived/deleted state. Privacy marker-only payloads remain protected as well.
CREATE FUNCTION kessho_studio_migration_v3.retention_report_v2(after_hash text DEFAULT NULL,limit_count integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE result jsonb;
BEGIN
 IF NOT public.kessho_studio_retention_report_ready_v3() OR limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 OR (after_hash IS NOT NULL AND after_hash!~'^[0-9a-f]{64}$') THEN RAISE EXCEPTION 'Legacy retention report capability/page unavailable';END IF;
 WITH used(h) AS (
  SELECT resolved_hash FROM public.preset_versions_v2 UNION SELECT override_hash FROM public.preset_versions_v2 UNION SELECT metadata_hash FROM public.preset_versions_v2 UNION SELECT patch_from_prev_hash FROM public.preset_versions_v2
  UNION SELECT override_hash FROM public.preset_version_refs_v2 UNION SELECT content_hash FROM public.preset_version_content_refs_v2
  UNION SELECT latest_resolved_hash FROM public.presets_v2 UNION SELECT latest_metadata_hash FROM public.presets_v2
  UNION SELECT hash FROM kessho_studio_privacy.kessho_studio_private_payloads_v1
 ), payload_rows AS (
  SELECT p.hash h,octet_length(p.payload::text) bytes,EXISTS(SELECT 1 FROM used u WHERE u.h=p.hash) protected FROM public.preset_payloads_v2 p
 )
 SELECT jsonb_build_object('policy','retain-all-until-explicit-policy','physicalDeletionEnabled',false,
  'retainedEntries',(SELECT count(*) FROM public.presets_v2),'retainedVersions',(SELECT count(*) FROM public.preset_versions_v2),'recycledEntries',(SELECT count(*) FROM public.presets_v2 WHERE deleted_at IS NOT NULL),
  'unboundHiddenListingsStillProtected',(SELECT count(*) FROM public.presets_v2 p WHERE 'internal-derived'=ANY(p.tags) AND NOT EXISTS(SELECT 1 FROM public.preset_version_refs_v2 r WHERE r.target_preset_id=p.id)),
  'protectedCount',(SELECT count(*) FROM payload_rows WHERE protected),'protectedBytes',(SELECT COALESCE(sum(bytes),0) FROM payload_rows WHERE protected),'unreachableCount',(SELECT count(*) FROM payload_rows WHERE NOT protected),'unreachableBytes',(SELECT COALESCE(sum(bytes),0) FROM payload_rows WHERE NOT protected),
  'candidates',(SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',p.h,'bytes',p.bytes) ORDER BY p.h),'[]'::jsonb) FROM (SELECT h,bytes FROM payload_rows WHERE NOT protected AND (after_hash IS NULL OR h>after_hash) ORDER BY h LIMIT limit_count) p)) INTO result;
 RETURN result;
END;
$fn$;
CREATE FUNCTION public.kessho_studio_retention_report_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_full_archive_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_full_archive_ready_v3()') AND pg_catalog.md5(p.prosrc)='c9e783b1fea8b13ba4f9151af11931ce' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.kessho_get_studio_retention_report_v3(text,text,integer)','4982986e37e391bece024efa4dbdf65f',true,true),
('kessho_studio_migration_v3.retention_report_v2(text,integer)','bf6f69510db0c37bdf86ee7313eea6a4',false,false)) f(sig,body,definer,api)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR p.prosecdef<>f.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')<>f.api
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),false);
$ready$;
REVOKE ALL ON FUNCTION public.kessho_get_studio_retention_report_v3(text,text,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_retention_report_v3(text,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION kessho_studio_migration_v3.retention_report_v2(text,integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kessho_studio_retention_report_ready_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_studio_retention_report_ready_v3() TO anon, authenticated;
DO $verify$
BEGIN IF public.kessho_studio_retention_report_ready_v3() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Studio read-only retention report readiness failed';END IF;END;
$verify$;
COMMIT;
