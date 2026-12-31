CREATE OR REPLACE FUNCTION public.kessho_purge_deleted_presets_v2(dry_run_mode boolean DEFAULT true, private_retention interval DEFAULT '30 days'::interval, public_retention interval DEFAULT '180 days'::interval, batch_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  safe_limit INTEGER := LEAST(GREATEST(COALESCE(batch_limit, 500), 1), 5000);
  candidate_preset_count INTEGER := 0;
  candidate_version_count INTEGER := 0;
  candidate_ref_count INTEGER := 0;
  candidate_content_ref_count INTEGER := 0;
  orphan_payload_count INTEGER := 0;
  orphan_payload_bytes BIGINT := 0;
  deleted_preset_count INTEGER := 0;
  deleted_version_count INTEGER := 0;
  deleted_ref_count INTEGER := 0;
  deleted_content_ref_count INTEGER := 0;
  deleted_payload_count INTEGER := 0;
  deleted_payload_bytes BIGINT := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('kessho_purge_deleted_presets_v2')) THEN
    RETURN jsonb_build_object(
      'dry_run', dry_run_mode,
      'lock_acquired', false,
      'deleted_presets', 0,
      'deleted_versions', 0,
      'deleted_refs', 0,
      'deleted_content_refs', 0,
      'orphan_payload_rows', 0,
      'orphan_payload_bytes', 0
    );
  END IF;

  DROP TABLE IF EXISTS purge_candidate_presets;

  CREATE TEMP TABLE purge_candidate_presets ON COMMIT DROP AS
  SELECT preset.id
    FROM public.presets_v2 preset
   WHERE preset.deleted_at IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
         FROM public.preset_version_refs_v2 active_ref
        WHERE active_ref.target_preset_id = preset.id
     )
     AND (
       (
         preset.visibility = 'private'
         AND preset.deleted_at <= now() - private_retention
         AND NOT ('system' = ANY(COALESCE(preset.tags, ARRAY[]::TEXT[])))
         AND NOT ('factory' = ANY(COALESCE(preset.tags, ARRAY[]::TEXT[])))
       )
       OR (
         preset.visibility IN ('public', 'featured')
         AND preset.visibility <> 'featured'
         AND preset.deleted_at <= now() - public_retention
         AND NOT ('system' = ANY(COALESCE(preset.tags, ARRAY[]::TEXT[])))
         AND NOT ('factory' = ANY(COALESCE(preset.tags, ARRAY[]::TEXT[])))
       )
     )
   ORDER BY preset.deleted_at ASC
   LIMIT safe_limit;

  SELECT count(*) INTO candidate_preset_count FROM purge_candidate_presets;

  SELECT count(*)
    INTO candidate_version_count
    FROM public.preset_versions_v2 version
    JOIN purge_candidate_presets preset ON preset.id = version.preset_id;

  SELECT count(*)
    INTO candidate_ref_count
    FROM public.preset_version_refs_v2 ref
    JOIN public.preset_versions_v2 version ON version.id = ref.version_id
    JOIN purge_candidate_presets preset ON preset.id = version.preset_id;

  SELECT count(*)
    INTO candidate_content_ref_count
    FROM public.preset_version_content_refs_v2 content_ref
    JOIN public.preset_versions_v2 version ON version.id = content_ref.version_id
    JOIN purge_candidate_presets preset ON preset.id = version.preset_id;

  WITH referenced_hashes AS (
    SELECT override_hash AS hash FROM public.preset_versions_v2 WHERE override_hash IS NOT NULL
    UNION
    SELECT metadata_hash FROM public.preset_versions_v2 WHERE metadata_hash IS NOT NULL
    UNION
    SELECT patch_from_prev_hash FROM public.preset_versions_v2 WHERE patch_from_prev_hash IS NOT NULL
    UNION
    SELECT resolved_hash FROM public.preset_versions_v2 WHERE resolved_hash IS NOT NULL
    UNION
    SELECT override_hash FROM public.preset_version_refs_v2 WHERE override_hash IS NOT NULL
    UNION
    SELECT content_hash FROM public.preset_version_content_refs_v2
    UNION
    SELECT latest_resolved_hash FROM public.presets_v2 WHERE latest_resolved_hash IS NOT NULL
    UNION
    SELECT latest_metadata_hash FROM public.presets_v2 WHERE latest_metadata_hash IS NOT NULL
  )
  SELECT count(*), COALESCE(sum(payload.payload_bytes), 0)
    INTO orphan_payload_count, orphan_payload_bytes
    FROM public.preset_payloads_v2 payload
    LEFT JOIN referenced_hashes refs USING (hash)
   WHERE refs.hash IS NULL;

  IF dry_run_mode THEN
    RETURN jsonb_build_object(
      'dry_run', true,
      'lock_acquired', true,
      'candidate_presets', candidate_preset_count,
      'candidate_versions', candidate_version_count,
      'candidate_refs', candidate_ref_count,
      'candidate_content_refs', candidate_content_ref_count,
      'orphan_payload_rows', orphan_payload_count,
      'orphan_payload_bytes', orphan_payload_bytes,
      'deleted_presets', 0,
      'deleted_versions', 0,
      'deleted_refs', 0,
      'deleted_content_refs', 0,
      'deleted_payload_rows', 0,
      'deleted_payload_bytes', 0
    );
  END IF;

  WITH deleted AS (
    DELETE FROM public.preset_version_refs_v2 ref
    USING public.preset_versions_v2 version, purge_candidate_presets preset
    WHERE ref.version_id = version.id
      AND version.preset_id = preset.id
    RETURNING ref.version_id
  )
  SELECT count(*) INTO deleted_ref_count FROM deleted;

  WITH deleted AS (
    DELETE FROM public.preset_version_content_refs_v2 content_ref
    USING public.preset_versions_v2 version, purge_candidate_presets preset
    WHERE content_ref.version_id = version.id
      AND version.preset_id = preset.id
    RETURNING content_ref.version_id
  )
  SELECT count(*) INTO deleted_content_ref_count FROM deleted;

  WITH deleted AS (
    DELETE FROM public.preset_versions_v2 version
    USING purge_candidate_presets preset
    WHERE version.preset_id = preset.id
    RETURNING version.id
  )
  SELECT count(*) INTO deleted_version_count FROM deleted;

  WITH deleted AS (
    DELETE FROM public.presets_v2 preset
    USING purge_candidate_presets candidate
    WHERE preset.id = candidate.id
    RETURNING preset.id
  )
  SELECT count(*) INTO deleted_preset_count FROM deleted;

  WITH referenced_hashes AS (
    SELECT override_hash AS hash FROM public.preset_versions_v2 WHERE override_hash IS NOT NULL
    UNION
    SELECT metadata_hash FROM public.preset_versions_v2 WHERE metadata_hash IS NOT NULL
    UNION
    SELECT patch_from_prev_hash FROM public.preset_versions_v2 WHERE patch_from_prev_hash IS NOT NULL
    UNION
    SELECT resolved_hash FROM public.preset_versions_v2 WHERE resolved_hash IS NOT NULL
    UNION
    SELECT override_hash FROM public.preset_version_refs_v2 WHERE override_hash IS NOT NULL
    UNION
    SELECT content_hash FROM public.preset_version_content_refs_v2
    UNION
    SELECT latest_resolved_hash FROM public.presets_v2 WHERE latest_resolved_hash IS NOT NULL
    UNION
    SELECT latest_metadata_hash FROM public.presets_v2 WHERE latest_metadata_hash IS NOT NULL
  ),
  candidates AS (
    SELECT payload.hash, payload.payload_bytes
      FROM public.preset_payloads_v2 payload
      LEFT JOIN referenced_hashes refs USING (hash)
     WHERE refs.hash IS NULL
     ORDER BY payload.last_seen_at ASC, payload.created_at ASC
     LIMIT safe_limit
  ),
  deleted AS (
    DELETE FROM public.preset_payloads_v2 payload
    USING candidates
    WHERE payload.hash = candidates.hash
    RETURNING candidates.payload_bytes
  )
  SELECT count(*), COALESCE(sum(payload_bytes), 0)
    INTO deleted_payload_count, deleted_payload_bytes
    FROM deleted;

  RETURN jsonb_build_object(
    'dry_run', false,
    'lock_acquired', true,
    'candidate_presets', candidate_preset_count,
    'candidate_versions', candidate_version_count,
    'candidate_refs', candidate_ref_count,
    'candidate_content_refs', candidate_content_ref_count,
    'orphan_payload_rows', orphan_payload_count,
    'orphan_payload_bytes', orphan_payload_bytes,
    'deleted_presets', deleted_preset_count,
    'deleted_versions', deleted_version_count,
    'deleted_refs', deleted_ref_count,
    'deleted_content_refs', deleted_content_ref_count,
    'deleted_payload_rows', deleted_payload_count,
    'deleted_payload_bytes', deleted_payload_bytes
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_purge_recycled_presets_v2(dry_run_mode boolean DEFAULT true, retention interval DEFAULT '30 days'::interval, limit_count integer DEFAULT 100)
 RETURNS TABLE(dry_run boolean, eligible_count bigint, purged_count bigint, blocked_by_refs_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  selected_count BIGINT := 0;
  removed_count BIGINT := 0;
  total_selected BIGINT := 0;
  total_removed BIGINT := 0;
  remaining_limit INTEGER := GREATEST(COALESCE(limit_count, 100), 0);
BEGIN
  IF retention < INTERVAL '0 seconds' THEN
    RAISE EXCEPTION 'retention must be non-negative';
  END IF;

  IF NOT pg_try_advisory_xact_lock(hashtext('kessho_preset_lifecycle_v2')) THEN
    RETURN QUERY SELECT dry_run_mode, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS kessho_recycled_preset_purge_candidates (
    id UUID PRIMARY KEY
  ) ON COMMIT DROP;

  LOOP
    EXIT WHEN remaining_limit <= 0;
    TRUNCATE kessho_recycled_preset_purge_candidates;

    INSERT INTO kessho_recycled_preset_purge_candidates(id)
    SELECT preset.id
      FROM public.presets_v2 preset
     WHERE preset.deleted_at IS NOT NULL
       AND preset.deleted_at <= now() - retention
       AND NOT EXISTS (
         SELECT 1
           FROM public.preset_version_refs_v2 ref
          WHERE ref.target_preset_id = preset.id
       )
     ORDER BY preset.deleted_at ASC, preset.created_at ASC
     LIMIT remaining_limit;

    SELECT COUNT(*) INTO selected_count
      FROM kessho_recycled_preset_purge_candidates;
    total_selected := total_selected + selected_count;

    EXIT WHEN dry_run_mode OR selected_count = 0;

    DELETE FROM public.presets_v2 preset
     USING kessho_recycled_preset_purge_candidates candidate
     WHERE preset.id = candidate.id;

    GET DIAGNOSTICS removed_count = ROW_COUNT;
    total_removed := total_removed + removed_count;
    remaining_limit := remaining_limit - removed_count;
    EXIT WHEN removed_count = 0;
  END LOOP;

  RETURN QUERY
  SELECT
    dry_run_mode,
    total_selected,
    total_removed,
    (
      SELECT COUNT(*)
        FROM public.presets_v2 preset
       WHERE preset.deleted_at IS NOT NULL
         AND preset.deleted_at <= now() - retention
         AND EXISTS (
           SELECT 1
             FROM public.preset_version_refs_v2 ref
            WHERE ref.target_preset_id = preset.id
         )
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_run_preset_storage_maintenance_v2(dry_run_mode boolean DEFAULT true, orphan_payload_limit integer DEFAULT 1000)
 RETURNS TABLE(dry_run boolean, refs_converted bigint, historical_resolved_caches_cleared bigint, orphan_payloads_deleted bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  safe_limit INTEGER := LEAST(GREATEST(COALESCE(orphan_payload_limit, 1000), 0), 5000);
  converted_count BIGINT := 0;
  cleared_count BIGINT := 0;
  deleted_payload_count BIGINT := 0;
BEGIN
  IF NOT pg_catalog.pg_try_advisory_xact_lock(
    pg_catalog.hashtext('kessho_preset_storage_maintenance_v2')
  ) THEN
    RETURN QUERY SELECT dry_run_mode, 0::BIGINT, 0::BIGINT, 0::BIGINT;
    RETURN;
  END IF;

  IF dry_run_mode THEN
    SELECT COUNT(*)
      INTO converted_count
      FROM public.preset_version_refs_v2 ref
     WHERE ref.follow_latest IS DISTINCT FROM TRUE
        OR ref.target_version_no IS NOT NULL;

    SELECT COUNT(*)
      INTO cleared_count
      FROM public.preset_versions_v2 version
     WHERE version.resolved_hash IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
           FROM public.presets_v2 preset
          WHERE preset.latest_version_id = version.id
       )
       AND NOT EXISTS (
         SELECT 1
           FROM public.preset_version_refs_v2 ref
          WHERE ref.version_id = version.id
       );

    WITH clearable_versions AS (
      SELECT version.id
        FROM public.preset_versions_v2 version
       WHERE version.resolved_hash IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
             FROM public.presets_v2 preset
            WHERE preset.latest_version_id = version.id
         )
         AND NOT EXISTS (
           SELECT 1
             FROM public.preset_version_refs_v2 ref
            WHERE ref.version_id = version.id
         )
    ),
    referenced_hashes AS (
      SELECT override_hash AS hash FROM public.preset_versions_v2 WHERE override_hash IS NOT NULL
      UNION SELECT metadata_hash FROM public.preset_versions_v2 WHERE metadata_hash IS NOT NULL
      UNION SELECT patch_from_prev_hash FROM public.preset_versions_v2 WHERE patch_from_prev_hash IS NOT NULL
      UNION SELECT version.resolved_hash
        FROM public.preset_versions_v2 version
       WHERE version.resolved_hash IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM clearable_versions clearable WHERE clearable.id = version.id
         )
      UNION SELECT override_hash FROM public.preset_version_refs_v2 WHERE override_hash IS NOT NULL
      UNION SELECT content_hash FROM public.preset_version_content_refs_v2
      UNION SELECT latest_resolved_hash FROM public.presets_v2 WHERE latest_resolved_hash IS NOT NULL
      UNION SELECT latest_metadata_hash FROM public.presets_v2 WHERE latest_metadata_hash IS NOT NULL
    )
    SELECT COUNT(*)
      INTO deleted_payload_count
      FROM public.preset_payloads_v2 payload
      LEFT JOIN referenced_hashes refs USING (hash)
     WHERE refs.hash IS NULL;
  ELSE
    UPDATE public.preset_version_refs_v2 ref
       SET follow_latest = TRUE,
           target_version_no = NULL
     WHERE ref.follow_latest IS DISTINCT FROM TRUE
        OR ref.target_version_no IS NOT NULL;
    GET DIAGNOSTICS converted_count = ROW_COUNT;

    UPDATE public.preset_versions_v2 version
       SET resolved_hash = NULL
     WHERE version.resolved_hash IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
           FROM public.presets_v2 preset
          WHERE preset.latest_version_id = version.id
       )
       AND NOT EXISTS (
         SELECT 1
           FROM public.preset_version_refs_v2 ref
          WHERE ref.version_id = version.id
       );
    GET DIAGNOSTICS cleared_count = ROW_COUNT;

    PERFORM public.kessho_prune_internal_derived_v2();

    WITH referenced_hashes AS (
      SELECT override_hash AS hash FROM public.preset_versions_v2 WHERE override_hash IS NOT NULL
      UNION SELECT metadata_hash FROM public.preset_versions_v2 WHERE metadata_hash IS NOT NULL
      UNION SELECT patch_from_prev_hash FROM public.preset_versions_v2 WHERE patch_from_prev_hash IS NOT NULL
      UNION SELECT resolved_hash FROM public.preset_versions_v2 WHERE resolved_hash IS NOT NULL
      UNION SELECT override_hash FROM public.preset_version_refs_v2 WHERE override_hash IS NOT NULL
      UNION SELECT content_hash FROM public.preset_version_content_refs_v2
      UNION SELECT latest_resolved_hash FROM public.presets_v2 WHERE latest_resolved_hash IS NOT NULL
      UNION SELECT latest_metadata_hash FROM public.presets_v2 WHERE latest_metadata_hash IS NOT NULL
    ),
    candidates AS (
      SELECT payload.hash
        FROM public.preset_payloads_v2 payload
        LEFT JOIN referenced_hashes refs USING (hash)
       WHERE refs.hash IS NULL
       ORDER BY payload.last_seen_at ASC, payload.created_at ASC
       LIMIT safe_limit
    )
    DELETE FROM public.preset_payloads_v2 payload
     USING candidates
     WHERE payload.hash = candidates.hash;
    GET DIAGNOSTICS deleted_payload_count = ROW_COUNT;
  END IF;

  RETURN QUERY
    SELECT dry_run_mode, converted_count, cleared_count, deleted_payload_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_run_preset_lifecycle_maintenance_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  pruned_internal INTEGER := 0;
  purge_result JSONB := '{}'::JSONB;
  storage_result JSONB := '{}'::JSONB;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('kessho_preset_lifecycle_v2')) THEN
    RETURN jsonb_build_object('lock_acquired', FALSE);
  END IF;

  pruned_internal := public.kessho_prune_internal_derived_v2();
  purge_result := public.kessho_purge_deleted_presets_v2(
    FALSE,
    INTERVAL '30 days',
    INTERVAL '180 days',
    500
  );
  SELECT to_jsonb(result)
    INTO storage_result
    FROM public.kessho_run_preset_storage_maintenance_v2(FALSE, 1000) result;

  RETURN jsonb_build_object(
    'lock_acquired', TRUE,
    'pruned_internal_presets', pruned_internal,
    'purge', purge_result,
    'storage', COALESCE(storage_result, '{}'::JSONB)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.kessho_prune_preset_versions_v2(keep_count integer DEFAULT 5)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  deleted_count INTEGER := 0;
BEGIN
  IF keep_count < 1 THEN
    RAISE EXCEPTION 'keep_count must be >= 1';
  END IF;

  WITH ranked AS (
    SELECT
      id,
      row_number() OVER (PARTITION BY preset_id ORDER BY version_no DESC) AS version_rank
    FROM public.preset_versions_v2
  )
  DELETE FROM public.preset_versions_v2 v
  USING ranked r
  WHERE v.id = r.id
    AND r.version_rank > keep_count;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.kessho_purge_deleted_presets_v2(boolean,interval,interval,integer) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.kessho_purge_deleted_presets_v2(boolean,interval,interval,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.kessho_purge_recycled_presets_v2(boolean,interval,integer) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.kessho_purge_recycled_presets_v2(boolean,interval,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.kessho_run_preset_storage_maintenance_v2(boolean,integer) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.kessho_run_preset_storage_maintenance_v2(boolean,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.kessho_run_preset_lifecycle_maintenance_v2() FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.kessho_run_preset_lifecycle_maintenance_v2() TO service_role;
REVOKE EXECUTE ON FUNCTION public.kessho_prune_preset_versions_v2(integer) FROM PUBLIC, anon, authenticated;
GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.preset_payloads_v2,public.preset_version_refs_v2,public.preset_versions_v2,public.presets_v2 TO anon, authenticated, service_role;
GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.preset_version_content_refs_v2 TO service_role;
CREATE OR REPLACE FUNCTION public.kessho_preset_storage_v2_dry_run_report(private_retention interval DEFAULT '30 days'::interval, public_retention interval DEFAULT '180 days'::interval)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  WITH latest_versions AS (
    SELECT latest_version_id AS id
      FROM public.presets_v2
     WHERE latest_version_id IS NOT NULL
  ),
  fixed_refs AS (
    SELECT COUNT(*) AS count
      FROM public.preset_version_refs_v2
     WHERE follow_latest IS DISTINCT FROM TRUE
        OR target_version_no IS NOT NULL
  ),
  historical_resolved AS (
    SELECT COUNT(*) AS count,
           COALESCE(SUM(payload.payload_bytes), 0) AS bytes
      FROM public.preset_versions_v2 version
      LEFT JOIN public.preset_payloads_v2 payload ON payload.hash = version.resolved_hash
     WHERE version.resolved_hash IS NOT NULL
       AND version.id NOT IN (SELECT id FROM latest_versions)
  ),
  duplicate_active_identities AS (
    SELECT COUNT(*) AS groups
      FROM (
        SELECT owner_key, type, COALESCE(scope, '') AS scope_key, name_key
          FROM public.presets_v2
         WHERE deleted_at IS NULL
         GROUP BY owner_key, type, COALESCE(scope, ''), name_key
        HAVING COUNT(*) > 1
      ) duplicates
  ),
  orphan_payloads AS (
    WITH referenced_hashes AS (
      SELECT override_hash AS hash FROM public.preset_versions_v2 WHERE override_hash IS NOT NULL
      UNION
      SELECT metadata_hash FROM public.preset_versions_v2 WHERE metadata_hash IS NOT NULL
      UNION
      SELECT patch_from_prev_hash FROM public.preset_versions_v2 WHERE patch_from_prev_hash IS NOT NULL
      UNION
      SELECT resolved_hash FROM public.preset_versions_v2 WHERE resolved_hash IS NOT NULL
      UNION
      SELECT override_hash FROM public.preset_version_refs_v2 WHERE override_hash IS NOT NULL
      UNION
      SELECT latest_resolved_hash FROM public.presets_v2 WHERE latest_resolved_hash IS NOT NULL
      UNION
      SELECT latest_metadata_hash FROM public.presets_v2 WHERE latest_metadata_hash IS NOT NULL
    )
    SELECT COUNT(*) AS count,
           COALESCE(SUM(payload.payload_bytes), 0) AS bytes
      FROM public.preset_payloads_v2 payload
      LEFT JOIN referenced_hashes refs USING (hash)
     WHERE refs.hash IS NULL
  ),
  purge_candidates AS (
    SELECT
      COUNT(*) FILTER (
        WHERE deleted_at <= now() - private_retention
          AND visibility = 'private'
          AND NOT ('system' = ANY(tags) OR 'factory' = ANY(tags) OR visibility = 'featured')
      ) AS private_count,
      COUNT(*) FILTER (
        WHERE deleted_at <= now() - public_retention
          AND (visibility IN ('public', 'featured') OR 'system' = ANY(tags) OR 'factory' = ANY(tags))
      ) AS protected_count
    FROM public.presets_v2
    WHERE deleted_at IS NOT NULL
  )
  SELECT jsonb_build_object(
    'fixed_refs_to_convert', fixed_refs.count,
    'historical_resolved_cache_rows', historical_resolved.count,
    'historical_resolved_cache_bytes', historical_resolved.bytes,
    'duplicate_active_logical_identity_groups', duplicate_active_identities.groups,
    'orphan_payload_rows', orphan_payloads.count,
    'orphan_payload_bytes', orphan_payloads.bytes,
    'private_recycled_purge_candidates', purge_candidates.private_count,
    'protected_recycled_purge_candidates', purge_candidates.protected_count
  )
  FROM fixed_refs, historical_resolved, duplicate_active_identities, orphan_payloads, purge_candidates;
$function$;
REVOKE EXECUTE ON FUNCTION public.kessho_preset_storage_v2_dry_run_report(interval,interval) FROM PUBLIC,anon,authenticated;
