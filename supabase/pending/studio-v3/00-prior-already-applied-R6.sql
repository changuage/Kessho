-- Studio owner-private privacy migration against exact observed live shared-only V2 savers.
-- No existing preset or payload row is edited. Public/shared behavior is preserved,
-- except attempts to attach new private-only hashes/foreign private graph IDs.
-- Explicit publication is a new shared copy using canonical content, not an in-place
-- owner-private graph visibility flip. Legacy orphan payload reads stay unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
LOCK TABLE public.presets_v2, public.preset_payloads_v2,
  public.preset_versions_v2, public.preset_version_refs_v2,
  public.preset_version_content_refs_v2 IN SHARE ROW EXCLUSIVE MODE;
DO $preflight$
BEGIN
  IF pg_catalog.md5(pg_catalog.pg_get_functiondef('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb)'::regprocedure)) IS DISTINCT FROM 'adf57b859703b289f94d9de9fa538392'
     OR pg_catalog.md5(pg_catalog.pg_get_functiondef('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure)) IS DISTINCT FROM '5019e7aeb56272156ffef9061b049df3' THEN
    RAISE EXCEPTION 'Unexpected actual shared V2 save function; privacy migration not applied';
  END IF;
  IF pg_catalog.md5(pg_catalog.pg_get_functiondef('public.increment_plays(uuid)'::regprocedure)) IS DISTINCT FROM 'fbb95dea9a7045a39ccc5fafa687e8b4'
     OR pg_catalog.md5(pg_catalog.pg_get_functiondef('public.kessho_prune_internal_derived_v2()'::regprocedure)) IS DISTINCT FROM 'b05220c124bf47163ea1bf7a58d91e31' THEN
    RAISE EXCEPTION 'Unexpected actual legacy mutation function; privacy migration not applied';
  END IF;
  IF EXISTS (SELECT 1 FROM public.presets_v2 WHERE owner_key IS DISTINCT FROM 'public' OR owner_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Unexpected existing owner-private preset population; privacy migration not applied';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['presets_v2','preset_payloads_v2','preset_versions_v2','preset_version_refs_v2','preset_version_content_refs_v2']) rel
      CROSS JOIN unnest(ARRAY['anon','authenticated']) actor
      WHERE pg_catalog.has_table_privilege(actor, 'public.' || rel, 'INSERT,UPDATE,DELETE')
         OR pg_catalog.has_table_privilege(actor, 'public.' || rel, 'SELECT'))
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid = 'public.preset_payloads_v2'::regclass AND relrowsecurity)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'kessho_studio_privacy')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid='public.preset_payloads_v2'::regclass AND p.polname='preset_payloads_v2_read_authenticated' AND p.polpermissive)
     OR pg_catalog.to_regprocedure('public.kessho_studio_private_presets_ready_v1()') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.kessho_save_studio_private_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected existing private capability or payload policy; privacy migration not applied';
  END IF;
END;
$preflight$;

CREATE SCHEMA kessho_studio_privacy;
REVOKE ALL ON SCHEMA kessho_studio_privacy FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA kessho_studio_privacy TO authenticated;

-- Hash provenance applies only to actual new private-origin INSERTs. A separate
-- marker relation avoids altering payload JSON/API schema or any existing row.
CREATE TABLE kessho_studio_privacy.kessho_studio_private_payloads_v1 (
  hash TEXT PRIMARY KEY REFERENCES public.preset_payloads_v2(hash) ON DELETE CASCADE
);
ALTER TABLE kessho_studio_privacy.kessho_studio_private_payloads_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE kessho_studio_privacy.kessho_studio_private_payloads_v1 FROM PUBLIC, anon, authenticated;

-- Private owner records remain private. All existing shared records satisfy this
-- invariant; account deletion may null the FK but cannot publish the old graph.
ALTER TABLE public.presets_v2 ADD CONSTRAINT kessho_studio_owner_visibility_v1
  CHECK (owner_key NOT LIKE 'user:%' OR visibility IS NOT DISTINCT FROM 'private'::public.preset_visibility_v2);

-- An actual active visible reference is sufficient for a marked hash. The caller
-- is taken exclusively from auth.uid(), never an argument supplied by a client.
CREATE FUNCTION kessho_studio_privacy.kessho_studio_payload_referenced_v1(target_hash TEXT, include_own BOOLEAN)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY INVOKER SET search_path = ''
AS $referenced$
  SELECT EXISTS (
    SELECT 1 FROM public.presets_v2 p
    WHERE p.deleted_at IS NULL
      AND (p.owner_key = 'public' OR p.visibility IN ('public', 'featured')
           OR (include_own AND p.owner_user_id = auth.uid()))
      AND (p.latest_resolved_hash = target_hash OR p.latest_metadata_hash = target_hash
           OR EXISTS (
             SELECT 1 FROM public.preset_versions_v2 v WHERE v.preset_id = p.id
             AND (target_hash IN (v.override_hash, v.metadata_hash, v.patch_from_prev_hash, v.resolved_hash)
                  OR EXISTS (SELECT 1 FROM public.preset_version_refs_v2 r WHERE r.version_id = v.id AND r.override_hash = target_hash)
                  OR EXISTS (SELECT 1 FROM public.preset_version_content_refs_v2 r WHERE r.version_id = v.id AND r.content_hash = target_hash))
           ))
  );
$referenced$;
REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_studio_payload_referenced_v1(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- A boolean access probe returns FALSE both for absent and foreign-only hashes.
-- It is safe to grant for RLS, and retains broad legacy payload read behavior.
CREATE FUNCTION kessho_studio_privacy.kessho_studio_payload_visible_v1(target_hash TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $visible$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.preset_payloads_v2 p WHERE p.hash = target_hash) THEN
    RETURN FALSE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM kessho_studio_privacy.kessho_studio_private_payloads_v1 m WHERE m.hash = target_hash) THEN
    RETURN TRUE;
  END IF;
  RETURN kessho_studio_privacy.kessho_studio_payload_referenced_v1(target_hash, TRUE);
END;
$visible$;
REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_studio_payload_visible_v1(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION kessho_studio_privacy.kessho_studio_payload_visible_v1(TEXT) TO authenticated;
-- Restrictive policy ANDs with existing authenticated SELECT policy; it cannot
-- broaden any existing access. Marker is absent on all historical payloads.
CREATE POLICY kessho_studio_private_payload_guard_v1 ON public.preset_payloads_v2
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (kessho_studio_privacy.kessho_studio_payload_visible_v1(hash));

-- The exact old canonical-hash validator has already checked each supplied row
-- before this helper is called. Knowing a hash alone is not knowing its payload.
-- A known canonical identical payload may be reused by an independent owner;
-- it becomes readable only through a graph that caller has actually authored.
CREATE FUNCTION kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(target_hashes TEXT[], supplied JSONB, include_own BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $attachable$
DECLARE
  target_hash TEXT;
BEGIN
  FOREACH target_hash IN ARRAY target_hashes LOOP
    IF target_hash IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.preset_payloads_v2 p WHERE p.hash = target_hash)
       OR (EXISTS (SELECT 1 FROM kessho_studio_privacy.kessho_studio_private_payloads_v1 m WHERE m.hash = target_hash)
           AND NOT kessho_studio_privacy.kessho_studio_payload_referenced_v1(target_hash, include_own)
           AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(supplied) q
                           JOIN public.preset_payloads_v2 stored ON stored.hash = q->>'hash'
                          WHERE stored.hash = target_hash AND stored.payload = COALESCE(q->'payload', '{}'::jsonb))) THEN
      RAISE EXCEPTION 'Preset payload is unavailable';
    END IF;
  END LOOP;
END;
$attachable$;
REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(TEXT[], JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- Actual first insertion is marked atomically with its payload. Existing hashes
-- remain exactly legacy or marked as before; no declassification during upsert.
CREATE FUNCTION kessho_studio_privacy.kessho_studio_put_private_payload_v1(target_hash TEXT, target_kind TEXT, target_payload JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $put$
BEGIN
  INSERT INTO public.preset_payloads_v2(hash, payload_kind, payload)
    VALUES (target_hash, target_kind, target_payload) ON CONFLICT (hash) DO NOTHING;
  IF FOUND THEN
    INSERT INTO kessho_studio_privacy.kessho_studio_private_payloads_v1(hash) VALUES (target_hash);
  ELSE
    UPDATE public.preset_payloads_v2 SET last_seen_at = now()
      WHERE hash = target_hash AND last_seen_at < now() - INTERVAL '7 days';
  END IF;
END;
$put$;
REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_studio_put_private_payload_v1(TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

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

  WITH ranked_versions AS (
    SELECT
      id,
      row_number() OVER (PARTITION BY preset_id ORDER BY version_no DESC, created_at DESC) AS version_rank
    FROM public.preset_versions_v2
    WHERE preset_id = preset_row.id
  ),
  stale_versions AS (
    SELECT id
    FROM ranked_versions
    WHERE version_rank > 5
  )
  DELETE FROM public.preset_versions_v2 version
  USING stale_versions
  WHERE version.id = stale_versions.id;

  RETURN jsonb_build_object(
    'preset', to_jsonb(preset_row),
    'version', to_jsonb(version_row)
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_save_preset_v2(identity_payload jsonb, version_payload jsonb, payloads_payload jsonb, refs_payload jsonb, content_refs_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  legacy_payloads JSONB := '[]'::jsonb;
  content_payloads JSONB := '[]'::jsonb;
  result JSONB;
  saved_version_id UUID;
  payload_row JSONB;
  content_ref_row JSONB;
  content_hash TEXT;
  content_type TEXT;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to save presets';
  END IF;

  IF jsonb_typeof(payloads_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'payloads_payload must be an array';
  END IF;

  IF jsonb_typeof(refs_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'refs_payload must be an array';
  END IF;

  IF jsonb_typeof(content_refs_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'content_refs_payload must be an array';
  END IF;

  SELECT COALESCE(jsonb_agg(value), '[]'::jsonb)
    INTO legacy_payloads
    FROM jsonb_array_elements(payloads_payload)
   WHERE value->>'payload_kind' IS DISTINCT FROM 'content';

  SELECT COALESCE(jsonb_agg(value), '[]'::jsonb)
    INTO content_payloads
    FROM jsonb_array_elements(payloads_payload)
   WHERE value->>'payload_kind' = 'content';

  FOR payload_row IN SELECT value FROM jsonb_array_elements(content_payloads)
  LOOP
    content_hash := NULLIF(payload_row->>'hash', '');
    IF content_hash IS NULL OR content_hash !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Invalid preset content payload hash';
    END IF;

    IF jsonb_typeof(payload_row->'payload') IS DISTINCT FROM 'object'
       OR NULLIF(payload_row->'payload'->>'contentType', '') IS NULL
       OR COALESCE((payload_row->'payload'->>'schemaVersion')::INTEGER, 0) <> 1
       OR jsonb_typeof(payload_row->'payload'->'content') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Invalid preset content payload envelope for hash %', content_hash;
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(content_refs_payload) content_ref
       WHERE content_ref->>'content_hash' = content_hash
         AND content_ref->>'content_type' = payload_row->'payload'->>'contentType'
    ) THEN
      RAISE EXCEPTION 'Unreferenced preset content payload % is not allowed', content_hash;
    END IF;

    PERFORM public.kessho_assert_payload_hash_matches(content_hash, payload_row->'payload');

    INSERT INTO public.preset_payloads_v2(hash, payload_kind, payload)
    VALUES (content_hash, 'content', payload_row->'payload')
    ON CONFLICT (hash) DO UPDATE
      SET last_seen_at = now()
      WHERE public.preset_payloads_v2.last_seen_at < now() - INTERVAL '7 days';
    PERFORM kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(ARRAY[content_hash], content_payloads, FALSE);
  END LOOP;

  FOR content_ref_row IN SELECT value FROM jsonb_array_elements(content_refs_payload)
  LOOP
    content_hash := NULLIF(content_ref_row->>'content_hash', '');
    content_type := NULLIF(content_ref_row->>'content_type', '');

    IF NULLIF(content_ref_row->>'ref_slot', '') IS NULL THEN
      RAISE EXCEPTION 'Preset content ref_slot is required';
    END IF;

    IF content_ref_row->>'ref_slot' !~ '^[a-z][a-z0-9]*(\.[a-z0-9]+)*\.[a-z][a-z0-9]*(-[a-z0-9]+)*$'
       AND content_ref_row->>'ref_slot' !~ '^routing\.mute-group\.slot-[0-7]\.content$' THEN
      RAISE EXCEPTION 'Invalid preset content ref_slot: %', content_ref_row->>'ref_slot';
    END IF;

    IF content_hash IS NULL OR content_hash !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Invalid preset content ref hash';
    END IF;

    IF content_type NOT IN (
      'sequencerTrigger',
      'sequencerSubLane',
      'sequencerLaneControl',
      'granularVoice',
      'padVoice',
      'sampleVoice',
      'dynamicsEq',
      'granularSelection',
      'drumSubVoice',
      'drumKickVoice',
      'drumClickVoice',
      'drumBeepHiVoice',
      'drumBeepLoVoice',
      'drumNoiseVoice',
      'drumMembraneVoice',
      'waterEndpoint',
      'insectsVoice',
      'harmonyChordBank',
      'harmonySequenceBank',
      'harmonyContext',
      'sequencerArrangement',
      'mixRouting',
      'parameterBehaviorMap',
      'scatterConfig',
      'lead4opfmPatch',
      'saturator',
      'routingMuteScene'
    ) THEN
      RAISE EXCEPTION 'Invalid preset content type: %', content_type;
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(content_payloads) content_payload
       WHERE content_payload->>'hash' = content_hash
         AND content_payload->'payload'->>'contentType' = content_type
    ) THEN
      RAISE EXCEPTION 'Preset content ref % must include its canonical payload in the same request', content_ref_row->>'ref_slot';
    END IF;
  END LOOP;

  result := public.kessho_save_preset_v2(
    identity_payload,
    version_payload,
    legacy_payloads,
    refs_payload
  );
  saved_version_id := NULLIF(result->'version'->>'id', '')::UUID;

  IF saved_version_id IS NULL THEN
    RAISE EXCEPTION 'Atomic preset save returned no version id';
  END IF;

  FOR content_ref_row IN SELECT value FROM jsonb_array_elements(content_refs_payload)
  LOOP
    INSERT INTO public.preset_version_content_refs_v2(
      version_id,
      ref_slot,
      content_hash,
      content_type,
      created_at
    )
    VALUES (
      saved_version_id,
      content_ref_row->>'ref_slot',
      content_ref_row->>'content_hash',
      content_ref_row->>'content_type',
      COALESCE(NULLIF(content_ref_row->>'created_at', '')::TIMESTAMPTZ, now())
    );
  END LOOP;

  RETURN result || jsonb_build_object(
    'content_refs', COALESCE((
      SELECT jsonb_agg(to_jsonb(content_ref) ORDER BY content_ref.ref_slot)
        FROM public.preset_version_content_refs_v2 content_ref
       WHERE content_ref.version_id = saved_version_id
    ), '[]'::jsonb)
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.increment_plays(preset_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to increment preset plays';
  END IF;

  UPDATE public.presets
     SET plays = COALESCE(plays, 0) + 1
   WHERE id = preset_id;

  UPDATE public.presets_v2
     SET play_count = COALESCE(play_count, 0) + 1
   WHERE id = preset_id
     AND (owner_key = 'public' OR owner_user_id = auth.uid());
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_prune_internal_derived_v2()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  deleted_count INTEGER := 0;
BEGIN
  PERFORM set_config('app.kessho_allow_preset_recycle_update', 'on', TRUE);

  WITH RECURSIVE retained_visible_graph(preset_id, version_id) AS (
    SELECT preset.id, preset.latest_version_id
      FROM public.presets_v2 preset
     WHERE preset.latest_version_id IS NOT NULL
       AND NOT (
         preset.name LIKE '__derived__/%'
         OR 'internal-derived' = ANY(COALESCE(preset.tags, ARRAY[]::TEXT[]))
       )
    UNION
    SELECT child.id, child.latest_version_id
      FROM retained_visible_graph graph
      JOIN public.preset_version_refs_v2 ref ON ref.version_id = graph.version_id
      JOIN public.presets_v2 child ON child.id = ref.target_preset_id
     WHERE child.latest_version_id IS NOT NULL
  ),
  pruned AS (
    UPDATE public.presets_v2 preset
       SET deleted_at = COALESCE(preset.deleted_at, now()),
           deleted_by = NULL,
           archived = TRUE
     WHERE preset.deleted_at IS NULL
       AND (preset.owner_key = 'public' OR ((auth.uid() IS NULL OR preset.owner_user_id = auth.uid())
         AND preset.updated_at < now() - INTERVAL '1 hour'))
       AND (
         preset.name LIKE '__derived__/%'
         OR 'internal-derived' = ANY(COALESCE(preset.tags, ARRAY[]::TEXT[]))
       )
       AND NOT EXISTS (
         SELECT 1
           FROM retained_visible_graph graph
          WHERE graph.preset_id = preset.id
       )
     RETURNING 1
  )
  SELECT COUNT(*) INTO deleted_count FROM pruned;

  RETURN deleted_count;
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

  WITH ranked_versions AS (
    SELECT
      id,
      row_number() OVER (PARTITION BY preset_id ORDER BY version_no DESC, created_at DESC) AS version_rank
    FROM public.preset_versions_v2
    WHERE preset_id = preset_row.id
  ),
  stale_versions AS (
    SELECT id
    FROM ranked_versions
    WHERE version_rank > 5
  )
  DELETE FROM public.preset_versions_v2 version
  USING stale_versions
  WHERE version.id = stale_versions.id;

  RETURN jsonb_build_object(
    'preset', to_jsonb(preset_row),
    'version', to_jsonb(version_row)
  );
END;
$function$;
CREATE OR REPLACE FUNCTION kessho_studio_privacy.kessho_studio_save_private_graph_v1(identity_payload jsonb, version_payload jsonb, payloads_payload jsonb, refs_payload jsonb, content_refs_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  legacy_payloads JSONB := '[]'::jsonb;
  content_payloads JSONB := '[]'::jsonb;
  result JSONB;
  saved_version_id UUID;
  payload_row JSONB;
  content_ref_row JSONB;
  content_hash TEXT;
  content_type TEXT;
BEGIN
  IF caller_id IS NULL
     OR identity_payload->>'visibility' IS DISTINCT FROM 'private'
     OR identity_payload->>'owner_key' IS DISTINCT FROM ('user:' || caller_id::TEXT)
     OR identity_payload->>'owner_user_id' IS DISTINCT FROM caller_id::TEXT THEN
    RAISE EXCEPTION 'Studio private save requires the authenticated private owner identity';
  END IF;

  IF jsonb_typeof(payloads_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'payloads_payload must be an array';
  END IF;

  IF jsonb_typeof(refs_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'refs_payload must be an array';
  END IF;

  IF jsonb_typeof(content_refs_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'content_refs_payload must be an array';
  END IF;

  SELECT COALESCE(jsonb_agg(value), '[]'::jsonb)
    INTO legacy_payloads
    FROM jsonb_array_elements(payloads_payload)
   WHERE value->>'payload_kind' IS DISTINCT FROM 'content';

  SELECT COALESCE(jsonb_agg(value), '[]'::jsonb)
    INTO content_payloads
    FROM jsonb_array_elements(payloads_payload)
   WHERE value->>'payload_kind' = 'content';

  FOR payload_row IN SELECT value FROM jsonb_array_elements(content_payloads)
  LOOP
    content_hash := NULLIF(payload_row->>'hash', '');
    IF content_hash IS NULL OR content_hash !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Invalid preset content payload hash';
    END IF;

    IF jsonb_typeof(payload_row->'payload') IS DISTINCT FROM 'object'
       OR NULLIF(payload_row->'payload'->>'contentType', '') IS NULL
       OR COALESCE((payload_row->'payload'->>'schemaVersion')::INTEGER, 0) <> 1
       OR jsonb_typeof(payload_row->'payload'->'content') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Invalid preset content payload envelope for hash %', content_hash;
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(content_refs_payload) content_ref
       WHERE content_ref->>'content_hash' = content_hash
         AND content_ref->>'content_type' = payload_row->'payload'->>'contentType'
    ) THEN
      RAISE EXCEPTION 'Unreferenced preset content payload % is not allowed', content_hash;
    END IF;

    PERFORM public.kessho_assert_payload_hash_matches(content_hash, payload_row->'payload');

    PERFORM kessho_studio_privacy.kessho_studio_put_private_payload_v1(content_hash, 'content', payload_row->'payload');
    PERFORM kessho_studio_privacy.kessho_studio_assert_payload_attachable_v1(ARRAY[content_hash], content_payloads, TRUE);
  END LOOP;

  FOR content_ref_row IN SELECT value FROM jsonb_array_elements(content_refs_payload)
  LOOP
    content_hash := NULLIF(content_ref_row->>'content_hash', '');
    content_type := NULLIF(content_ref_row->>'content_type', '');

    IF NULLIF(content_ref_row->>'ref_slot', '') IS NULL THEN
      RAISE EXCEPTION 'Preset content ref_slot is required';
    END IF;

    IF content_ref_row->>'ref_slot' !~ '^[a-z][a-z0-9]*(\.[a-z0-9]+)*\.[a-z][a-z0-9]*(-[a-z0-9]+)*$'
       AND content_ref_row->>'ref_slot' !~ '^routing\.mute-group\.slot-[0-7]\.content$' THEN
      RAISE EXCEPTION 'Invalid preset content ref_slot: %', content_ref_row->>'ref_slot';
    END IF;

    IF content_hash IS NULL OR content_hash !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Invalid preset content ref hash';
    END IF;

    IF content_type NOT IN (
      'sequencerTrigger',
      'sequencerSubLane',
      'sequencerLaneControl',
      'granularVoice',
      'padVoice',
      'sampleVoice',
      'dynamicsEq',
      'granularSelection',
      'drumSubVoice',
      'drumKickVoice',
      'drumClickVoice',
      'drumBeepHiVoice',
      'drumBeepLoVoice',
      'drumNoiseVoice',
      'drumMembraneVoice',
      'waterEndpoint',
      'insectsVoice',
      'harmonyChordBank',
      'harmonySequenceBank',
      'harmonyContext',
      'sequencerArrangement',
      'mixRouting',
      'parameterBehaviorMap',
      'scatterConfig',
      'lead4opfmPatch',
      'saturator',
      'routingMuteScene'
    ) THEN
      RAISE EXCEPTION 'Invalid preset content type: %', content_type;
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(content_payloads) content_payload
       WHERE content_payload->>'hash' = content_hash
         AND content_payload->'payload'->>'contentType' = content_type
    ) THEN
      RAISE EXCEPTION 'Preset content ref % must include its canonical payload in the same request', content_ref_row->>'ref_slot';
    END IF;
  END LOOP;

  result := kessho_studio_privacy.kessho_studio_save_private_graph_v1(
    identity_payload,
    version_payload,
    legacy_payloads,
    refs_payload
  );
  saved_version_id := NULLIF(result->'version'->>'id', '')::UUID;

  IF saved_version_id IS NULL THEN
    RAISE EXCEPTION 'Atomic preset save returned no version id';
  END IF;

  FOR content_ref_row IN SELECT value FROM jsonb_array_elements(content_refs_payload)
  LOOP
    INSERT INTO public.preset_version_content_refs_v2(
      version_id,
      ref_slot,
      content_hash,
      content_type,
      created_at
    )
    VALUES (
      saved_version_id,
      content_ref_row->>'ref_slot',
      content_ref_row->>'content_hash',
      content_ref_row->>'content_type',
      COALESCE(NULLIF(content_ref_row->>'created_at', '')::TIMESTAMPTZ, now())
    );
  END LOOP;

  RETURN result || jsonb_build_object(
    'content_refs', COALESCE((
      SELECT jsonb_agg(to_jsonb(content_ref) ORDER BY content_ref.ref_slot)
        FROM public.preset_version_content_refs_v2 content_ref
       WHERE content_ref.version_id = saved_version_id
    ), '[]'::jsonb)
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_studio_save_private_graph_v1(JSONB, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION kessho_studio_privacy.kessho_studio_save_private_graph_v1(JSONB, JSONB, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.kessho_studio_private_presets_ready_v1()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = ''
AS $ready$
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
      ('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb)','90193fb5bd3547cf873af2a1cfc2f7a8',TRUE,'search_path=public'),
      ('public.kessho_save_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)','068db61a880a04897cdfb8dddecec225',TRUE,'search_path=public'),
      ('public.increment_plays(uuid)','0c4ab1b35320bba86e00c96435f3fb73',TRUE,'search_path=public'),
      ('public.kessho_prune_internal_derived_v2()','5cba5a31009e06c2a77044460fe99c5d',TRUE,'search_path=public'),
      ('kessho_studio_privacy.kessho_studio_save_private_graph_v1(jsonb,jsonb,jsonb,jsonb)','325430247207983efa9752bb01f4abe4',TRUE,'search_path=""'),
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
      ('public.kessho_soft_delete_preset_v2(uuid)','142093abebf50abb3cdab86d57478d93',TRUE,'search_path=public'),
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
    AND NOT pg_catalog.has_table_privilege('authenticated','kessho_studio_privacy.kessho_studio_private_payloads_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    AND NOT pg_catalog.has_table_privilege('anon','kessho_studio_privacy.kessho_studio_private_payloads_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    AND NOT pg_catalog.has_function_privilege('anon','public.kessho_save_studio_private_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)','EXECUTE')
    AND pg_catalog.has_function_privilege('authenticated','public.kessho_save_studio_private_preset_v2(jsonb,jsonb,jsonb,jsonb,jsonb)','EXECUTE')
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='kessho_studio_privacy' AND p.proname <> 'kessho_studio_payload_visible_v1'
        AND (pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE'))
    ), FALSE);
$ready$;
REVOKE EXECUTE ON FUNCTION public.kessho_studio_private_presets_ready_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.kessho_studio_private_presets_ready_v1() TO anon, authenticated;

CREATE FUNCTION public.kessho_save_studio_private_preset_v2(
  identity_payload JSONB, version_payload JSONB, payloads_payload JSONB,
  refs_payload JSONB, content_refs_payload JSONB DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $private$
DECLARE caller_id UUID := auth.uid(); result JSONB;
BEGIN
  IF caller_id IS NULL OR identity_payload->>'visibility' IS DISTINCT FROM 'private'
     OR identity_payload->>'owner_key' IS DISTINCT FROM ('user:' || caller_id::TEXT)
     OR identity_payload->>'owner_user_id' IS DISTINCT FROM caller_id::TEXT THEN
    RAISE EXCEPTION 'Studio private save requires the authenticated private owner identity';
  END IF;
  IF NOT public.kessho_studio_private_presets_ready_v1() THEN
    RAISE EXCEPTION 'Studio private save is not available on this database';
  END IF;
  IF content_refs_payload IS NULL THEN
    result := kessho_studio_privacy.kessho_studio_save_private_graph_v1(identity_payload, version_payload, payloads_payload, refs_payload);
  ELSE
    result := kessho_studio_privacy.kessho_studio_save_private_graph_v1(identity_payload, version_payload, payloads_payload, refs_payload, content_refs_payload);
  END IF;
  IF result->'preset'->>'visibility' IS DISTINCT FROM 'private'
     OR result->'preset'->>'owner_key' IS DISTINCT FROM ('user:' || caller_id::TEXT)
     OR result->'preset'->>'owner_user_id' IS DISTINCT FROM caller_id::TEXT THEN
    RAISE EXCEPTION 'Studio private save visibility/owner mismatch; transaction rolled back';
  END IF;
  RETURN result;
END;
$private$;
REVOKE EXECUTE ON FUNCTION public.kessho_save_studio_private_preset_v2(JSONB, JSONB, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kessho_save_studio_private_preset_v2(JSONB, JSONB, JSONB, JSONB, JSONB) TO authenticated;
DO $verify$
BEGIN
  IF NOT public.kessho_studio_private_presets_ready_v1() THEN
    RAISE EXCEPTION 'Studio private save capability verification failed; migration rolled back';
  END IF;
END;
$verify$;
COMMIT;
