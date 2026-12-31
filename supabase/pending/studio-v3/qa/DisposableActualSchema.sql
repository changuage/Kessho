CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE TABLE auth.users(id UUID PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
INSERT INTO auth.users VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
CREATE TABLE public.presets(id uuid PRIMARY KEY, plays integer);
CREATE TYPE public.preset_level_v2 AS ENUM ('engine', 'kit', 'source', 'state', 'journey');
CREATE TYPE public.preset_library_v2 AS ENUM ('stock', 'user', 'cloud');
CREATE TYPE public.preset_storage_mode_v2 AS ENUM ('snapshot', 'patch', 'checkpoint');
CREATE TYPE public.preset_visibility_v2 AS ENUM ('private', 'public', 'featured');
CREATE TABLE public.preset_payloads_v2(
hash text NOT NULL,
payload_kind text NOT NULL,
payload jsonb NOT NULL,
payload_bytes integer DEFAULT 0 NOT NULL,
created_at timestamp with time zone DEFAULT now() NOT NULL,
last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.preset_version_content_refs_v2(
version_id uuid NOT NULL,
ref_slot text NOT NULL,
content_hash text NOT NULL,
content_type text NOT NULL,
created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.preset_version_refs_v2(
version_id uuid NOT NULL,
ref_slot text NOT NULL,
target_preset_id uuid NOT NULL,
target_version_no integer,
follow_latest boolean DEFAULT true NOT NULL,
override_hash text,
created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.preset_versions_v2(
id uuid DEFAULT gen_random_uuid() NOT NULL,
preset_id uuid NOT NULL,
version_no integer NOT NULL,
created_by uuid,
parent_version_id uuid,
storage_mode public.preset_storage_mode_v2 DEFAULT 'patch'::preset_storage_mode_v2 NOT NULL,
note text DEFAULT ''::text NOT NULL,
override_hash text,
metadata_hash text,
patch_from_prev_hash text,
resolved_hash text,
is_checkpoint boolean DEFAULT false NOT NULL,
created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.presets_v2(
id uuid DEFAULT gen_random_uuid() NOT NULL,
owner_key text DEFAULT 'public'::text NOT NULL,
owner_user_id uuid,
type public.preset_level_v2 NOT NULL,
scope text,
name text NOT NULL,
name_key text GENERATED ALWAYS AS (lower(btrim(name))) STORED,
author text DEFAULT 'user'::text NOT NULL,
library public.preset_library_v2 DEFAULT 'cloud'::preset_library_v2 NOT NULL,
creator text DEFAULT 'Anonymous'::text,
description text,
tags text[] DEFAULT '{}'::text[] NOT NULL,
visibility public.preset_visibility_v2 DEFAULT 'public'::preset_visibility_v2 NOT NULL,
family_name text,
variant_name text,
variant_rank integer,
forked_from uuid,
latest_version_no integer DEFAULT 0 NOT NULL,
latest_version_id uuid,
latest_resolved_hash text,
latest_metadata_hash text,
play_count bigint DEFAULT 0 NOT NULL,
rating smallint,
archived boolean DEFAULT false NOT NULL,
created_at timestamp with time zone DEFAULT now() NOT NULL,
updated_at timestamp with time zone DEFAULT now() NOT NULL,
deleted_at timestamp with time zone,
deleted_by uuid
);
ALTER TABLE public.preset_payloads_v2 ADD CONSTRAINT preset_payloads_v2_payload_kind_check CHECK ((payload_kind = ANY (ARRAY['override'::text, 'metadata'::text, 'resolved'::text, 'patch'::text, 'refs_override'::text, 'content'::text])));
ALTER TABLE public.preset_payloads_v2 ADD CONSTRAINT preset_payloads_v2_pkey PRIMARY KEY (hash);
ALTER TABLE public.preset_version_content_refs_v2 ADD CONSTRAINT preset_version_content_refs_v2_hash_check CHECK ((content_hash ~ '^[0-9a-f]{64}$'::text));
ALTER TABLE public.preset_version_content_refs_v2 ADD CONSTRAINT preset_version_content_refs_v2_pkey PRIMARY KEY (version_id, ref_slot);
ALTER TABLE public.preset_version_content_refs_v2 ADD CONSTRAINT preset_version_content_refs_v2_slot_check CHECK (((ref_slot ~ '^[a-z][a-z0-9]*(\.[a-z0-9]+)*\.[a-z][a-z0-9]*(-[a-z0-9]+)*$'::text) OR (ref_slot ~ '^routing\.mute-group\.slot-[0-7]\.content$'::text)));
ALTER TABLE public.preset_version_content_refs_v2 ADD CONSTRAINT preset_version_content_refs_v2_slot_type_check CHECK ((((ref_slot ~ '^sequencer\.(synth|drum)\.[1-9][0-9]*\.trigger$'::text) AND (content_type = 'sequencerTrigger'::text)) OR ((ref_slot ~ '^sequencer\.(synth|drum)\.[1-9][0-9]*\.(pitch|expression|morph|distance|nudge|slice|reverse)$'::text) AND (content_type = 'sequencerSubLane'::text)) OR ((ref_slot ~ '^sequencer\.(synth|drum)\.[1-9][0-9]*\.control$'::text) AND (content_type = 'sequencerLaneControl'::text)) OR ((ref_slot ~ '^granular\.voice\.[1-4]\.content$'::text) AND (content_type = 'granularVoice'::text)) OR ((ref_slot ~ '^sample\.voice\.[1-2]\.content$'::text) AND (content_type = 'sampleVoice'::text)) OR ((ref_slot ~ '^pad\.voice\.[1-2]\.content$'::text) AND (content_type = 'padVoice'::text)) OR ((ref_slot ~ '^derived\.pad\.[1-2]\.endpoint-[ab]$'::text) AND (content_type = 'padVoice'::text)) OR ((ref_slot ~ '^derived\.lead\.1\.endpoint-[ab]$'::text) AND (content_type = 'lead4opfmPatch'::text)) OR ((ref_slot ~ '^derived\.lead\.2\.endpoint-[cd]$'::text) AND (content_type = 'lead4opfmPatch'::text)) OR ((ref_slot ~ '^derived\.drum\.sub\.endpoint-[ab]$'::text) AND (content_type = 'drumSubVoice'::text)) OR ((ref_slot ~ '^derived\.drum\.kick\.endpoint-[ab]$'::text) AND (content_type = 'drumKickVoice'::text)) OR ((ref_slot ~ '^derived\.drum\.click\.endpoint-[ab]$'::text) AND (content_type = 'drumClickVoice'::text)) OR ((ref_slot ~ '^derived\.drum\.beephi\.endpoint-[ab]$'::text) AND (content_type = 'drumBeepHiVoice'::text)) OR ((ref_slot ~ '^derived\.drum\.beeplo\.endpoint-[ab]$'::text) AND (content_type = 'drumBeepLoVoice'::text)) OR ((ref_slot ~ '^derived\.drum\.noise\.endpoint-[ab]$'::text) AND (content_type = 'drumNoiseVoice'::text)) OR ((ref_slot ~ '^derived\.drum\.membrane\.endpoint-[ab]$'::text) AND (content_type = 'drumMembraneVoice'::text)) OR ((ref_slot = 'derived.granular.selection'::text) AND (content_type = 'granularSelection'::text)) OR ((ref_slot ~ '^derived\.water\.endpoint-[ab]$'::text) AND (content_type = 'waterEndpoint'::text)) OR ((ref_slot ~ '^dynamics\.eq\.[1-2]\.content$'::text) AND (content_type = 'dynamicsEq'::text)) OR ((ref_slot = 'equalizer.content'::text) AND (content_type = 'dynamicsEq'::text)) OR ((ref_slot ~ '^(dynamics|master)\.saturator\.content$'::text) AND (content_type = 'saturator'::text)) OR ((ref_slot = 'saturator.content'::text) AND (content_type = 'saturator'::text)) OR ((ref_slot ~ '^insects\.voice\.[1-2]\.content$'::text) AND (content_type = 'insectsVoice'::text)) OR ((ref_slot ~ '^harmony\.program\.chord-bank-(active|[ab])$'::text) AND (content_type = 'harmonyChordBank'::text)) OR ((ref_slot ~ '^harmony\.program\.sequence-bank-(active|[ab])$'::text) AND (content_type = 'harmonySequenceBank'::text)) OR ((ref_slot = 'harmony.program.context'::text) AND (content_type = 'harmonyContext'::text)) OR ((ref_slot = 'sequencer.arrangement.content'::text) AND (content_type = 'sequencerArrangement'::text)) OR ((ref_slot = 'mix.routing.content'::text) AND (content_type = 'mixRouting'::text)) OR ((ref_slot ~ '^behavior\.scope\.[a-z0-9]+(-[a-z0-9]+)*\.content$'::text) AND (content_type = 'parameterBehaviorMap'::text)) OR ((ref_slot = 'scatter.config'::text) AND (content_type = 'scatterConfig'::text)) OR ((ref_slot ~ '^routing\.mute-group\.slot-[0-7]\.content$'::text) AND (content_type = 'routingMuteScene'::text))));
ALTER TABLE public.preset_version_content_refs_v2 ADD CONSTRAINT preset_version_content_refs_v2_type_check CHECK ((content_type = ANY (ARRAY['sequencerTrigger'::text, 'sequencerSubLane'::text, 'sequencerLaneControl'::text, 'granularVoice'::text, 'granularSelection'::text, 'padVoice'::text, 'lead4opfmPatch'::text, 'sampleVoice'::text, 'dynamicsEq'::text, 'saturator'::text, 'drumSubVoice'::text, 'drumKickVoice'::text, 'drumClickVoice'::text, 'drumBeepHiVoice'::text, 'drumBeepLoVoice'::text, 'drumNoiseVoice'::text, 'drumMembraneVoice'::text, 'waterEndpoint'::text, 'insectsVoice'::text, 'harmonyChordBank'::text, 'harmonySequenceBank'::text, 'harmonyContext'::text, 'sequencerArrangement'::text, 'mixRouting'::text, 'parameterBehaviorMap'::text, 'scatterConfig'::text, 'routingMuteScene'::text])));
ALTER TABLE public.preset_version_refs_v2 ADD CONSTRAINT preset_version_refs_v2_latest_only_chk CHECK (((follow_latest = true) AND (target_version_no IS NULL)));
ALTER TABLE public.preset_version_refs_v2 ADD CONSTRAINT preset_version_refs_v2_pkey PRIMARY KEY (version_id, ref_slot);
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_check CHECK (((storage_mode <> 'patch'::preset_storage_mode_v2) OR (patch_from_prev_hash IS NOT NULL) OR (version_no = 1)));
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_pkey PRIMARY KEY (id);
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_preset_id_version_no_key UNIQUE (preset_id, version_no);
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_author_check CHECK ((author = ANY (ARRAY['factory'::text, 'user'::text, 'cloud'::text])));
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_pkey PRIMARY KEY (id);
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_rating_check CHECK (((rating IS NULL) OR ((rating >= 0) AND (rating <= 5))));
ALTER TABLE public.preset_version_content_refs_v2 ADD CONSTRAINT preset_version_content_refs_v2_content_hash_fkey FOREIGN KEY (content_hash) REFERENCES preset_payloads_v2(hash) ON DELETE RESTRICT;
ALTER TABLE public.preset_version_content_refs_v2 ADD CONSTRAINT preset_version_content_refs_v2_version_id_fkey FOREIGN KEY (version_id) REFERENCES preset_versions_v2(id) ON DELETE CASCADE;
ALTER TABLE public.preset_version_refs_v2 ADD CONSTRAINT preset_version_refs_v2_override_hash_fkey FOREIGN KEY (override_hash) REFERENCES preset_payloads_v2(hash) ON DELETE RESTRICT;
ALTER TABLE public.preset_version_refs_v2 ADD CONSTRAINT preset_version_refs_v2_target_preset_id_fkey FOREIGN KEY (target_preset_id) REFERENCES presets_v2(id) ON DELETE RESTRICT;
ALTER TABLE public.preset_version_refs_v2 ADD CONSTRAINT preset_version_refs_v2_version_id_fkey FOREIGN KEY (version_id) REFERENCES preset_versions_v2(id) ON DELETE CASCADE;
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_metadata_hash_fkey FOREIGN KEY (metadata_hash) REFERENCES preset_payloads_v2(hash) ON DELETE RESTRICT;
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_override_hash_fkey FOREIGN KEY (override_hash) REFERENCES preset_payloads_v2(hash) ON DELETE RESTRICT;
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_parent_version_id_fkey FOREIGN KEY (parent_version_id) REFERENCES preset_versions_v2(id) ON DELETE SET NULL;
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_patch_from_prev_hash_fkey FOREIGN KEY (patch_from_prev_hash) REFERENCES preset_payloads_v2(hash) ON DELETE RESTRICT;
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_preset_id_fkey FOREIGN KEY (preset_id) REFERENCES presets_v2(id) ON DELETE CASCADE;
ALTER TABLE public.preset_versions_v2 ADD CONSTRAINT preset_versions_v2_resolved_hash_fkey FOREIGN KEY (resolved_hash) REFERENCES preset_payloads_v2(hash) ON DELETE RESTRICT;
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_deleted_by_fkey FOREIGN KEY (deleted_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_forked_from_fkey FOREIGN KEY (forked_from) REFERENCES presets_v2(id) ON DELETE SET NULL;
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_latest_metadata_hash_fkey FOREIGN KEY (latest_metadata_hash) REFERENCES preset_payloads_v2(hash) ON DELETE SET NULL;
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_latest_resolved_hash_fkey FOREIGN KEY (latest_resolved_hash) REFERENCES preset_payloads_v2(hash) ON DELETE SET NULL;
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_latest_version_fk FOREIGN KEY (latest_version_id) REFERENCES preset_versions_v2(id) ON DELETE SET NULL;
ALTER TABLE public.presets_v2 ADD CONSTRAINT presets_v2_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX idx_preset_payloads_v2_kind ON public.preset_payloads_v2 USING btree (payload_kind);
CREATE INDEX idx_preset_version_content_refs_v2_hash ON public.preset_version_content_refs_v2 USING btree (content_hash);
CREATE INDEX idx_preset_version_refs_v2_target ON public.preset_version_refs_v2 USING btree (target_preset_id, target_version_no);
CREATE INDEX idx_preset_version_refs_v2_target_latest ON public.preset_version_refs_v2 USING btree (target_preset_id);
CREATE INDEX idx_preset_versions_v2_parent ON public.preset_versions_v2 USING btree (parent_version_id);
CREATE INDEX idx_preset_versions_v2_preset_created ON public.preset_versions_v2 USING btree (preset_id, created_at DESC);
CREATE INDEX idx_presets_v2_deleted_at ON public.presets_v2 USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);
CREATE INDEX idx_presets_v2_family ON public.presets_v2 USING btree (owner_key, family_name) WHERE (family_name IS NOT NULL);
CREATE INDEX idx_presets_v2_name_search ON public.presets_v2 USING gin (to_tsvector('english'::regconfig, name));
CREATE UNIQUE INDEX idx_presets_v2_owner_type_scope_name_active ON public.presets_v2 USING btree (owner_key, type, COALESCE(scope, ''::text), name_key) WHERE (deleted_at IS NULL);
CREATE INDEX idx_presets_v2_owner_type_scope_name_deleted ON public.presets_v2 USING btree (owner_key, type, COALESCE(scope, ''::text), name_key) WHERE (deleted_at IS NOT NULL);
CREATE INDEX idx_presets_v2_tags_gin ON public.presets_v2 USING gin (tags);
CREATE INDEX idx_presets_v2_type_scope ON public.presets_v2 USING btree (type, scope);
CREATE INDEX idx_presets_v2_type_scope_hash ON public.presets_v2 USING btree (type, scope, latest_resolved_hash) WHERE (latest_resolved_hash IS NOT NULL);
CREATE INDEX idx_presets_v2_updated_at ON public.presets_v2 USING btree (updated_at DESC);
CREATE INDEX idx_presets_v2_visibility ON public.presets_v2 USING btree (visibility) WHERE (visibility = ANY (ARRAY['public'::preset_visibility_v2, 'featured'::preset_visibility_v2]));
CREATE OR REPLACE FUNCTION public.kessho_canonical_jsonb_text(input_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO 'public'
AS $function$
DECLARE
  value_type TEXT := jsonb_typeof(input_value);
  normalized_number NUMERIC;
  number_text TEXT;
  result_text TEXT;
BEGIN
  IF value_type = 'null' THEN
    RETURN 'null';
  END IF;

  IF value_type IN ('string', 'boolean') THEN
    RETURN input_value::TEXT;
  END IF;

  IF value_type = 'number' THEN
    normalized_number := floor(((input_value #>> '{}')::NUMERIC * 1000000) + 0.5) / 1000000;
    IF normalized_number = 0 THEN
      RETURN '0';
    END IF;
    number_text := normalized_number::TEXT;
    IF position('.' IN number_text) > 0 THEN
      number_text := regexp_replace(number_text, '0+$', '');
      number_text := regexp_replace(number_text, '\.$', '');
    END IF;
    RETURN number_text;
  END IF;

  IF value_type = 'array' THEN
    SELECT '[' || COALESCE(string_agg(public.kessho_canonical_jsonb_text(element_value), ',' ORDER BY element_index), '') || ']'
      INTO result_text
      FROM jsonb_array_elements(input_value) WITH ORDINALITY AS element(element_value, element_index);
    RETURN result_text;
  END IF;

  IF value_type = 'object' THEN
    SELECT '{' || COALESCE(string_agg(to_jsonb(entry_key)::TEXT || ':' || public.kessho_canonical_jsonb_text(entry_value), ',' ORDER BY entry_key COLLATE "C"), '') || '}'
      INTO result_text
      FROM jsonb_each(input_value) AS entry(entry_key, entry_value);
    RETURN result_text;
  END IF;

  RAISE EXCEPTION 'Unsupported preset payload JSONB type: %', value_type;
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
   WHERE id = preset_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_assert_payload_hash_kind_consistency()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.preset_payloads_v2 existing
     WHERE existing.hash = NEW.hash
       AND existing.payload_kind::TEXT <> NEW.payload_kind::TEXT
  ) THEN
    RAISE EXCEPTION 'payload hash % already exists with a different payload_kind', NEW.hash;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_assert_payload_hash_matches(supplied_hash text, body jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  normalized_body JSONB := COALESCE(body, '{}'::jsonb);
  computed_hash TEXT;
BEGIN
  IF supplied_hash IS NULL OR supplied_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid preset payload hash';
  END IF;

  computed_hash := encode(extensions.digest(public.kessho_canonical_jsonb_text(normalized_body), 'sha256'), 'hex');
  IF computed_hash <> supplied_hash THEN
    RAISE EXCEPTION 'Preset payload hash mismatch: expected %, computed %', supplied_hash, computed_hash;
  END IF;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_assert_preset_payload_hashes_exist(target_hashes text[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  invalid_hash TEXT;
  missing_hashes TEXT[];
BEGIN
  SELECT candidate_hash
    INTO invalid_hash
    FROM unnest(COALESCE(target_hashes, ARRAY[]::TEXT[])) AS candidate(candidate_hash)
   WHERE candidate_hash IS NOT NULL
     AND candidate_hash <> ''
     AND candidate_hash !~ '^[0-9a-f]{64}$'
   LIMIT 1;

  IF invalid_hash IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid preset payload hash';
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT candidate_hash
      FROM unnest(COALESCE(target_hashes, ARRAY[]::TEXT[])) AS candidate(candidate_hash)
     WHERE candidate_hash IS NOT NULL
       AND candidate_hash <> ''
       AND NOT EXISTS (
         SELECT 1
           FROM public.preset_payloads_v2 payload
          WHERE payload.hash = candidate_hash
       )
     ORDER BY candidate_hash
  )
    INTO missing_hashes;

  IF array_length(missing_hashes, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Preset payload hash references missing payload rows: %', array_to_string(missing_hashes, ',');
  END IF;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_find_journey_state_referrers_v2(target_preset_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  requested_state_preset_id UUID := $1;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to inspect journey references';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.presets_v2 target
     WHERE target.id = requested_state_preset_id
       AND target.type::TEXT = 'state'
       AND target.deleted_at IS NULL
       AND (
         target.visibility IN ('public', 'featured')
         OR target.owner_key = 'public'
         OR target.owner_user_id = caller_id
       )
  ) THEN
    RETURN '[]'::JSONB;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', parent.id,
        'name', parent.name,
        'currentVersion', parent.latest_version_no,
        'updatedAtRevision', parent.updated_at::TEXT
      )
      ORDER BY parent.name_key, parent.id
    )
      FROM public.preset_version_refs_v2 ref
      JOIN public.preset_versions_v2 parent_version
        ON parent_version.id = ref.version_id
      JOIN public.presets_v2 parent
        ON parent.id = parent_version.preset_id
       AND parent.latest_version_id = parent_version.id
     WHERE ref.target_preset_id = requested_state_preset_id
       AND parent.type::TEXT = 'journey'
       AND parent.deleted_at IS NULL
       AND (
         parent.visibility IN ('public', 'featured')
         OR parent.owner_key = 'public'
         OR parent.owner_user_id = caller_id
       )
  ), '[]'::JSONB);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_latest_ref_targets_v2(target_version_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to read preset ref targets';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.preset_versions_v2 v
      JOIN public.presets_v2 p ON p.id = v.preset_id
     WHERE v.id = target_version_id
       AND p.deleted_at IS NULL
       AND (
         p.visibility IN ('public', 'featured')
         OR p.owner_key = 'public'
         OR p.owner_user_id = caller_id
       )
  ) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object('ref_slot', r.ref_slot, 'target', to_jsonb(target))
      ORDER BY r.ref_slot
    )
      FROM public.preset_version_refs_v2 r
      JOIN public.presets_v2 target ON target.id = r.target_preset_id
     WHERE r.version_id = target_version_id
       AND target.deleted_at IS NULL
       AND (
         target.visibility IN ('public', 'featured')
         OR target.owner_key = 'public'
         OR target.owner_user_id = caller_id
       )
  ), '[]'::jsonb);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_prune_internal_after_preset_delete_v2()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.kessho_prune_internal_derived_v2();
  RETURN NULL;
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
CREATE OR REPLACE FUNCTION public.kessho_put_payload_v2(kind text, body jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
declare
  normalized jsonb := coalesce(body, '{}'::jsonb);
  payload_hash text := encode(digest(normalized::text, 'sha256'), 'hex');
begin
  insert into public.preset_payloads_v2(hash, payload_kind, payload)
  values (payload_hash, kind, normalized)
  on conflict (hash) do update
    set last_seen_at = now();

  return payload_hash;
end;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_put_payload_v2(kind text, supplied_hash text, body jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  normalized JSONB := COALESCE(body, '{}'::jsonb);
BEGIN
  IF supplied_hash IS NULL OR supplied_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid preset payload hash';
  END IF;

  IF kind NOT IN ('override', 'metadata', 'resolved', 'patch', 'refs_override') THEN
    RAISE EXCEPTION 'Invalid preset payload kind: %', kind;
  END IF;

  PERFORM public.kessho_assert_payload_hash_matches(supplied_hash, normalized);

  INSERT INTO public.preset_payloads_v2(hash, payload_kind, payload)
  VALUES (supplied_hash, kind, normalized)
  ON CONFLICT (hash) DO UPDATE
    SET last_seen_at = now()
    WHERE public.preset_payloads_v2.last_seen_at < now() - INTERVAL '7 days';

  RETURN supplied_hash;
END;
$function$;
CREATE OR REPLACE FUNCTION public.rollup_latest_version_v2()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE public.presets_v2
     SET latest_version_no = NEW.version_no,
         latest_version_id = NEW.id,
         latest_resolved_hash = NEW.resolved_hash,
         latest_metadata_hash = NEW.metadata_hash,
         updated_at = now()
   WHERE id = NEW.preset_id
     AND latest_version_no <= NEW.version_no;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.set_preset_payload_bytes_v2()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.payload_bytes = pg_column_size(new.payload);
  new.last_seen_at = now();
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_rebase_orphaned_patch_version_v2()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.parent_version_id IS NOT NULL
     AND NEW.parent_version_id IS NULL
     AND NEW.storage_mode = 'patch' THEN
    NEW.storage_mode = 'checkpoint';
    NEW.patch_from_prev_hash = NULL;
    NEW.is_checkpoint = TRUE;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_guard_preset_hard_delete_v2()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.deleted_at IS NULL THEN
    RAISE EXCEPTION 'presets_v2 rows must be moved to the recycle bin before hard delete';
  END IF;

  RETURN OLD;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_guard_preset_recycle_update_v2()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.deleted_at IS DISTINCT FROM NEW.deleted_at
     AND COALESCE(current_setting('app.kessho_allow_preset_recycle_update', TRUE), '') <> 'on' THEN
    RAISE EXCEPTION 'presets_v2 deleted_at can only be changed by recycle-bin functions';
  END IF;

  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.touch_preset_updated_at_v2()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;
CREATE TRIGGER preset_payloads_v2_hash_kind_consistency BEFORE INSERT OR UPDATE OF hash, payload_kind ON public.preset_payloads_v2 FOR EACH ROW EXECUTE FUNCTION kessho_assert_payload_hash_kind_consistency();
CREATE TRIGGER preset_payloads_v2_set_bytes BEFORE INSERT OR UPDATE ON public.preset_payloads_v2 FOR EACH ROW EXECUTE FUNCTION set_preset_payload_bytes_v2();
CREATE TRIGGER preset_versions_v2_rebase_orphaned_patch BEFORE UPDATE OF parent_version_id ON public.preset_versions_v2 FOR EACH ROW EXECUTE FUNCTION kessho_rebase_orphaned_patch_version_v2();
CREATE TRIGGER preset_versions_v2_rollup_latest AFTER INSERT ON public.preset_versions_v2 FOR EACH ROW EXECUTE FUNCTION rollup_latest_version_v2();
CREATE TRIGGER presets_v2_guard_hard_delete BEFORE DELETE ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION kessho_guard_preset_hard_delete_v2();
CREATE TRIGGER presets_v2_guard_recycle_update BEFORE UPDATE OF deleted_at ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION kessho_guard_preset_recycle_update_v2();
CREATE TRIGGER presets_v2_prune_internal_after_delete AFTER DELETE ON public.presets_v2 FOR EACH STATEMENT EXECUTE FUNCTION kessho_prune_internal_after_preset_delete_v2();
CREATE TRIGGER presets_v2_touch_updated_at BEFORE UPDATE ON public.presets_v2 FOR EACH ROW EXECUTE FUNCTION touch_preset_updated_at_v2();
ALTER TABLE public.preset_payloads_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preset_version_content_refs_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preset_version_refs_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preset_versions_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presets_v2 ENABLE ROW LEVEL SECURITY;
CREATE POLICY preset_payloads_v2_read_authenticated ON public.preset_payloads_v2 AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));
CREATE POLICY preset_version_content_refs_v2_read ON public.preset_version_content_refs_v2 AS PERMISSIVE FOR SELECT TO anon, authenticated USING ((EXISTS ( SELECT 1
   FROM (preset_versions_v2 version
     JOIN presets_v2 preset ON ((preset.id = version.preset_id)))
  WHERE ((version.id = preset_version_content_refs_v2.version_id) AND (preset.deleted_at IS NULL) AND ((preset.visibility = ANY (ARRAY['public'::preset_visibility_v2, 'featured'::preset_visibility_v2])) OR (preset.owner_key = 'public'::text) OR (preset.owner_user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY preset_version_refs_v2_read ON public.preset_version_refs_v2 AS PERMISSIVE FOR SELECT TO anon, authenticated USING ((EXISTS ( SELECT 1
   FROM (preset_versions_v2 v
     JOIN presets_v2 p ON ((p.id = v.preset_id)))
  WHERE ((v.id = preset_version_refs_v2.version_id) AND (p.deleted_at IS NULL) AND ((p.visibility = ANY (ARRAY['public'::preset_visibility_v2, 'featured'::preset_visibility_v2])) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND (p.owner_key = 'public'::text)) OR (p.owner_user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY preset_versions_v2_read ON public.preset_versions_v2 AS PERMISSIVE FOR SELECT TO anon, authenticated USING ((EXISTS ( SELECT 1
   FROM presets_v2 p
  WHERE ((p.id = preset_versions_v2.preset_id) AND (p.deleted_at IS NULL) AND ((p.visibility = ANY (ARRAY['public'::preset_visibility_v2, 'featured'::preset_visibility_v2])) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND (p.owner_key = 'public'::text)) OR (p.owner_user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY presets_v2_read_shared_or_own ON public.presets_v2 AS PERMISSIVE FOR SELECT TO anon, authenticated USING ((((deleted_at IS NULL) AND ((visibility = ANY (ARRAY['public'::preset_visibility_v2, 'featured'::preset_visibility_v2])) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND (owner_key = 'public'::text)) OR (owner_user_id = ( SELECT auth.uid() AS uid)))) OR ((deleted_at IS NOT NULL) AND (( SELECT auth.uid() AS uid) IS NOT NULL) AND ((owner_key = 'public'::text) OR (owner_user_id = ( SELECT auth.uid() AS uid))))));
CREATE VIEW public.preset_summaries_v2 AS  SELECT id,
    owner_user_id,
    type,
    scope,
    name,
    author,
    library,
    creator,
    description,
    tags,
    COALESCE(visibility, 'public'::preset_visibility_v2) AS visibility,
    family_name,
    variant_name,
    variant_rank,
    latest_version_no,
    latest_metadata_hash,
    play_count,
    rating,
    deleted_at,
    created_at,
    updated_at
   FROM presets_v2 p
  WHERE ((deleted_at IS NULL) AND (name !~~ '__derived__/%'::text) AND (NOT ('internal-derived'::text = ANY (COALESCE(tags, ARRAY[]::text[])))) AND ((visibility = ANY (ARRAY['public'::preset_visibility_v2, 'featured'::preset_visibility_v2])) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND (owner_key = 'public'::text)) OR (owner_user_id = ( SELECT auth.uid() AS uid))));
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
CREATE OR REPLACE FUNCTION public.kessho_exists_preset_logical_key_v2(target_type text, target_name text, target_scope text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to check preset existence';
  END IF;

  IF NULLIF(target_type, '') IS NULL OR NULLIF(target_name, '') IS NULL THEN
    RAISE EXCEPTION 'Preset type and name are required';
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.presets_v2 p
     WHERE p.deleted_at IS NULL
       AND p.type::TEXT = target_type
       AND p.name_key = lower(btrim(target_name))
       AND (
         (target_scope IS NULL AND p.scope IS NULL)
         OR (target_scope IS NOT NULL AND p.scope = target_scope)
       )
       AND (
         p.visibility IN ('public', 'featured')
         OR p.owner_key = 'public'
         OR p.owner_user_id = caller_id
       )
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_find_preset_references_v2(target_type text, target_name text)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to inspect preset references';
  END IF;

  RETURN COALESCE((
    SELECT array_agg(DISTINCT parent.name ORDER BY parent.name)
      FROM public.presets_v2 target
      JOIN public.preset_version_refs_v2 ref ON ref.target_preset_id = target.id
      JOIN public.preset_versions_v2 parent_version ON parent_version.id = ref.version_id
      JOIN public.presets_v2 parent ON parent.id = parent_version.preset_id
     WHERE target.type::TEXT = target_type
       AND target.name_key = lower(btrim(target_name))
       AND target.deleted_at IS NULL
       AND parent.deleted_at IS NULL
       AND (
         target.visibility IN ('public', 'featured')
         OR target.owner_key = 'public'
         OR target.owner_user_id = caller_id
       )
       AND (
         parent.visibility IN ('public', 'featured')
         OR parent.owner_key = 'public'
         OR parent.owner_user_id = caller_id
       )
  ), ARRAY[]::TEXT[]);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_missing_preset_payloads_v2(target_hashes text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  safe_hashes TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to read preset payloads';
  END IF;

  IF target_hashes IS NULL OR array_length(target_hashes, 1) IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT hash
      FROM unnest(target_hashes) AS hash
     WHERE hash ~ '^[0-9a-f]{64}$'
     LIMIT 100
  ) INTO safe_hashes;

  IF array_length(safe_hashes, 1) IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    WITH visible_presets AS (
      SELECT preset.id, preset.latest_resolved_hash, preset.latest_metadata_hash
        FROM public.presets_v2 preset
       WHERE preset.deleted_at IS NULL
         AND (
           preset.visibility IN ('public', 'featured')
           OR preset.owner_key = 'public'
           OR preset.owner_user_id = caller_id
         )
    ),
    visible_versions AS (
      SELECT version.*
        FROM public.preset_versions_v2 version
        JOIN visible_presets preset ON preset.id = version.preset_id
    ),
    allowed_hashes AS (
      SELECT latest_resolved_hash AS hash FROM visible_presets
      UNION
      SELECT latest_metadata_hash FROM visible_presets
      UNION
      SELECT override_hash FROM visible_versions
      UNION
      SELECT metadata_hash FROM visible_versions
      UNION
      SELECT patch_from_prev_hash FROM visible_versions
      UNION
      SELECT resolved_hash FROM visible_versions
      UNION
      SELECT ref.override_hash
        FROM public.preset_version_refs_v2 ref
        JOIN visible_versions version ON version.id = ref.version_id
      UNION
      SELECT content_ref.content_hash
        FROM public.preset_version_content_refs_v2 content_ref
        JOIN visible_versions version ON version.id = content_ref.version_id
    )
    SELECT jsonb_agg(
      jsonb_build_object(
        'hash', payload.hash,
        'payload_kind', payload.payload_kind,
        'payload', payload.payload
      )
      ORDER BY payload.hash
    )
      FROM public.preset_payloads_v2 payload
     WHERE payload.hash = ANY(safe_hashes)
       AND payload.hash IN (SELECT hash FROM allowed_hashes WHERE hash IS NOT NULL)
  ), '[]'::jsonb);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_preset_card_v2(target_preset_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  preset_row public.presets_v2%ROWTYPE;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to load preset cards';
  END IF;

  SELECT *
    INTO preset_row
    FROM public.presets_v2 p
   WHERE p.id = target_preset_id
     AND p.deleted_at IS NULL
     AND (
       p.visibility IN ('public', 'featured')
       OR p.owner_key = 'public'
       OR p.owner_user_id = caller_id
     );

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', preset_row.id,
    'type', preset_row.type,
    'scope', preset_row.scope,
    'name', preset_row.name,
    'author', preset_row.author,
    'library', preset_row.library,
    'creator', preset_row.creator,
    'description', preset_row.description,
    'visibility', preset_row.visibility,
    'latest_version_no', preset_row.latest_version_no,
    'latest_resolved_hash', preset_row.latest_resolved_hash,
    'latest_metadata_hash', preset_row.latest_metadata_hash,
    'play_count', preset_row.play_count,
    'created_at', preset_row.created_at,
    'updated_at', preset_row.updated_at
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_preset_detail_v2(target_preset_id uuid DEFAULT NULL::uuid, target_type text DEFAULT NULL::text, target_name text DEFAULT NULL::text, target_scopes text[] DEFAULT NULL::text[], target_version_no integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  selected_preset_id UUID;
  preset_json JSONB;
  version_ids UUID[] := ARRAY[]::UUID[];
  target_ids UUID[] := ARRAY[]::UUID[];
  payload_hashes TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to load preset details';
  END IF;

  IF target_preset_id IS NULL AND (target_type IS NULL OR NULLIF(target_name, '') IS NULL) THEN
    RAISE EXCEPTION 'target_preset_id or target_type/target_name is required';
  END IF;

  WITH candidate AS (
    SELECT preset.*
      FROM public.presets_v2 preset
     WHERE preset.deleted_at IS NULL
       AND (
         (target_preset_id IS NOT NULL AND preset.id = target_preset_id)
         OR (
           target_preset_id IS NULL
           AND preset.type::TEXT = target_type
           AND preset.name_key = lower(btrim(target_name))
           AND (
             (target_scopes IS NULL AND preset.scope IS NULL)
             OR (target_scopes IS NOT NULL AND preset.scope = ANY(target_scopes))
           )
         )
       )
       AND (
         preset.visibility IN ('public', 'featured')
         OR preset.owner_key = 'public'
         OR preset.owner_user_id = caller_id
       )
     ORDER BY
       CASE WHEN preset.owner_user_id = caller_id THEN 0 ELSE 1 END,
       CASE WHEN preset.visibility = 'featured' THEN 0 ELSE 1 END,
       preset.updated_at DESC,
       preset.latest_version_no DESC,
       preset.created_at DESC
     LIMIT 1
  )
  SELECT
    candidate.id,
    jsonb_build_object(
      'id', candidate.id,
      'owner_key', candidate.owner_key,
      'owner_user_id', candidate.owner_user_id,
      'type', candidate.type,
      'scope', candidate.scope,
      'name', candidate.name,
      'author', candidate.author,
      'library', candidate.library,
      'creator', candidate.creator,
      'description', candidate.description,
      'tags', candidate.tags,
      'visibility', candidate.visibility,
      'family_name', candidate.family_name,
      'variant_name', candidate.variant_name,
      'variant_rank', candidate.variant_rank,
      'forked_from', candidate.forked_from,
      'latest_version_no', candidate.latest_version_no,
      'latest_version_id', candidate.latest_version_id,
      'latest_resolved_hash', candidate.latest_resolved_hash,
      'latest_metadata_hash', candidate.latest_metadata_hash,
      'play_count', candidate.play_count,
      'rating', candidate.rating,
      'archived', candidate.archived,
      'deleted_at', candidate.deleted_at,
      'deleted_by', candidate.deleted_by,
      'created_at', candidate.created_at,
      'updated_at', candidate.updated_at
    )
    INTO selected_preset_id, preset_json
    FROM candidate;

  IF selected_preset_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(array_agg(version.id ORDER BY version.version_no ASC), ARRAY[]::UUID[])
    INTO version_ids
    FROM public.preset_versions_v2 version
   WHERE version.preset_id = selected_preset_id
     AND (target_version_no IS NULL OR version.version_no <= target_version_no);

  SELECT COALESCE(array_agg(DISTINCT ref.target_preset_id), ARRAY[]::UUID[])
    INTO target_ids
    FROM public.preset_version_refs_v2 ref
   WHERE ref.version_id = ANY(version_ids);

  WITH hashes AS (
    SELECT version.override_hash AS hash
      FROM public.preset_versions_v2 version
     WHERE version.id = ANY(version_ids)
    UNION
    SELECT version.metadata_hash
      FROM public.preset_versions_v2 version
     WHERE version.id = ANY(version_ids)
    UNION
    SELECT version.patch_from_prev_hash
      FROM public.preset_versions_v2 version
     WHERE version.id = ANY(version_ids)
    UNION
    SELECT version.resolved_hash
      FROM public.preset_versions_v2 version
     WHERE version.id = ANY(version_ids)
    UNION
    SELECT ref.override_hash
      FROM public.preset_version_refs_v2 ref
     WHERE ref.version_id = ANY(version_ids)
    UNION
    SELECT content_ref.content_hash
      FROM public.preset_version_content_refs_v2 content_ref
     WHERE content_ref.version_id = ANY(version_ids)
    UNION
    SELECT target.latest_resolved_hash
      FROM public.presets_v2 target
     WHERE target.id = ANY(target_ids)
       AND target.deleted_at IS NULL
       AND (
         target.visibility IN ('public', 'featured')
         OR target.owner_key = 'public'
         OR target.owner_user_id = caller_id
       )
  )
  SELECT COALESCE(array_agg(DISTINCT hash) FILTER (WHERE hash IS NOT NULL), ARRAY[]::TEXT[])
    INTO payload_hashes
    FROM hashes;

  RETURN jsonb_build_object(
    'preset', preset_json,
    'versions', COALESCE((
      SELECT jsonb_agg(to_jsonb(version) ORDER BY version.version_no ASC)
        FROM public.preset_versions_v2 version
       WHERE version.id = ANY(version_ids)
    ), '[]'::jsonb),
    'refs', COALESCE((
      SELECT jsonb_agg(to_jsonb(ref) ORDER BY ref.version_id, ref.ref_slot)
        FROM public.preset_version_refs_v2 ref
       WHERE ref.version_id = ANY(version_ids)
    ), '[]'::jsonb),
    'contentRefs', COALESCE((
      SELECT jsonb_agg(to_jsonb(content_ref) ORDER BY content_ref.version_id, content_ref.ref_slot)
        FROM public.preset_version_content_refs_v2 content_ref
       WHERE content_ref.version_id = ANY(version_ids)
    ), '[]'::jsonb),
    'targetPresets', COALESCE((
      SELECT jsonb_agg(to_jsonb(target) ORDER BY target.id)
        FROM public.presets_v2 target
       WHERE target.id = ANY(target_ids)
         AND target.deleted_at IS NULL
         AND (
           target.visibility IN ('public', 'featured')
           OR target.owner_key = 'public'
           OR target.owner_user_id = caller_id
         )
    ), '[]'::jsonb),
    'payloads', COALESCE((
      SELECT jsonb_agg(to_jsonb(payload) ORDER BY payload.hash)
        FROM public.preset_payloads_v2 payload
       WHERE payload.hash = ANY(payload_hashes)
    ), '[]'::jsonb)
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_preset_latest_manifest_v2(target_preset_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  preset_row public.presets_v2%ROWTYPE;
  version_row public.preset_versions_v2%ROWTYPE;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to load preset manifests';
  END IF;

  SELECT *
    INTO preset_row
    FROM public.presets_v2 preset
   WHERE preset.id = target_preset_id
     AND preset.deleted_at IS NULL
     AND (
       preset.visibility IN ('public', 'featured')
       OR preset.owner_key = 'public'
       OR preset.owner_user_id = caller_id
     );

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT *
    INTO version_row
    FROM public.preset_versions_v2 version
   WHERE version.id = preset_row.latest_version_id
      OR (preset_row.latest_version_id IS NULL AND version.preset_id = preset_row.id)
   ORDER BY version.version_no DESC, version.created_at DESC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'preset', to_jsonb(preset_row),
    'latest_version', to_jsonb(version_row),
    'refs', COALESCE((
      SELECT jsonb_agg(to_jsonb(ref) ORDER BY ref.ref_slot)
        FROM public.preset_version_refs_v2 ref
       WHERE ref.version_id = version_row.id
    ), '[]'::jsonb),
    'content_refs', COALESCE((
      SELECT jsonb_agg(to_jsonb(content_ref) ORDER BY content_ref.ref_slot)
        FROM public.preset_version_content_refs_v2 content_ref
       WHERE content_ref.version_id = version_row.id
    ), '[]'::jsonb),
    'target_presets', COALESCE((
      SELECT jsonb_agg(to_jsonb(target) ORDER BY target.name)
        FROM public.preset_version_refs_v2 ref
        JOIN public.presets_v2 target ON target.id = ref.target_preset_id
       WHERE ref.version_id = version_row.id
         AND target.deleted_at IS NULL
         AND (
           target.visibility IN ('public', 'featured')
           OR target.owner_key = 'public'
           OR target.owner_user_id = caller_id
         )
    ), '[]'::jsonb),
    'required_hashes', (
      SELECT COALESCE(jsonb_agg(DISTINCT hash), '[]'::jsonb)
        FROM (
          VALUES
            (version_row.override_hash),
            (version_row.metadata_hash),
            (version_row.patch_from_prev_hash),
            (version_row.resolved_hash),
            (preset_row.latest_resolved_hash),
            (preset_row.latest_metadata_hash)
          UNION
          SELECT ref.override_hash
            FROM public.preset_version_refs_v2 ref
           WHERE ref.version_id = version_row.id
          UNION
          SELECT content_ref.content_hash
            FROM public.preset_version_content_refs_v2 content_ref
           WHERE content_ref.version_id = version_row.id
          UNION
          SELECT target.latest_resolved_hash
            FROM public.preset_version_refs_v2 ref
            JOIN public.presets_v2 target ON target.id = ref.target_preset_id
           WHERE ref.version_id = version_row.id
          UNION
          SELECT target.latest_metadata_hash
            FROM public.preset_version_refs_v2 ref
            JOIN public.presets_v2 target ON target.id = ref.target_preset_id
           WHERE ref.version_id = version_row.id
        ) hashes(hash)
       WHERE hash IS NOT NULL
    )
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_preset_payloads_v2(target_hashes text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to read preset payloads';
  END IF;

  IF target_hashes IS NULL OR array_length(target_hashes, 1) IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    WITH visible_presets AS (
      SELECT p.id, p.latest_resolved_hash, p.latest_metadata_hash
        FROM public.presets_v2 p
       WHERE p.deleted_at IS NULL
         AND (
           p.visibility IN ('public', 'featured')
           OR p.owner_key = 'public'
           OR p.owner_user_id = caller_id
         )
    ),
    visible_versions AS (
      SELECT v.*
        FROM public.preset_versions_v2 v
        JOIN visible_presets p ON p.id = v.preset_id
    ),
    allowed_hashes AS (
      SELECT latest_resolved_hash AS hash FROM visible_presets
      UNION
      SELECT latest_metadata_hash FROM visible_presets
      UNION
      SELECT override_hash FROM visible_versions
      UNION
      SELECT metadata_hash FROM visible_versions
      UNION
      SELECT patch_from_prev_hash FROM visible_versions
      UNION
      SELECT resolved_hash FROM visible_versions
      UNION
      SELECT r.override_hash
        FROM public.preset_version_refs_v2 r
        JOIN visible_versions v ON v.id = r.version_id
    )
    SELECT jsonb_agg(to_jsonb(payload) ORDER BY payload.hash)
      FROM public.preset_payloads_v2 payload
     WHERE payload.hash = ANY(target_hashes)
       AND payload.hash IN (SELECT hash FROM allowed_hashes WHERE hash IS NOT NULL)
  ), '[]'::jsonb);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_preset_storage_stats_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  preset_count INTEGER := 0;
  version_count INTEGER := 0;
  ref_count INTEGER := 0;
  payload_count INTEGER := 0;
  payload_bytes BIGINT := 0;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to inspect preset storage';
  END IF;

  WITH visible_presets AS (
    SELECT p.id
      FROM public.presets_v2 p
     WHERE p.deleted_at IS NULL
       AND p.name NOT LIKE '__derived__/%'
       AND NOT ('internal-derived' = ANY(COALESCE(p.tags, ARRAY[]::TEXT[])))
       AND (
         p.visibility IN ('public', 'featured')
         OR p.owner_key = 'public'
         OR p.owner_user_id = caller_id
       )
  ),
  visible_hashes AS (
    SELECT v.override_hash AS hash
      FROM public.preset_versions_v2 v
      JOIN visible_presets p ON p.id = v.preset_id
    UNION
    SELECT v.metadata_hash
      FROM public.preset_versions_v2 v
      JOIN visible_presets p ON p.id = v.preset_id
    UNION
    SELECT v.patch_from_prev_hash
      FROM public.preset_versions_v2 v
      JOIN visible_presets p ON p.id = v.preset_id
    UNION
    SELECT v.resolved_hash
      FROM public.preset_versions_v2 v
      JOIN visible_presets p ON p.id = v.preset_id
    UNION
    SELECT r.override_hash
      FROM public.preset_versions_v2 v
      JOIN visible_presets p ON p.id = v.preset_id
      JOIN public.preset_version_refs_v2 r ON r.version_id = v.id
  )
  SELECT
    (SELECT count(*) FROM visible_presets),
    (SELECT count(*)
       FROM public.preset_versions_v2 v
       JOIN visible_presets p ON p.id = v.preset_id),
    (SELECT count(*)
       FROM public.preset_version_refs_v2 r
       JOIN public.preset_versions_v2 v ON v.id = r.version_id
       JOIN visible_presets p ON p.id = v.preset_id),
    COALESCE((
      SELECT count(*)
        FROM public.preset_payloads_v2 payload
       WHERE payload.hash IN (SELECT hash FROM visible_hashes WHERE hash IS NOT NULL)
    ), 0),
    COALESCE((
      SELECT sum(payload.payload_bytes)
        FROM public.preset_payloads_v2 payload
       WHERE payload.hash IN (SELECT hash FROM visible_hashes WHERE hash IS NOT NULL)
    ), 0)
    INTO preset_count, version_count, ref_count, payload_count, payload_bytes;

  RETURN jsonb_build_object(
    'bytes', payload_bytes,
    'count', preset_count,
    'version_count', version_count,
    'ref_count', ref_count,
    'payload_count', payload_count
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_preset_version_ref_keys_v2(target_version_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to read preset refs';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.preset_versions_v2 version
      JOIN public.presets_v2 preset ON preset.id = version.preset_id
     WHERE version.id = target_version_id
       AND preset.deleted_at IS NULL
       AND (
         preset.visibility IN ('public', 'featured')
         OR preset.owner_key = 'public'
         OR preset.owner_user_id = caller_id
       )
  ) THEN
    RETURN ARRAY[]::TEXT[];
  END IF;

  RETURN COALESCE((
    SELECT array_agg(signature ORDER BY signature)
      FROM (
        SELECT concat_ws(
          ':',
          ref.ref_slot,
          ref.target_preset_id::TEXT,
          COALESCE(ref.target_version_no::TEXT, 'latest'),
          COALESCE(ref.override_hash, '')
        ) AS signature
          FROM public.preset_version_refs_v2 ref
         WHERE ref.version_id = target_version_id
        UNION ALL
        SELECT concat_ws(
          ':',
          'content',
          content_ref.ref_slot,
          content_ref.content_type,
          content_ref.content_hash
        )
          FROM public.preset_version_content_refs_v2 content_ref
         WHERE content_ref.version_id = target_version_id
      ) signatures
  ), ARRAY[]::TEXT[]);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_get_preset_versions_v2(target_preset_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to read preset versions';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.presets_v2 p
     WHERE p.id = target_preset_id
       AND p.deleted_at IS NULL
       AND (
         p.visibility IN ('public', 'featured')
         OR p.owner_key = 'public'
         OR p.owner_user_id = caller_id
       )
  ) THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(v) ORDER BY v.version_no ASC)
      FROM public.preset_versions_v2 v
     WHERE v.preset_id = target_preset_id
  ), '[]'::jsonb);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_lookup_preset_id_v2(target_type text, target_name text, target_scope text DEFAULT NULL::text, target_resolved_hash text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  found_id UUID;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to look up preset ids';
  END IF;

  IF NULLIF(target_type, '') IS NULL
     AND NULLIF(target_name, '') IS NULL
     AND NULLIF(target_resolved_hash, '') IS NULL THEN
    RAISE EXCEPTION 'A constrained preset id lookup filter is required';
  END IF;

  SELECT p.id
    INTO found_id
    FROM public.presets_v2 p
   WHERE p.deleted_at IS NULL
     AND (
       p.visibility IN ('public', 'featured')
       OR p.owner_key = 'public'
       OR p.owner_user_id = caller_id
     )
     AND (NULLIF(target_type, '') IS NULL OR p.type::TEXT = target_type)
     AND (NULLIF(target_name, '') IS NULL OR p.name_key = lower(btrim(target_name)))
     AND (
       (target_scope IS NULL AND p.scope IS NULL)
       OR (target_scope IS NOT NULL AND p.scope = target_scope)
     )
     AND (
       NULLIF(target_resolved_hash, '') IS NULL
       OR p.latest_resolved_hash = target_resolved_hash
       OR EXISTS (
         SELECT 1
           FROM public.preset_versions_v2 v
          WHERE v.preset_id = p.id
            AND v.resolved_hash = target_resolved_hash
       )
     )
   ORDER BY
     CASE WHEN p.owner_user_id = caller_id THEN 0 WHEN p.owner_key = 'public' THEN 1 ELSE 2 END,
     p.latest_version_no DESC,
     p.updated_at DESC,
     p.id DESC
   LIMIT 1;

  RETURN found_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_lookup_preset_rows_v2(target_preset_id uuid DEFAULT NULL::uuid, target_type text DEFAULT NULL::text, target_name text DEFAULT NULL::text, target_scopes text[] DEFAULT NULL::text[], target_scope_is_null boolean DEFAULT false, target_resolved_hash text DEFAULT NULL::text, exclude_preset_id uuid DEFAULT NULL::uuid, include_deleted boolean DEFAULT false, deleted_only boolean DEFAULT false, include_internal_derived boolean DEFAULT true, internal_derived_only boolean DEFAULT false, max_rows integer DEFAULT 20, page_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  safe_limit INTEGER := LEAST(GREATEST(COALESCE(max_rows, 20), 1), 1000);
  safe_offset INTEGER := GREATEST(COALESCE(page_offset, 0), 0);
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to look up preset rows';
  END IF;

  IF target_preset_id IS NULL
     AND target_type IS NULL
     AND target_name IS NULL
     AND target_resolved_hash IS NULL
     AND include_internal_derived THEN
    RAISE EXCEPTION 'A constrained preset lookup filter is required';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.updated_at DESC, row_data.latest_version_no DESC, row_data.created_at DESC)
      FROM (
        SELECT p.*
          FROM public.presets_v2 p
         WHERE (target_preset_id IS NULL OR p.id = target_preset_id)
           AND (target_type IS NULL OR p.type::TEXT = target_type)
           AND (target_name IS NULL OR p.name_key = lower(btrim(target_name)))
           AND (
             (target_scopes IS NULL AND NOT target_scope_is_null)
             OR (target_scope_is_null AND p.scope IS NULL)
             OR (target_scopes IS NOT NULL AND p.scope = ANY(target_scopes))
           )
           AND (target_resolved_hash IS NULL OR p.latest_resolved_hash = target_resolved_hash)
           AND (exclude_preset_id IS NULL OR p.id <> exclude_preset_id)
           AND (
             (deleted_only AND p.deleted_at IS NOT NULL)
             OR (NOT deleted_only AND (include_deleted OR p.deleted_at IS NULL))
           )
           AND (
             include_internal_derived
             OR (
               p.name NOT LIKE '__derived__/%'
               AND NOT ('internal-derived' = ANY(COALESCE(p.tags, ARRAY[]::TEXT[])))
             )
           )
           AND (
             NOT internal_derived_only
             OR p.name LIKE '__derived__/%'
             OR 'internal-derived' = ANY(COALESCE(p.tags, ARRAY[]::TEXT[]))
           )
           AND (
             p.visibility IN ('public', 'featured')
             OR p.owner_key = 'public'
             OR p.owner_user_id = caller_id
           )
         ORDER BY
           CASE WHEN p.owner_user_id = caller_id THEN 0 ELSE 1 END,
           CASE WHEN p.visibility = 'featured' THEN 0 ELSE 1 END,
           p.updated_at DESC,
           p.latest_version_no DESC,
           p.created_at DESC
         LIMIT safe_limit
        OFFSET safe_offset
      ) row_data
  ), '[]'::jsonb);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_rename_preset_v2(target_preset_id uuid, rename_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  target_row public.presets_v2%ROWTYPE;
  new_name TEXT := NULLIF(rename_payload->>'name', '');
  target_tags TEXT[] := NULL;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to rename presets';
  END IF;

  IF new_name IS NULL THEN
    RAISE EXCEPTION 'Preset name is required';
  END IF;

  SELECT *
    INTO target_row
    FROM public.presets_v2
   WHERE id = target_preset_id
     AND deleted_at IS NULL
     AND (owner_key = 'public' OR owner_user_id = caller_id)
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.presets_v2 conflict
     WHERE conflict.id <> target_row.id
       AND conflict.deleted_at IS NULL
       AND conflict.owner_key = target_row.owner_key
       AND conflict.type = target_row.type
       AND COALESCE(conflict.scope, '') = COALESCE(target_row.scope, '')
       AND conflict.name_key = lower(btrim(new_name))
  ) THEN
    RAISE EXCEPTION 'A preset named "%" already exists', new_name;
  END IF;

  IF rename_payload ? 'tags' THEN
    target_tags := ARRAY(SELECT jsonb_array_elements_text(COALESCE(rename_payload->'tags', '[]'::jsonb)));
  END IF;

  UPDATE public.presets_v2
     SET name = new_name,
         creator = COALESCE(rename_payload->>'creator', creator),
         description = COALESCE(rename_payload->>'description', description),
         visibility = COALESCE(NULLIF(rename_payload->>'visibility', '')::public.preset_visibility_v2, visibility),
         family_name = COALESCE(rename_payload->>'family_name', family_name),
         variant_name = COALESCE(rename_payload->>'variant_name', variant_name),
         variant_rank = COALESCE(NULLIF(rename_payload->>'variant_rank', '')::INTEGER, variant_rank),
         rating = COALESCE(NULLIF(rename_payload->>'rating', '')::SMALLINT, rating),
         tags = COALESCE(target_tags, tags)
   WHERE id = target_row.id
   RETURNING * INTO target_row;

  RETURN to_jsonb(target_row);
END;
$function$;
CREATE OR REPLACE FUNCTION public.kessho_restore_preset_v2(target_preset_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  target_row public.presets_v2%ROWTYPE;
  blocking_dependency_names TEXT[];
  conflicting_names TEXT[];
  changed_count INTEGER := 0;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to restore presets';
  END IF;

  SELECT *
    INTO target_row
    FROM public.presets_v2 preset
   WHERE preset.id = target_preset_id
     AND preset.deleted_at IS NOT NULL
     AND (preset.owner_key = 'public' OR preset.owner_user_id = caller_id)
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  WITH RECURSIVE restore_graph(preset_id, version_id) AS (
    SELECT target_row.id, target_row.latest_version_id
    UNION
    SELECT child.id, child.latest_version_id
      FROM restore_graph graph
      JOIN public.preset_version_refs_v2 ref ON ref.version_id = graph.version_id
      JOIN public.presets_v2 child ON child.id = ref.target_preset_id
     WHERE child.latest_version_id IS NOT NULL
  )
  SELECT ARRAY_AGG(DISTINCT dependency.name ORDER BY dependency.name)
    INTO blocking_dependency_names
    FROM restore_graph graph
    JOIN public.presets_v2 dependency ON dependency.id = graph.preset_id
   WHERE dependency.id <> target_row.id
     AND dependency.deleted_at IS NOT NULL
     AND NOT (
       dependency.name LIKE '__derived__/%'
       OR 'internal-derived' = ANY(COALESCE(dependency.tags, ARRAY[]::TEXT[]))
     );

  IF COALESCE(ARRAY_LENGTH(blocking_dependency_names, 1), 0) > 0 THEN
    RAISE EXCEPTION 'Cannot restore preset "%": restore visible dependencies first (%)',
      target_row.name,
      ARRAY_TO_STRING(blocking_dependency_names, ', ');
  END IF;

  WITH RECURSIVE restore_graph(preset_id, version_id) AS (
    SELECT target_row.id, target_row.latest_version_id
    UNION
    SELECT child.id, child.latest_version_id
      FROM restore_graph graph
      JOIN public.preset_version_refs_v2 ref ON ref.version_id = graph.version_id
      JOIN public.presets_v2 child ON child.id = ref.target_preset_id
     WHERE child.latest_version_id IS NOT NULL
  ),
  rows_to_restore AS (
    SELECT candidate.*
      FROM restore_graph graph
      JOIN public.presets_v2 candidate ON candidate.id = graph.preset_id
     WHERE candidate.deleted_at IS NOT NULL
       AND (
         candidate.id = target_row.id
         OR candidate.name LIKE '__derived__/%'
         OR 'internal-derived' = ANY(COALESCE(candidate.tags, ARRAY[]::TEXT[]))
       )
  )
  SELECT ARRAY_AGG(DISTINCT candidate.name ORDER BY candidate.name)
    INTO conflicting_names
    FROM rows_to_restore candidate
   WHERE EXISTS (
     SELECT 1
       FROM public.presets_v2 active
      WHERE active.id <> candidate.id
        AND active.deleted_at IS NULL
        AND active.owner_key = candidate.owner_key
        AND active.type = candidate.type
        AND COALESCE(active.scope, '') = COALESCE(candidate.scope, '')
        AND active.name_key = candidate.name_key
   );

  IF COALESCE(ARRAY_LENGTH(conflicting_names, 1), 0) > 0 THEN
    RAISE EXCEPTION 'Cannot restore preset "%": active logical identities already exist (%)',
      target_row.name,
      ARRAY_TO_STRING(conflicting_names, ', ');
  END IF;

  PERFORM set_config('app.kessho_allow_preset_recycle_update', 'on', TRUE);

  WITH RECURSIVE restore_graph(preset_id, version_id) AS (
    SELECT target_row.id, target_row.latest_version_id
    UNION
    SELECT child.id, child.latest_version_id
      FROM restore_graph graph
      JOIN public.preset_version_refs_v2 ref ON ref.version_id = graph.version_id
      JOIN public.presets_v2 child ON child.id = ref.target_preset_id
     WHERE child.latest_version_id IS NOT NULL
  )
  UPDATE public.presets_v2 preset
     SET deleted_at = NULL,
         deleted_by = NULL,
         archived = FALSE
    FROM restore_graph graph
   WHERE preset.id = graph.preset_id
     AND preset.deleted_at IS NOT NULL
     AND (
       preset.id = target_row.id
       OR preset.name LIKE '__derived__/%'
       OR 'internal-derived' = ANY(COALESCE(preset.tags, ARRAY[]::TEXT[]))
     );

  GET DIAGNOSTICS changed_count = ROW_COUNT;
  RETURN changed_count > 0;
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
     and (owner_key = 'public' or owner_user_id = auth.uid());

  if not found then
    return false;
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
CREATE OR REPLACE FUNCTION public.kessho_update_preset_metadata_v2(target_preset_id uuid, metadata_payload jsonb, expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  caller_id UUID := auth.uid();
  target_row public.presets_v2%ROWTYPE;
  target_tags TEXT[];
  unsupported_key TEXT;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to update preset metadata';
  END IF;

  IF jsonb_typeof(metadata_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Preset metadata payload must be an object';
  END IF;

  SELECT key
    INTO unsupported_key
    FROM jsonb_object_keys(metadata_payload) AS key
   WHERE key NOT IN (
     'creator',
     'description',
     'visibility',
     'family_name',
     'variant_name',
     'variant_rank',
     'rating',
     'tags'
   )
   LIMIT 1;

  IF unsupported_key IS NOT NULL THEN
    RAISE EXCEPTION 'Unsupported preset metadata key: %', unsupported_key;
  END IF;

  IF metadata_payload ? 'tags'
     AND jsonb_typeof(metadata_payload->'tags') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Preset tags must be an array';
  END IF;

  IF metadata_payload ? 'tags' THEN
    target_tags := ARRAY(
      SELECT jsonb_array_elements_text(metadata_payload->'tags')
    );
  END IF;

  SELECT *
    INTO target_row
    FROM public.presets_v2 preset
   WHERE preset.id = target_preset_id
     AND preset.deleted_at IS NULL
     AND (
       preset.owner_key = 'public'
       OR preset.owner_user_id = caller_id
     )
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF expected_updated_at IS NOT NULL
     AND target_row.updated_at IS DISTINCT FROM expected_updated_at THEN
    RAISE EXCEPTION USING
      ERRCODE = '40001',
      MESSAGE = format(
        'Preset metadata changed concurrently (expected %s, found %s)',
        expected_updated_at,
        target_row.updated_at
      );
  END IF;

  UPDATE public.presets_v2 preset
     SET creator = CASE
           WHEN metadata_payload ? 'creator'
             THEN NULLIF(metadata_payload->>'creator', '')
           ELSE preset.creator
         END,
         description = CASE
           WHEN metadata_payload ? 'description'
             THEN NULLIF(metadata_payload->>'description', '')
           ELSE preset.description
         END,
         visibility = CASE
           WHEN metadata_payload ? 'visibility'
             AND jsonb_typeof(metadata_payload->'visibility') <> 'null'
             THEN (metadata_payload->>'visibility')::public.preset_visibility_v2
           ELSE preset.visibility
         END,
         family_name = CASE
           WHEN metadata_payload ? 'family_name'
             THEN NULLIF(metadata_payload->>'family_name', '')
           ELSE preset.family_name
         END,
         variant_name = CASE
           WHEN metadata_payload ? 'variant_name'
             THEN NULLIF(metadata_payload->>'variant_name', '')
           ELSE preset.variant_name
         END,
         variant_rank = CASE
           WHEN metadata_payload ? 'variant_rank'
             THEN NULLIF(metadata_payload->>'variant_rank', '')::INTEGER
           ELSE preset.variant_rank
         END,
         rating = CASE
           WHEN metadata_payload ? 'rating'
             THEN NULLIF(metadata_payload->>'rating', '')::SMALLINT
           ELSE preset.rating
         END,
         tags = CASE
           WHEN metadata_payload ? 'tags'
             THEN COALESCE(target_tags, ARRAY[]::TEXT[])
           ELSE preset.tags
         END,
         updated_at = now()
   WHERE preset.id = target_row.id
   RETURNING * INTO target_row;

  RETURN to_jsonb(target_row);
END;
$function$;
REVOKE ALL ON TABLE public.preset_payloads_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.preset_summaries_v2 FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.preset_summaries_v2 TO anon;
GRANT SELECT ON TABLE public.preset_summaries_v2 TO authenticated;
REVOKE ALL ON TABLE public.preset_version_content_refs_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.preset_version_refs_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.preset_versions_v2 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.presets_v2 FROM PUBLIC, anon, authenticated, service_role;
DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',f.sig);
    IF f.proname IN ('increment_plays','kessho_save_preset_v2','kessho_exists_preset_logical_key_v2','kessho_find_preset_references_v2','kessho_get_missing_preset_payloads_v2','kessho_get_preset_card_v2','kessho_get_preset_detail_v2','kessho_get_preset_latest_manifest_v2','kessho_get_preset_payloads_v2','kessho_get_preset_storage_stats_v2','kessho_get_preset_version_ref_keys_v2','kessho_get_preset_versions_v2','kessho_lookup_preset_id_v2','kessho_lookup_preset_rows_v2','kessho_rename_preset_v2','kessho_restore_preset_v2','kessho_soft_delete_preset_v2','kessho_update_preset_metadata_v2','kessho_find_journey_state_referrers_v2','kessho_get_latest_ref_targets_v2') THEN
       EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
    IF f.proname='kessho_prune_internal_derived_v2' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig); END IF;
  END LOOP;
END $$;
