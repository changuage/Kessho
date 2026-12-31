-- Private-only additive exact preset graph sidecar. Separate from V2, no backfill or live cutover.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $preflight$
BEGIN
 IF pg_catalog.to_regnamespace('kessho_studio_v3') IS NOT NULL OR public.kessho_studio_private_presets_ready_v1() IS DISTINCT FROM TRUE OR public.kessho_studio_preservation_ready_v1() IS DISTINCT FROM TRUE THEN
  RAISE EXCEPTION 'Verified R6 privacy and Phase1 preservation required; V3 not installed';
 END IF;
END;
$preflight$;
CREATE SCHEMA kessho_studio_v3;
REVOKE ALL ON SCHEMA kessho_studio_v3 FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE kessho_studio_v3.scope_registry(
 level smallint NOT NULL CHECK(level BETWEEN 1 AND 4), scope text NOT NULL CHECK(length(scope)>0), PRIMARY KEY(level,scope));
CREATE TABLE kessho_studio_v3.edge_registry(
 parent_level smallint NOT NULL,parent_scope text NOT NULL,slot text NOT NULL,
 child_level smallint NOT NULL,child_scope text NOT NULL,slot_order smallint NOT NULL CHECK(slot_order BETWEEN 1 AND 64),
 PRIMARY KEY(parent_level,parent_scope,slot,child_level,child_scope),
 UNIQUE(parent_level,parent_scope,slot),UNIQUE(parent_level,parent_scope,slot_order),
 CHECK(child_level<parent_level),
 FOREIGN KEY(parent_level,parent_scope) REFERENCES kessho_studio_v3.scope_registry(level,scope),
 FOREIGN KEY(child_level,child_scope) REFERENCES kessho_studio_v3.scope_registry(level,scope));
CREATE TABLE kessho_studio_v3.asset_registry(
 asset_id text NOT NULL,revision_hash text NOT NULL CHECK(revision_hash~'^[0-9a-f]{64}$'),
 manifest_sha text NOT NULL CHECK(manifest_sha~'^[0-9a-f]{64}$'), PRIMARY KEY(asset_id,revision_hash));
INSERT INTO kessho_studio_v3.scope_registry(level,scope) VALUES
(4,'global'),
(3,'synth'),
(3,'drums'),
(3,'granular'),
(3,'delay'),
(3,'reverb'),
(3,'degrade'),
(3,'dynamicsBus'),
(3,'masterFx'),
(3,'dynamicsSaturation'),
(2,'pad1Kit'),
(2,'pad2Kit'),
(2,'lead1Kit'),
(2,'lead2Kit'),
(2,'drumKit'),
(2,'granularKit'),
(2,'delayKit'),
(2,'reverbKit'),
(2,'earthKit'),
(2,'degradeDrift'),
(2,'degradeErosion'),
(1,'pad1'),
(1,'pad2'),
(1,'lead1'),
(1,'lead2'),
(1,'leadDelay'),
(1,'synthEuclidean'),
(1,'drumEuclidean'),
(1,'euclideanPattern'),
(1,'drumSub'),
(1,'drumKick'),
(1,'drumClick'),
(1,'drumBeepHi'),
(1,'drumBeepLo'),
(1,'drumNoise'),
(1,'drumMembrane'),
(1,'water'),
(1,'insects1'),
(1,'insects2'),
(1,'legacyGranular'),
(1,'granularVoice1'),
(1,'granularVoice2'),
(1,'granularVoice3'),
(1,'granularVoice4'),
(1,'granularLegacy'),
(1,'echoLine'),
(1,'clockedSpace'),
(1,'reverbEngine'),
(1,'spectralFreeze'),
(1,'masterSaturation'),
(1,'dynamicsSaturation'),
(1,'dynamicsSidechain'),
(1,'dynamicsEq1'),
(1,'dynamicsEq2'),
(1,'dynamicsEndChain'),
(1,'lead4opfm'),
(1,'equalizer'),
(1,'saturator');
INSERT INTO kessho_studio_v3.edge_registry(parent_level,parent_scope,slot,child_level,child_scope,slot_order) VALUES
(4,'global','synth',3,'synth',1),
(4,'global','drums',3,'drums',2),
(4,'global','granular',3,'granular',3),
(4,'global','delay',3,'delay',4),
(4,'global','reverb',3,'reverb',5),
(4,'global','degrade',3,'degrade',6),
(4,'global','dynamicsBus',3,'dynamicsBus',7),
(4,'global','masterFx',3,'masterFx',8),
(4,'global','earth',2,'earthKit',9),
(3,'synth','pad1Kit',2,'pad1Kit',1),
(3,'synth','pad2Kit',2,'pad2Kit',2),
(3,'synth','lead1Kit',2,'lead1Kit',3),
(3,'synth','lead2Kit',2,'lead2Kit',4),
(3,'drums','drumKit',2,'drumKit',1),
(3,'granular','granularKit',2,'granularKit',1),
(3,'delay','delayKit',2,'delayKit',1),
(3,'reverb','reverbKit',2,'reverbKit',1),
(3,'degrade','drift',2,'degradeDrift',1),
(3,'degrade','erosion',2,'degradeErosion',2),
(3,'dynamicsBus','eq1',1,'dynamicsEq1',1),
(3,'dynamicsBus','eq2',1,'dynamicsEq2',2),
(3,'dynamicsBus','sidechain',1,'dynamicsSidechain',3),
(3,'masterFx','saturation',1,'dynamicsSaturation',1),
(3,'masterFx','masterSaturation',1,'masterSaturation',2),
(3,'masterFx','endChain',1,'dynamicsEndChain',3),
(2,'pad1Kit','pad1',1,'pad1',1),
(2,'pad2Kit','pad2',1,'pad2',1),
(2,'lead1Kit','lead1',1,'lead1',1),
(2,'lead2Kit','lead2',1,'lead2',1),
(2,'drumKit','drumSub',1,'drumSub',1),
(2,'drumKit','drumKick',1,'drumKick',2),
(2,'drumKit','drumClick',1,'drumClick',3),
(2,'drumKit','drumBeepHi',1,'drumBeepHi',4),
(2,'drumKit','drumBeepLo',1,'drumBeepLo',5),
(2,'drumKit','drumNoise',1,'drumNoise',6),
(2,'drumKit','drumMembrane',1,'drumMembrane',7),
(2,'granularKit','granularVoice1',1,'granularVoice1',1),
(2,'granularKit','granularVoice2',1,'granularVoice2',2),
(2,'granularKit','granularVoice3',1,'granularVoice3',3),
(2,'granularKit','granularVoice4',1,'granularVoice4',4),
(2,'granularKit','granularLegacy',1,'granularLegacy',5),
(2,'granularKit','legacyGranular',1,'legacyGranular',6),
(2,'delayKit','leadDelay',1,'leadDelay',1),
(2,'delayKit','echoLine',1,'echoLine',2),
(2,'delayKit','clockedSpace',1,'clockedSpace',3),
(2,'reverbKit','reverbEngine',1,'reverbEngine',1),
(2,'reverbKit','spectralFreeze',1,'spectralFreeze',2),
(2,'earthKit','water',1,'water',1),
(2,'earthKit','insects1',1,'insects1',2),
(2,'earthKit','insects2',1,'insects2',3);
INSERT INTO kessho_studio_v3.asset_registry(asset_id,revision_hash,manifest_sha) VALUES
('sample-library:piano','8fb55e543045351863250dbd43a5b9a7e445df2e057883a286a81a83094f2aed','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:pneuma-eleni-teaser','aeb59700e1fc71afd1f89097850bc3183fa2446b032d61a74503c9761f49d971','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:soft-string-spurs','4ae8d79a5312e1f8f63f5efc616f06f91cc8b83d0cef28797f43e309b39f5a94','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:archive-found-strings-001','c4748f24c2870d203ac7f76ab9187c3388e862359e2a3967c0dcc3a96f085bc9','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:array-mbira','5fd5676cfa0e9634f120ebc0a5b74661ce33ebbfc76f1f4719914f69b5a4b5dd','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:the-spellsinger','1f3a5a5e2029602685b4dd860f2ccfc45b7d5ebc590d9fac6580cb7250f14902','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:wild-percussion','ffc6cb87a01fcceb46400d97d7762eae2ef40c6315c4df9dce30486f141dbd1d','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:ghetary-waves','33f402a4b96b1dabdd2549c4bece3539aafb8ddcdef2d6e84b4dc94a5c00314f','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:birds-alps','d0c0f7417f54a20e28c71bc813e9e708d10035e5ff4b02b0f5475d7c1913a6d6','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:birds-fujian','81271da1dade82d8d18f671a5b260d4bf3303b47d9578ebb08956de2c426d91d','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:frogs-fujian','fedffacec69b539e7331cc1e6c6c54722e2a4039f5ea8327f35ab750e47e3985','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:ocean','7a5638494bb5ac03db49e9509f8174e0f2912ed00f557079299eac723d86e4c1','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:water','e22039903ed84ae3ad5dd5a6bbdcaae87fe691d8b0ef80fa54e85bf236937740','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:birds','5d7c1a3d891fd7348aef46738876d1205183398732a75ac1ea3f8dea5daaf11f','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:birds2','bbcc838f26cb63ea6fd355cfd933d74f28268d8034396eb6e86b4dd662064198','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:frogs','46d8c1482b9bc1be347912df2a49f414443e30315ed5b183f1db06c22f5e7112','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:insects','48e1bd8ce16796e52bdd7f830c870a7234156c3a5410b7e22efe0930637865f6','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583');

CREATE FUNCTION kessho_studio_v3.definition_hash(encoded text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT pg_catalog.encode(extensions.digest(pg_catalog.convert_to('kessho-preset-exact-json-v1'||E'\n'||encoded,'UTF8'),'sha256'),'hex');
$fn$;
CREATE TABLE kessho_studio_v3.definitions(
 owner_id uuid NOT NULL,definition_hash text NOT NULL CHECK(definition_hash~'^[0-9a-f]{64}$'),
 level smallint NOT NULL,scope text NOT NULL,renderer text NOT NULL CHECK(renderer='kessho-app-state-v1'),
 encoded text NOT NULL CHECK(octet_length(encoded) BETWEEN 1 AND 4194304),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,definition_hash),UNIQUE(owner_id,definition_hash,level,scope),
 FOREIGN KEY(level,scope) REFERENCES kessho_studio_v3.scope_registry(level,scope),
 CHECK(definition_hash=kessho_studio_v3.definition_hash(encoded)));
CREATE TABLE kessho_studio_v3.definition_edges(
 owner_id uuid NOT NULL,parent_hash text NOT NULL,parent_level smallint NOT NULL,parent_scope text NOT NULL,
 ordinal integer NOT NULL CHECK(ordinal BETWEEN 1 AND 64),slot text NOT NULL,
 child_hash text NOT NULL,child_level smallint NOT NULL,child_scope text NOT NULL,
 PRIMARY KEY(owner_id,parent_hash,ordinal),UNIQUE(owner_id,parent_hash,slot),
 FOREIGN KEY(owner_id,parent_hash,parent_level,parent_scope) REFERENCES kessho_studio_v3.definitions(owner_id,definition_hash,level,scope),
 FOREIGN KEY(owner_id,child_hash,child_level,child_scope) REFERENCES kessho_studio_v3.definitions(owner_id,definition_hash,level,scope),
 FOREIGN KEY(parent_level,parent_scope,slot,child_level,child_scope) REFERENCES kessho_studio_v3.edge_registry(parent_level,parent_scope,slot,child_level,child_scope),
 CHECK(child_level<parent_level));
CREATE INDEX studio_v3_edges_child_idx ON kessho_studio_v3.definition_edges(owner_id,child_hash);
CREATE TABLE kessho_studio_v3.definition_assets(
 owner_id uuid NOT NULL,definition_hash text NOT NULL,ordinal integer NOT NULL CHECK(ordinal BETWEEN 1 AND 64),
 asset_id text NOT NULL,revision_hash text NOT NULL,
 PRIMARY KEY(owner_id,definition_hash,ordinal),UNIQUE(owner_id,definition_hash,asset_id,revision_hash),
 FOREIGN KEY(owner_id,definition_hash) REFERENCES kessho_studio_v3.definitions(owner_id,definition_hash),
 FOREIGN KEY(asset_id,revision_hash) REFERENCES kessho_studio_v3.asset_registry(asset_id,revision_hash));

-- owner UUID is an immutable authorization subject, not a cascading auth.users FK.
-- Deleting an auth user makes its records inaccessible; physical retention is a separate policy.
CREATE TABLE kessho_studio_v3.entries(
 owner_id uuid NOT NULL,entry_id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
 level smallint NOT NULL,scope text NOT NULL,name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 name_key text GENERATED ALWAYS AS (lower(btrim(name))) STORED,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(metadata)='object'),
 head_version_id uuid,head_revision integer NOT NULL DEFAULT 0 CHECK(head_revision>=0),
 edit_token uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),trashed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,entry_id),UNIQUE(owner_id,entry_id,level,scope),
 FOREIGN KEY(level,scope) REFERENCES kessho_studio_v3.scope_registry(level,scope),
 CHECK((head_version_id IS NULL)=(head_revision=0)));
CREATE UNIQUE INDEX studio_v3_entries_active_name_idx ON kessho_studio_v3.entries(owner_id,level,scope,name_key) WHERE trashed_at IS NULL;
CREATE INDEX studio_v3_entries_owner_list_idx ON kessho_studio_v3.entries(owner_id,entry_id);
CREATE TABLE kessho_studio_v3.versions(
 owner_id uuid NOT NULL,version_id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),entry_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),parent_version_id uuid,level smallint NOT NULL,scope text NOT NULL,
 root_hash text NOT NULL,note text NOT NULL DEFAULT '' CHECK(octet_length(note)<=16000),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,version_id),UNIQUE(owner_id,entry_id,version_id),UNIQUE(owner_id,entry_id,revision),
 UNIQUE(owner_id,entry_id,version_id,revision),UNIQUE(owner_id,entry_id,version_id,root_hash,level,scope),
 FOREIGN KEY(owner_id,entry_id,level,scope) REFERENCES kessho_studio_v3.entries(owner_id,entry_id,level,scope),
 FOREIGN KEY(owner_id,root_hash,level,scope) REFERENCES kessho_studio_v3.definitions(owner_id,definition_hash,level,scope),
 FOREIGN KEY(owner_id,entry_id,parent_version_id) REFERENCES kessho_studio_v3.versions(owner_id,entry_id,version_id),
 CHECK((revision=1)=(parent_version_id IS NULL)));
ALTER TABLE kessho_studio_v3.entries ADD CONSTRAINT studio_v3_entry_exact_head_fk
 FOREIGN KEY(owner_id,entry_id,head_version_id,head_revision) REFERENCES kessho_studio_v3.versions(owner_id,entry_id,version_id,revision);
CREATE TABLE kessho_studio_v3.version_bindings(
 owner_id uuid NOT NULL,version_id uuid NOT NULL,path text[] NOT NULL CHECK(cardinality(path) BETWEEN 1 AND 3),
 effective_hash text NOT NULL,level smallint NOT NULL,scope text NOT NULL,
 source_entry_id uuid NOT NULL,source_version_id uuid NOT NULL,source_hash text NOT NULL,
 mode text NOT NULL CHECK(mode IN ('exact','detached')),source_name text CHECK(source_name IS NULL OR length(source_name)<=200),
 PRIMARY KEY(owner_id,version_id,path),
 FOREIGN KEY(owner_id,version_id) REFERENCES kessho_studio_v3.versions(owner_id,version_id),
 FOREIGN KEY(owner_id,effective_hash,level,scope) REFERENCES kessho_studio_v3.definitions(owner_id,definition_hash,level,scope),
 FOREIGN KEY(owner_id,source_entry_id,source_version_id,source_hash,level,scope) REFERENCES kessho_studio_v3.versions(owner_id,entry_id,version_id,root_hash,level,scope),
 CHECK(mode='detached' OR effective_hash=source_hash));
CREATE INDEX studio_v3_binding_source_idx ON kessho_studio_v3.version_bindings(owner_id,source_entry_id,source_version_id);
CREATE TABLE kessho_studio_v3.operation_receipts(
 owner_id uuid NOT NULL,operation_id uuid NOT NULL,request_hash text NOT NULL CHECK(request_hash~'^[0-9a-f]{64}$'),
 action text NOT NULL,entry_id uuid NOT NULL,result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id),FOREIGN KEY(owner_id,entry_id) REFERENCES kessho_studio_v3.entries(owner_id,entry_id));

CREATE FUNCTION kessho_studio_v3.deny_delete() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN RAISE EXCEPTION 'V3 retention hold: physical deletion disabled'; END;
$fn$;
CREATE FUNCTION kessho_studio_v3.deny_mutation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF pg_catalog.to_jsonb(OLD) IS DISTINCT FROM pg_catalog.to_jsonb(NEW) THEN RAISE EXCEPTION 'V3 immutable record cannot be rewritten'; END IF;
 RETURN NEW;
END;
$fn$;
CREATE FUNCTION kessho_studio_v3.entry_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF (NEW.owner_id,NEW.entry_id,NEW.level,NEW.scope,NEW.created_at) IS DISTINCT FROM (OLD.owner_id,OLD.entry_id,OLD.level,OLD.scope,OLD.created_at) OR NEW.edit_token IS NOT DISTINCT FROM OLD.edit_token OR NEW.updated_at<OLD.updated_at THEN
  RAISE EXCEPTION 'V3 stable identity or edit-token invariant';
 END IF;
 IF (NEW.head_version_id,NEW.head_revision) IS DISTINCT FROM (OLD.head_version_id,OLD.head_revision) AND (
  NEW.head_revision<>OLD.head_revision+1 OR NOT EXISTS(SELECT 1 FROM kessho_studio_v3.versions v WHERE v.owner_id=NEW.owner_id AND v.entry_id=NEW.entry_id AND v.version_id=NEW.head_version_id AND v.revision=NEW.head_revision AND v.parent_version_id IS NOT DISTINCT FROM OLD.head_version_id)) THEN
  RAISE EXCEPTION 'V3 head must append exact ancestry';
 END IF;
 RETURN NEW;
END;
$fn$;
ALTER TABLE kessho_studio_v3.scope_registry ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.scope_registry FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.scope_registry ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.scope_registry FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.scope_registry ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.edge_registry ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.edge_registry FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.edge_registry ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.edge_registry FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.edge_registry ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.asset_registry ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.asset_registry FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.asset_registry ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.asset_registry FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.asset_registry ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.definitions ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.definitions FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.definitions ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.definitions FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.definitions ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.definition_edges ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.definition_edges FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.definition_edges ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.definition_edges FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.definition_edges ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.definition_assets ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.definition_assets FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.definition_assets ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.definition_assets FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.definition_assets ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.entries ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.entries FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.entries ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.entries FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.entry_guard();
ALTER TABLE kessho_studio_v3.entries ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.versions ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.versions FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.versions ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.versions FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.versions ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.version_bindings ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.version_bindings FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.version_bindings ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.version_bindings FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.version_bindings ENABLE ALWAYS TRIGGER v3_guard_update;
ALTER TABLE kessho_studio_v3.operation_receipts ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_v3.operation_receipts FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_v3.operation_receipts ENABLE ALWAYS TRIGGER v3_forbid_delete;
CREATE TRIGGER v3_guard_update BEFORE UPDATE ON kessho_studio_v3.operation_receipts FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_v3.operation_receipts ENABLE ALWAYS TRIGGER v3_guard_update;

-- Structural validation never reserializes the authoritative exact body for identity.
CREATE FUNCTION kessho_studio_v3.require_keys(x jsonb,required text[],allowed text[]) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF pg_catalog.jsonb_typeof(x) IS DISTINCT FROM 'object' OR NOT COALESCE(x ?& required,false) OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_object_keys(x) k WHERE NOT(k=ANY(allowed))) THEN
  RAISE EXCEPTION 'V3 invalid object envelope';
 END IF;
END;
$fn$;
CREATE FUNCTION kessho_studio_v3.unique_json_keys(x json,depth integer DEFAULT 0) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE c json;
BEGIN
 IF depth>64 THEN RAISE EXCEPTION 'V3 exact JSON too deeply nested'; END IF;
 IF pg_catalog.json_typeof(x)='object' THEN
  IF (SELECT count(*) FROM pg_catalog.json_each(x))<>(SELECT count(DISTINCT key COLLATE "C") FROM pg_catalog.json_each(x)) THEN RAISE EXCEPTION 'V3 duplicate exact JSON object key'; END IF;
  FOR c IN SELECT value FROM pg_catalog.json_each(x) LOOP PERFORM kessho_studio_v3.unique_json_keys(c,depth+1); END LOOP;
 ELSIF pg_catalog.json_typeof(x)='array' THEN
  FOR c IN SELECT value FROM pg_catalog.json_array_elements(x) LOOP PERFORM kessho_studio_v3.unique_json_keys(c,depth+1); END LOOP;
 END IF;
END;
$fn$;
CREATE FUNCTION kessho_studio_v3.validate_metadata(x jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE k text;
BEGIN
 PERFORM kessho_studio_v3.require_keys(x,ARRAY[]::text[],ARRAY['author','library','creator','description','visibility','familyId','familyName','variantId','variantName','variantRank','rating','tags','playCount','featured']);
 IF octet_length(x::text)>65536 THEN RAISE EXCEPTION 'V3 identity metadata too large'; END IF;
 IF x?'author' AND (x->>'author' IS NULL OR x->>'author' NOT IN ('factory','user','cloud')) THEN RAISE EXCEPTION 'V3 invalid author'; END IF;
 IF x?'library' AND (x->>'library' IS NULL OR x->>'library' NOT IN ('stock','user','cloud')) THEN RAISE EXCEPTION 'V3 invalid library'; END IF;
 IF x?'visibility' AND x->>'visibility' IS DISTINCT FROM 'private' THEN RAISE EXCEPTION 'V3 is private only'; END IF;
 IF x?'featured' AND x->'featured' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'V3 is private only'; END IF;
 FOREACH k IN ARRAY ARRAY['creator','description','familyId','familyName','variantId','variantName'] LOOP
  IF x?k AND pg_catalog.jsonb_typeof(x->k) NOT IN ('string','null') THEN RAISE EXCEPTION 'V3 invalid identity metadata'; END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['variantRank','rating','playCount'] LOOP
  IF x?k AND pg_catalog.jsonb_typeof(x->k)<>'null' AND (pg_catalog.jsonb_typeof(x->k)<>'number' OR COALESCE(x->>k,'')!~'^[0-9]+$' OR (x->>k)::numeric>2147483647 OR (k='rating' AND (x->>k)::numeric>5)) THEN RAISE EXCEPTION 'V3 invalid numeric identity metadata'; END IF;
 END LOOP;
 IF x?'tags' AND (pg_catalog.jsonb_typeof(x->'tags') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(x->'tags')>100 OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(x->'tags') e WHERE pg_catalog.jsonb_typeof(e)<>'string' OR length(e#>>'{}')>200)) THEN RAISE EXCEPTION 'V3 invalid tags'; END IF;
END;
$fn$;
CREATE FUNCTION kessho_studio_v3.validate_definition(encoded text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE d jsonb;e jsonb;a jsonb;lvl smallint;last_slot_order integer:=0;next_slot_order integer;
BEGIN
 IF encoded IS NULL OR octet_length(encoded) NOT BETWEEN 1 AND 4194304 THEN RAISE EXCEPTION 'V3 exact definition size invalid'; END IF;
 PERFORM kessho_studio_v3.unique_json_keys(encoded::json);
 d:=encoded::jsonb;
 PERFORM kessho_studio_v3.require_keys(d,ARRAY['format','level','scope','renderer','body','dependencies','assets'],ARRAY['format','level','scope','renderer','body','dependencies','assets']);
 IF d->>'format' IS DISTINCT FROM 'kessho-definition-v1' OR d->>'renderer' IS DISTINCT FROM 'kessho-app-state-v1' OR pg_catalog.jsonb_typeof(d->'level') IS DISTINCT FROM 'number' OR COALESCE(d->>'level','')!~'^[1-4]$' OR pg_catalog.jsonb_typeof(d->'scope') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'V3 unsupported definition format/scope/renderer'; END IF;
 lvl:=(d->>'level')::smallint;
 IF NOT EXISTS(SELECT 1 FROM kessho_studio_v3.scope_registry s WHERE s.level=lvl AND s.scope=d->>'scope') THEN RAISE EXCEPTION 'V3 unsupported definition scope'; END IF;
 PERFORM kessho_studio_v3.require_keys(d->'body',ARRAY['values','metadata'],ARRAY['values','metadata','auditionValues']);
 IF pg_catalog.jsonb_typeof(d->'body'->'values') IS DISTINCT FROM 'object' OR pg_catalog.jsonb_typeof(d->'body'->'metadata') IS DISTINCT FROM 'object' OR (d->'body'?'auditionValues' AND pg_catalog.jsonb_typeof(d->'body'->'auditionValues') IS DISTINCT FROM 'object') THEN RAISE EXCEPTION 'V3 invalid authored body'; END IF;
 IF pg_catalog.jsonb_typeof(d->'dependencies') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(d->'dependencies')>64 OR pg_catalog.jsonb_typeof(d->'assets') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(d->'assets')>64 THEN RAISE EXCEPTION 'V3 dependency/asset array invalid'; END IF;
 FOR e IN SELECT value FROM pg_catalog.jsonb_array_elements(d->'dependencies') LOOP
  PERFORM kessho_studio_v3.require_keys(e,ARRAY['slot','hash'],ARRAY['slot','hash']);
  IF pg_catalog.jsonb_typeof(e->'slot') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(e->'hash') IS DISTINCT FROM 'string' OR COALESCE(e->>'hash','')!~'^[0-9a-f]{64}$' OR NOT EXISTS(SELECT 1 FROM kessho_studio_v3.edge_registry r WHERE r.parent_level=lvl AND r.parent_scope=d->>'scope' AND r.slot=e->>'slot') THEN RAISE EXCEPTION 'V3 invalid dependency role'; END IF;
  SELECT r.slot_order INTO next_slot_order FROM kessho_studio_v3.edge_registry r WHERE r.parent_level=lvl AND r.parent_scope=d->>'scope' AND r.slot=e->>'slot';
  IF next_slot_order<=last_slot_order THEN RAISE EXCEPTION 'V3 duplicate dependency role or noncanonical role order'; END IF;last_slot_order:=next_slot_order;
 END LOOP;
 IF (SELECT count(*) FROM pg_catalog.jsonb_array_elements(d->'dependencies'))<>(SELECT count(DISTINCT value->>'slot') FROM pg_catalog.jsonb_array_elements(d->'dependencies')) THEN RAISE EXCEPTION 'V3 duplicate dependency role'; END IF;
 FOR a IN SELECT value FROM pg_catalog.jsonb_array_elements(d->'assets') LOOP
  PERFORM kessho_studio_v3.require_keys(a,ARRAY['id','revision'],ARRAY['id','revision']);
  IF pg_catalog.jsonb_typeof(a->'id') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(a->'revision') IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM kessho_studio_v3.asset_registry r WHERE r.asset_id=a->>'id' AND r.revision_hash=a->>'revision') THEN RAISE EXCEPTION 'V3 asset revision unavailable'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_catalog.jsonb_array_elements(d->'assets'))<>(SELECT count(DISTINCT (value->>'id',value->>'revision')) FROM pg_catalog.jsonb_array_elements(d->'assets')) THEN RAISE EXCEPTION 'V3 duplicate asset revision'; END IF;
 RETURN d;
END;
$fn$;

-- All internal calls receive the current authenticated caller, never an externally chosen owner.
CREATE FUNCTION kessho_studio_v3.required_owner() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE u uuid:=auth.uid();
BEGIN IF u IS NULL THEN RAISE EXCEPTION 'V3 authentication required'; END IF; RETURN u; END;
$fn$;
CREATE FUNCTION kessho_studio_v3.request_fingerprint(action text,request jsonb) RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT pg_catalog.encode(extensions.digest(pg_catalog.convert_to('kessho-v3-request-v1'||E'\n'||action||E'\n'||request::text,'UTF8'),'sha256'),'hex');
$fn$;
CREATE FUNCTION kessho_studio_v3.existing_receipt(u uuid,op uuid,act text,pin text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE r kessho_studio_v3.operation_receipts%ROWTYPE;
BEGIN
 IF op IS NULL OR pin IS NULL THEN RAISE EXCEPTION 'V3 operation id required'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('kessho-v3:'||u::text||':'||op::text,0));
 SELECT * INTO r FROM kessho_studio_v3.operation_receipts WHERE owner_id=u AND operation_id=op;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF r.action IS DISTINCT FROM act OR r.request_hash IS DISTINCT FROM pin THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='V3 operation id reused with different request'; END IF;
 RETURN r.result;
END;
$fn$;
CREATE FUNCTION kessho_studio_v3.entry_json(e kessho_studio_v3.entries) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT pg_catalog.jsonb_build_object('entryId',e.entry_id,'level',e.level,'scope',e.scope,'name',e.name,'metadata',e.metadata,'headVersionId',e.head_version_id,'headRevision',e.head_revision,'editToken',e.edit_token,'trashedAt',e.trashed_at,'createdAt',e.created_at,'updatedAt',e.updated_at,'visibility','private');
$fn$;
CREATE FUNCTION kessho_studio_v3.version_json(v kessho_studio_v3.versions) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT pg_catalog.jsonb_build_object('entryId',v.entry_id,'versionId',v.version_id,'revision',v.revision,'parentVersionId',v.parent_version_id,'rootHash',v.root_hash,'level',v.level,'scope',v.scope,'note',v.note,'createdAt',v.created_at);
$fn$;
CREATE FUNCTION kessho_studio_v3.closure(u uuid,root text) RETURNS TABLE(hash text) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 WITH RECURSIVE tree(h) AS (
  SELECT root UNION SELECT e.child_hash FROM tree t JOIN kessho_studio_v3.definition_edges e ON e.owner_id=u AND e.parent_hash=t.h
 ) SELECT h FROM tree;
$fn$;
CREATE FUNCTION kessho_studio_v3.path_hash(u uuid,root text,slots text[]) RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE h text:=root;s text;
BEGIN
 IF cardinality(slots) NOT BETWEEN 1 AND 3 THEN RAISE EXCEPTION 'V3 invalid provenance path'; END IF;
 FOREACH s IN ARRAY slots LOOP
  SELECT e.child_hash INTO h FROM kessho_studio_v3.definition_edges e WHERE e.owner_id=u AND e.parent_hash=h AND e.slot=s;
  IF NOT FOUND THEN RAISE EXCEPTION 'V3 unavailable provenance path'; END IF;
 END LOOP;
 RETURN h;
END;
$fn$;

CREATE FUNCTION public.kessho_save_studio_graph_v3(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();op uuid;pin text;prior jsonb;id uuid;expected_head uuid;expected_token uuid;ident jsonb;meta jsonb;lvl smallint;sc text;nm text;root text;
 e kessho_studio_v3.entries%ROWTYPE;v kessho_studio_v3.versions%ROWTYPE;source kessho_studio_v3.versions%ROWTYPE;
 node jsonb;doc jsonb;dep jsonb;asset jsonb;n text;encoded text;d kessho_studio_v3.definitions%ROWTYPE;ch kessho_studio_v3.definitions%ROWTYPE;
 ord integer;inserted integer;supplied text[]:=ARRAY[]::text[];known text[];bind jsonb;slots text[];effective text;mode text;result jsonb;nodes jsonb;bindings jsonb;
BEGIN
 IF NOT public.kessho_studio_graph_ready_v3() THEN RAISE EXCEPTION 'V3 private graph capability unavailable'; END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['operationId','entryId','expectedHeadVersionId','expectedEditToken','identity','rootHash','nodes'],ARRAY['operationId','entryId','expectedHeadVersionId','expectedEditToken','identity','rootHash','nodes','bindings','note']);
 IF octet_length(request::text)>16777216 THEN RAISE EXCEPTION 'V3 request too large'; END IF;
 op:=(request->>'operationId')::uuid;pin:=kessho_studio_v3.request_fingerprint('save',request);prior:=kessho_studio_v3.existing_receipt(u,op,'save',pin);IF prior IS NOT NULL THEN RETURN prior; END IF;
 id:=(request->>'entryId')::uuid;expected_head:=(request->>'expectedHeadVersionId')::uuid;expected_token:=(request->>'expectedEditToken')::uuid;ident:=request->'identity';root:=request->>'rootHash';nodes:=request->'nodes';bindings:=COALESCE(request->'bindings','[]'::jsonb);
 PERFORM kessho_studio_v3.require_keys(ident,ARRAY['level','scope','name'],ARRAY['level','scope','name','author','library','creator','description','visibility','familyId','familyName','variantId','variantName','variantRank','rating','tags','playCount','featured']);
 IF pg_catalog.jsonb_typeof(ident->'level') IS DISTINCT FROM 'number' OR COALESCE(ident->>'level','')!~'^[1-4]$' OR pg_catalog.jsonb_typeof(ident->'scope') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(ident->'name') IS DISTINCT FROM 'string' OR length(btrim(ident->>'name')) NOT BETWEEN 1 AND 200 OR COALESCE(root,'')!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'V3 invalid entry identity'; END IF;
 lvl:=(ident->>'level')::smallint;sc:=ident->>'scope';nm:=ident->>'name';meta:=ident-ARRAY['level','scope','name'];PERFORM kessho_studio_v3.validate_metadata(meta);
 IF NOT EXISTS(SELECT 1 FROM kessho_studio_v3.scope_registry s WHERE s.level=lvl AND s.scope=sc) THEN RAISE EXCEPTION 'V3 unsupported entry scope'; END IF;
 IF request?'note' AND (pg_catalog.jsonb_typeof(request->'note') IS DISTINCT FROM 'string' OR octet_length(request->>'note')>16000) THEN RAISE EXCEPTION 'V3 invalid version note'; END IF;
 IF pg_catalog.jsonb_typeof(nodes) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(nodes)>256 OR pg_catalog.jsonb_typeof(bindings) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(bindings)>512 THEN RAISE EXCEPTION 'V3 graph bounds exceeded'; END IF;
 IF id IS NULL THEN
  IF expected_head IS NOT NULL OR expected_token IS NOT NULL THEN RAISE EXCEPTION 'V3 new entry cannot carry old revision'; END IF;
  INSERT INTO kessho_studio_v3.entries(owner_id,level,scope,name,metadata) VALUES(u,lvl,sc,nm,meta) RETURNING * INTO e;
 ELSE
  SELECT * INTO e FROM kessho_studio_v3.entries WHERE owner_id=u AND entry_id=id FOR UPDATE;
  IF NOT FOUND OR e.trashed_at IS NOT NULL THEN RAISE EXCEPTION 'V3 entry unavailable'; END IF;
  IF expected_token IS NULL OR expected_head IS NULL OR e.edit_token IS DISTINCT FROM expected_token OR e.head_version_id IS DISTINCT FROM expected_head THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='V3 preset edit conflict'; END IF;
  IF (e.level,e.scope) IS DISTINCT FROM (lvl,sc) THEN RAISE EXCEPTION 'V3 stable entry scope cannot change'; END IF;
  meta:=e.metadata||meta; PERFORM kessho_studio_v3.validate_metadata(meta);
 END IF;
 -- Validate every supplied document before inserting. No mutable temp table.
 FOR node IN SELECT value FROM pg_catalog.jsonb_array_elements(nodes) LOOP
  PERFORM kessho_studio_v3.require_keys(node,ARRAY['hash','encoded'],ARRAY['hash','encoded']);n:=node->>'hash';encoded:=node->>'encoded';
  IF pg_catalog.jsonb_typeof(node->'hash') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(node->'encoded') IS DISTINCT FROM 'string' OR COALESCE(n,'')!~'^[0-9a-f]{64}$' OR n=ANY(supplied) THEN RAISE EXCEPTION 'V3 invalid or duplicate supplied definition hash'; END IF;
  supplied:=array_append(supplied,n);PERFORM kessho_studio_v3.validate_definition(encoded);
 END LOOP;
 -- Strict tier descent allows deterministic topological insertion; all child edges are same-owner, typed FKs.
 FOR node IN SELECT value FROM pg_catalog.jsonb_array_elements(nodes) ORDER BY ((value->>'encoded')::jsonb->>'level')::integer,value->>'hash' LOOP
  n:=node->>'hash';encoded:=node->>'encoded';doc:=encoded::jsonb;
  SELECT * INTO d FROM kessho_studio_v3.definitions WHERE owner_id=u AND definition_hash=n;
  inserted:=0;
  IF NOT FOUND THEN
   INSERT INTO kessho_studio_v3.definitions(owner_id,definition_hash,level,scope,renderer,encoded)
   VALUES(u,n,(doc->>'level')::smallint,doc->>'scope',doc->>'renderer',encoded) ON CONFLICT(owner_id,definition_hash) DO NOTHING;
   GET DIAGNOSTICS inserted=ROW_COUNT;
   SELECT * INTO d FROM kessho_studio_v3.definitions WHERE owner_id=u AND definition_hash=n;
  END IF;
  IF NOT FOUND OR d.encoded IS DISTINCT FROM encoded OR (d.level,d.scope,d.renderer) IS DISTINCT FROM ((doc->>'level')::smallint,doc->>'scope',doc->>'renderer') THEN RAISE EXCEPTION 'V3 exact definition hash/body conflict'; END IF;
  IF inserted=1 THEN
   ord:=0;FOR dep IN SELECT value FROM pg_catalog.jsonb_array_elements(doc->'dependencies') LOOP
    ord:=ord+1;SELECT * INTO ch FROM kessho_studio_v3.definitions WHERE owner_id=u AND definition_hash=dep->>'hash';
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM kessho_studio_v3.edge_registry r WHERE (r.parent_level,r.parent_scope,r.slot,r.child_level,r.child_scope)=(d.level,d.scope,dep->>'slot',ch.level,ch.scope)) THEN RAISE EXCEPTION 'V3 required child definition unavailable or wrong role'; END IF;
    INSERT INTO kessho_studio_v3.definition_edges VALUES(u,n,d.level,d.scope,ord,dep->>'slot',ch.definition_hash,ch.level,ch.scope);
   END LOOP;
   ord:=0;FOR asset IN SELECT value FROM pg_catalog.jsonb_array_elements(doc->'assets') LOOP ord:=ord+1;INSERT INTO kessho_studio_v3.definition_assets VALUES(u,n,ord,asset->>'id',asset->>'revision'); END LOOP;
  END IF;
  IF doc->'dependencies' IS DISTINCT FROM (SELECT COALESCE(jsonb_agg(jsonb_build_object('slot',slot,'hash',child_hash) ORDER BY ordinal),'[]'::jsonb) FROM kessho_studio_v3.definition_edges WHERE owner_id=u AND parent_hash=n)
     OR doc->'assets' IS DISTINCT FROM (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',asset_id,'revision',revision_hash) ORDER BY ordinal),'[]'::jsonb) FROM kessho_studio_v3.definition_assets WHERE owner_id=u AND definition_hash=n) THEN RAISE EXCEPTION 'V3 immutable definition graph mismatch'; END IF;
 END LOOP;
 SELECT * INTO d FROM kessho_studio_v3.definitions WHERE owner_id=u AND definition_hash=root;
 IF NOT FOUND OR (d.level,d.scope) IS DISTINCT FROM (lvl,sc) THEN RAISE EXCEPTION 'V3 root unavailable or wrong scope'; END IF;
 SELECT array_agg(hash ORDER BY hash) INTO known FROM kessho_studio_v3.closure(u,root);
 IF known IS NULL OR cardinality(known)>256 OR (SELECT COALESCE(sum(octet_length(closure_def.encoded)),0) FROM kessho_studio_v3.definitions closure_def WHERE closure_def.owner_id=u AND closure_def.definition_hash=ANY(known))>4194304 OR EXISTS(SELECT 1 FROM unnest(supplied) h WHERE NOT(h=ANY(known))) THEN RAISE EXCEPTION 'V3 unused definition or graph bounds exceeded'; END IF;
 INSERT INTO kessho_studio_v3.versions(owner_id,entry_id,revision,parent_version_id,level,scope,root_hash,note)
 VALUES(u,e.entry_id,e.head_revision+1,e.head_version_id,lvl,sc,root,COALESCE(request->>'note','')) RETURNING * INTO v;
 FOR bind IN SELECT value FROM pg_catalog.jsonb_array_elements(bindings) LOOP
  PERFORM kessho_studio_v3.require_keys(bind,ARRAY['path','sourceEntryId','sourceVersionId','mode'],ARRAY['path','sourceEntryId','sourceVersionId','mode','sourceName']);
  IF pg_catalog.jsonb_typeof(bind->'path') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(bind->'path') NOT BETWEEN 1 AND 3 OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(bind->'path') x WHERE pg_catalog.jsonb_typeof(x)<>'string') OR COALESCE(bind->>'mode','') NOT IN ('exact','detached') OR (bind?'sourceName' AND pg_catalog.jsonb_typeof(bind->'sourceName') NOT IN ('string','null')) THEN RAISE EXCEPTION 'V3 invalid provenance binding'; END IF;
  slots:=ARRAY(SELECT value FROM pg_catalog.jsonb_array_elements_text(bind->'path'));mode:=bind->>'mode';effective:=kessho_studio_v3.path_hash(u,root,slots);
  SELECT * INTO ch FROM kessho_studio_v3.definitions WHERE owner_id=u AND definition_hash=effective;
  SELECT * INTO source FROM kessho_studio_v3.versions WHERE owner_id=u AND entry_id=(bind->>'sourceEntryId')::uuid AND version_id=(bind->>'sourceVersionId')::uuid;
  IF NOT FOUND OR (source.level,source.scope) IS DISTINCT FROM (ch.level,ch.scope) OR (mode='exact' AND source.root_hash IS DISTINCT FROM effective) THEN RAISE EXCEPTION 'V3 provenance binding unavailable or wrong revision'; END IF;
  INSERT INTO kessho_studio_v3.version_bindings VALUES(u,v.version_id,slots,effective,ch.level,ch.scope,source.entry_id,source.version_id,source.root_hash,mode,bind->>'sourceName');
 END LOOP;
 UPDATE kessho_studio_v3.entries SET name=nm,metadata=meta,head_version_id=v.version_id,head_revision=v.revision,edit_token=pg_catalog.gen_random_uuid(),updated_at=now() WHERE owner_id=u AND entry_id=e.entry_id RETURNING * INTO e;
 result:=jsonb_build_object('operationId',op,'entryId',e.entry_id,'versionId',v.version_id,'revision',v.revision,'editToken',e.edit_token,'rootHash',root,'entry',kessho_studio_v3.entry_json(e),'version',kessho_studio_v3.version_json(v));
 INSERT INTO kessho_studio_v3.operation_receipts(owner_id,operation_id,request_hash,action,entry_id,result) VALUES(u,op,pin,'save',e.entry_id,result);
 RETURN result;
END;
$fn$;

CREATE FUNCTION public.kessho_mutate_studio_entry_v3(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();op uuid;pin text;prior jsonb;id uuid;expected_token uuid;act text;changes jsonb;meta jsonb;nm text;t timestamptz;e kessho_studio_v3.entries%ROWTYPE;result jsonb;
BEGIN
 IF NOT public.kessho_studio_graph_ready_v3() THEN RAISE EXCEPTION 'V3 private graph capability unavailable'; END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['operationId','entryId','expectedEditToken','action','changes'],ARRAY['operationId','entryId','expectedEditToken','action','changes']);
 IF octet_length(request::text)>131072 THEN RAISE EXCEPTION 'V3 mutation too large'; END IF;
 act:=request->>'action';IF act NOT IN ('rename','metadata','trash','restore') OR act IS NULL THEN RAISE EXCEPTION 'V3 unsupported mutation'; END IF;
 op:=(request->>'operationId')::uuid;id:=(request->>'entryId')::uuid;expected_token:=(request->>'expectedEditToken')::uuid;pin:=kessho_studio_v3.request_fingerprint('mutate',request);prior:=kessho_studio_v3.existing_receipt(u,op,'mutate',pin);IF prior IS NOT NULL THEN RETURN prior;END IF;
 SELECT * INTO e FROM kessho_studio_v3.entries WHERE owner_id=u AND entry_id=id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'V3 entry unavailable'; END IF;
 IF expected_token IS NULL OR e.edit_token IS DISTINCT FROM expected_token THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='V3 preset edit conflict'; END IF;
 changes:=request->'changes';nm:=e.name;meta:=e.metadata;t:=e.trashed_at;
 IF act='trash' THEN
  PERFORM kessho_studio_v3.require_keys(changes,ARRAY[]::text[],ARRAY[]::text[]);IF t IS NOT NULL THEN RAISE EXCEPTION 'V3 entry already trashed'; END IF;t:=now();
 ELSIF act='restore' THEN
  PERFORM kessho_studio_v3.require_keys(changes,ARRAY[]::text[],ARRAY['name']);IF t IS NULL THEN RAISE EXCEPTION 'V3 entry not trashed'; END IF;t:=NULL;
  IF changes?'name' THEN nm:=changes->>'name';END IF;
 ELSE
  IF t IS NOT NULL THEN RAISE EXCEPTION 'V3 entry unavailable'; END IF;
  IF act='rename' THEN
   PERFORM kessho_studio_v3.require_keys(changes,ARRAY['name'],ARRAY['name']);nm:=changes->>'name';
  ELSE
   PERFORM kessho_studio_v3.validate_metadata(changes);meta:=meta||changes;
  END IF;
 END IF;
 IF nm IS NULL OR length(btrim(nm)) NOT BETWEEN 1 AND 200 OR (changes?'name' AND pg_catalog.jsonb_typeof(changes->'name') IS DISTINCT FROM 'string') THEN RAISE EXCEPTION 'V3 invalid entry name'; END IF;
 PERFORM kessho_studio_v3.validate_metadata(meta);
 UPDATE kessho_studio_v3.entries SET name=nm,metadata=meta,trashed_at=t,edit_token=pg_catalog.gen_random_uuid(),updated_at=now() WHERE owner_id=u AND entry_id=id RETURNING * INTO e;
 result:=jsonb_build_object('operationId',op,'entryId',id,'versionId',e.head_version_id,'revision',e.head_revision,'editToken',e.edit_token,'entry',kessho_studio_v3.entry_json(e));
 INSERT INTO kessho_studio_v3.operation_receipts(owner_id,operation_id,request_hash,action,entry_id,result) VALUES(u,op,pin,'mutate',id,result);
 RETURN result;
END;
$fn$;

CREATE FUNCTION public.kessho_list_studio_history_v3(entry_id uuid,before_revision integer DEFAULT NULL,limit_count integer DEFAULT 5) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();e kessho_studio_v3.entries%ROWTYPE;
BEGIN
 IF NOT public.kessho_studio_graph_ready_v3() THEN RAISE EXCEPTION 'V3 private graph capability unavailable'; END IF;
 IF limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 OR (before_revision IS NOT NULL AND before_revision<1) THEN RAISE EXCEPTION 'V3 invalid history page'; END IF;
 SELECT * INTO e FROM kessho_studio_v3.entries x WHERE x.owner_id=u AND x.entry_id=kessho_list_studio_history_v3.entry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'V3 entry unavailable'; END IF;
 RETURN pg_catalog.jsonb_build_object('entry',kessho_studio_v3.entry_json(e),'versions',(SELECT COALESCE(jsonb_agg(kessho_studio_v3.version_json(v) ORDER BY v.revision DESC),'[]'::jsonb) FROM (SELECT x.* FROM kessho_studio_v3.versions x WHERE x.owner_id=u AND x.entry_id=e.entry_id AND (before_revision IS NULL OR x.revision<before_revision) ORDER BY x.revision DESC LIMIT limit_count) AS v));
END;
$fn$;
CREATE FUNCTION public.kessho_list_studio_entries_v3(after_entry_id uuid DEFAULT NULL,filter_level smallint DEFAULT NULL,filter_scope text DEFAULT NULL,include_trashed boolean DEFAULT false,limit_count integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();
BEGIN
 IF NOT public.kessho_studio_graph_ready_v3() THEN RAISE EXCEPTION 'V3 private graph capability unavailable'; END IF;
 IF limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 OR include_trashed IS NULL OR (filter_level IS NOT NULL AND filter_level NOT BETWEEN 1 AND 4) THEN RAISE EXCEPTION 'V3 invalid listing page'; END IF;
 RETURN (SELECT COALESCE(jsonb_agg(kessho_studio_v3.entry_json(e) ORDER BY e.entry_id),'[]'::jsonb) FROM (SELECT x.* FROM kessho_studio_v3.entries x WHERE x.owner_id=u AND x.head_revision>0 AND (after_entry_id IS NULL OR x.entry_id>after_entry_id) AND (filter_level IS NULL OR x.level=filter_level) AND (filter_scope IS NULL OR x.scope=filter_scope) AND (include_trashed OR x.trashed_at IS NULL) ORDER BY x.entry_id LIMIT limit_count) e);
END;
$fn$;
CREATE FUNCTION public.kessho_get_studio_manifest_v3(entry_id uuid,version_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();e kessho_studio_v3.entries%ROWTYPE;v kessho_studio_v3.versions%ROWTYPE;hashes text[];
BEGIN
 IF NOT public.kessho_studio_graph_ready_v3() THEN RAISE EXCEPTION 'V3 private graph capability unavailable'; END IF;
 SELECT * INTO e FROM kessho_studio_v3.entries x WHERE x.owner_id=u AND x.entry_id=kessho_get_studio_manifest_v3.entry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'V3 entry unavailable'; END IF;
 SELECT * INTO v FROM kessho_studio_v3.versions x WHERE x.owner_id=u AND x.entry_id=e.entry_id AND x.version_id=COALESCE(kessho_get_studio_manifest_v3.version_id,e.head_version_id);
 IF NOT FOUND THEN RAISE EXCEPTION 'V3 version unavailable'; END IF;
 SELECT array_agg(hash ORDER BY hash) INTO hashes FROM kessho_studio_v3.closure(u,v.root_hash);
 IF hashes IS NULL OR cardinality(hashes)>256 THEN RAISE EXCEPTION 'V3 graph unavailable'; END IF;
 RETURN pg_catalog.jsonb_build_object('entry',kessho_studio_v3.entry_json(e),'version',kessho_studio_v3.version_json(v),'entryId',e.entry_id,'versionId',v.version_id,'rootHash',v.root_hash,'requiredHashes',to_jsonb(hashes),
  'definitions',(SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',d.definition_hash,'level',d.level,'scope',d.scope,'renderer',d.renderer,'dependencies',(SELECT COALESCE(jsonb_agg(jsonb_build_object('slot',r.slot,'hash',r.child_hash) ORDER BY r.ordinal),'[]'::jsonb) FROM kessho_studio_v3.definition_edges r WHERE r.owner_id=u AND r.parent_hash=d.definition_hash),'assets',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.asset_id,'revision',a.revision_hash) ORDER BY a.ordinal),'[]'::jsonb) FROM kessho_studio_v3.definition_assets a WHERE a.owner_id=u AND a.definition_hash=d.definition_hash)) ORDER BY d.level,d.definition_hash),'[]'::jsonb) FROM kessho_studio_v3.definitions d WHERE d.owner_id=u AND d.definition_hash=ANY(hashes)),
  'bindings',(SELECT COALESCE(jsonb_agg(jsonb_build_object('path',b.path,'sourceEntryId',b.source_entry_id,'sourceVersionId',b.source_version_id,'sourceHash',b.source_hash,'effectiveHash',b.effective_hash,'mode',b.mode,'sourceName',b.source_name) ORDER BY b.path),'[]'::jsonb) FROM kessho_studio_v3.version_bindings b WHERE b.owner_id=u AND b.version_id=v.version_id));
END;
$fn$;
CREATE FUNCTION public.kessho_get_studio_bodies_v3(entry_id uuid,version_id uuid,hashes text[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();v kessho_studio_v3.versions%ROWTYPE;known text[];
BEGIN
 IF NOT public.kessho_studio_graph_ready_v3() THEN RAISE EXCEPTION 'V3 private graph capability unavailable'; END IF;
 IF hashes IS NULL OR cardinality(hashes)>100 OR EXISTS(SELECT 1 FROM unnest(hashes) h WHERE h IS NULL OR h!~'^[0-9a-f]{64}$') OR cardinality(hashes)<>(SELECT count(DISTINCT h) FROM unnest(hashes) h) THEN RAISE EXCEPTION 'V3 invalid body hash batch'; END IF;
 SELECT * INTO v FROM kessho_studio_v3.versions x WHERE x.owner_id=u AND x.entry_id=kessho_get_studio_bodies_v3.entry_id AND x.version_id=kessho_get_studio_bodies_v3.version_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'V3 version unavailable'; END IF;
 SELECT array_agg(hash) INTO known FROM kessho_studio_v3.closure(u,v.root_hash);
 IF known IS NULL OR EXISTS(SELECT 1 FROM unnest(hashes) h WHERE NOT(h=ANY(known))) OR cardinality(hashes)<>(SELECT count(*) FROM kessho_studio_v3.definitions d WHERE d.owner_id=u AND d.definition_hash=ANY(hashes)) THEN RAISE EXCEPTION 'V3 required body unavailable'; END IF;
 RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',d.definition_hash,'encoded',d.encoded) ORDER BY d.definition_hash),'[]'::jsonb) FROM kessho_studio_v3.definitions d WHERE d.owner_id=u AND d.definition_hash=ANY(hashes));
END;
$fn$;

CREATE FUNCTION public.kessho_studio_graph_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(
 public.kessho_studio_private_presets_ready_v1() AND public.kessho_studio_preservation_ready_v1()
 AND NOT EXISTS (SELECT 1 FROM (VALUES ('kessho_studio_v3.definition_hash(text)','232d3bbf651136348cbcc06d797afccf',false,false),
('kessho_studio_v3.deny_delete()','d9a96e9276f7a657b6de4eb7db07bc1d',false,false),
('kessho_studio_v3.deny_mutation()','c4539976bcf14ca86faa037033e38979',false,false),
('kessho_studio_v3.entry_guard()','6b84d6102f465a58598d4859fad4f2c7',false,false),
('kessho_studio_v3.require_keys(jsonb,text[],text[])','8b47222e32df32c76b9793373cec7de8',false,false),
('kessho_studio_v3.unique_json_keys(json,integer)','3f0b8464b8c3cefa9e992ebd4eb1bf32',false,false),
('kessho_studio_v3.validate_metadata(jsonb)','ad3e8ab40c6f58131d89e2d9ff0beefc',false,false),
('kessho_studio_v3.validate_definition(text)','4af1d51f08113b25bca955c0e68faa24',false,false),
('kessho_studio_v3.required_owner()','af902b88240b5454666b5e1eea83e1bd',false,false),
('kessho_studio_v3.request_fingerprint(text,jsonb)','eaf39ac9f176a2ebf82d755bea03d552',false,false),
('kessho_studio_v3.existing_receipt(uuid,uuid,text,text)','58af9c3751f4e622904ab229f79debf6',false,false),
('kessho_studio_v3.entry_json(kessho_studio_v3.entries)','26d213b1ec3c11dae433ad49a797d3dd',false,false),
('kessho_studio_v3.version_json(kessho_studio_v3.versions)','864fb58d5985ffd7627d5aed444dd2d6',false,false),
('kessho_studio_v3.closure(uuid,text)','3aec86a2266b9dfe86979795a3f3947c',false,false),
('kessho_studio_v3.path_hash(uuid,text,text[])','8ee456ab3597807b9e74f8d5957a4bc9',false,false),
('public.kessho_save_studio_graph_v3(jsonb)','30d5f010bda19e3b69b5b90bb323713b',true,true),
('public.kessho_mutate_studio_entry_v3(jsonb)','185306336587b872cffb755dc5e2e788',true,true),
('public.kessho_list_studio_history_v3(uuid,integer,integer)','f2c51338ddda6350fd23635c520c70ea',true,true),
('public.kessho_list_studio_entries_v3(uuid,smallint,text,boolean,integer)','19c87ef6d380088b5b1f4d94da4d3c48',true,true),
('public.kessho_get_studio_manifest_v3(uuid,uuid)','69275b092e495b40d16e5907183b6e40',true,true),
('public.kessho_get_studio_bodies_v3(uuid,uuid,text[])','3ea38ca3ffc03ec2e4b0b77ac83bd9df',true,true)) f(sig,body,definer,api)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR p.prosecdef<>f.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')<>f.api
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 AND (SELECT count(*)=20 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_v3' AND NOT t.tgisinternal)
 AND NOT EXISTS (SELECT 1 FROM (VALUES ('kessho_studio_v3.scope_registry','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.scope_registry','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.edge_registry','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.edge_registry','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.asset_registry','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.asset_registry','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.definitions','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.definitions','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.definition_edges','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.definition_edges','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.definition_assets','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.definition_assets','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.entries','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.entries','v3_guard_update','kessho_studio_v3.entry_guard()',19),
('kessho_studio_v3.versions','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.versions','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.version_bindings','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.version_bindings','v3_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_v3.operation_receipts','v3_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_v3.operation_receipts','v3_guard_update','kessho_studio_v3.deny_mutation()',19)) r(tab,name,fn,typ)
 LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(r.tab) AND t.tgname=r.name
 WHERE t.oid IS NULL OR t.tgenabled<>'A' OR t.tgtype<>r.typ OR t.tgfoid<>pg_catalog.to_regprocedure(r.fn) OR t.tgisinternal OR t.tgqual IS NOT NULL OR t.tgnargs<>0 OR t.tgattr::text<>'')
 AND (SELECT count(*)=10 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_v3' AND c.relkind='r')
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_v3' AND c.relkind='r' AND
  (NOT c.relrowsecurity OR EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid)
   OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a WHERE a.grantee=0)
   OR EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role) WHERE pg_catalog.has_table_privilege(r.role,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))))
 AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role) WHERE pg_catalog.has_schema_privilege(r.role,'kessho_studio_v3','USAGE,CREATE'))
 AND (SELECT count(*)=58 FROM kessho_studio_v3.scope_registry) AND NOT EXISTS(SELECT level,scope FROM (VALUES (4,'global'),
(3,'synth'),
(3,'drums'),
(3,'granular'),
(3,'delay'),
(3,'reverb'),
(3,'degrade'),
(3,'dynamicsBus'),
(3,'masterFx'),
(3,'dynamicsSaturation'),
(2,'pad1Kit'),
(2,'pad2Kit'),
(2,'lead1Kit'),
(2,'lead2Kit'),
(2,'drumKit'),
(2,'granularKit'),
(2,'delayKit'),
(2,'reverbKit'),
(2,'earthKit'),
(2,'degradeDrift'),
(2,'degradeErosion'),
(1,'pad1'),
(1,'pad2'),
(1,'lead1'),
(1,'lead2'),
(1,'leadDelay'),
(1,'synthEuclidean'),
(1,'drumEuclidean'),
(1,'euclideanPattern'),
(1,'drumSub'),
(1,'drumKick'),
(1,'drumClick'),
(1,'drumBeepHi'),
(1,'drumBeepLo'),
(1,'drumNoise'),
(1,'drumMembrane'),
(1,'water'),
(1,'insects1'),
(1,'insects2'),
(1,'legacyGranular'),
(1,'granularVoice1'),
(1,'granularVoice2'),
(1,'granularVoice3'),
(1,'granularVoice4'),
(1,'granularLegacy'),
(1,'echoLine'),
(1,'clockedSpace'),
(1,'reverbEngine'),
(1,'spectralFreeze'),
(1,'masterSaturation'),
(1,'dynamicsSaturation'),
(1,'dynamicsSidechain'),
(1,'dynamicsEq1'),
(1,'dynamicsEq2'),
(1,'dynamicsEndChain'),
(1,'lead4opfm'),
(1,'equalizer'),
(1,'saturator')) x(level,scope) EXCEPT SELECT level,scope FROM kessho_studio_v3.scope_registry)
 AND (SELECT count(*)=50 FROM kessho_studio_v3.edge_registry) AND NOT EXISTS(SELECT parent_level,parent_scope,slot,child_level,child_scope,slot_order FROM (VALUES (4,'global','synth',3,'synth',1),
(4,'global','drums',3,'drums',2),
(4,'global','granular',3,'granular',3),
(4,'global','delay',3,'delay',4),
(4,'global','reverb',3,'reverb',5),
(4,'global','degrade',3,'degrade',6),
(4,'global','dynamicsBus',3,'dynamicsBus',7),
(4,'global','masterFx',3,'masterFx',8),
(4,'global','earth',2,'earthKit',9),
(3,'synth','pad1Kit',2,'pad1Kit',1),
(3,'synth','pad2Kit',2,'pad2Kit',2),
(3,'synth','lead1Kit',2,'lead1Kit',3),
(3,'synth','lead2Kit',2,'lead2Kit',4),
(3,'drums','drumKit',2,'drumKit',1),
(3,'granular','granularKit',2,'granularKit',1),
(3,'delay','delayKit',2,'delayKit',1),
(3,'reverb','reverbKit',2,'reverbKit',1),
(3,'degrade','drift',2,'degradeDrift',1),
(3,'degrade','erosion',2,'degradeErosion',2),
(3,'dynamicsBus','eq1',1,'dynamicsEq1',1),
(3,'dynamicsBus','eq2',1,'dynamicsEq2',2),
(3,'dynamicsBus','sidechain',1,'dynamicsSidechain',3),
(3,'masterFx','saturation',1,'dynamicsSaturation',1),
(3,'masterFx','masterSaturation',1,'masterSaturation',2),
(3,'masterFx','endChain',1,'dynamicsEndChain',3),
(2,'pad1Kit','pad1',1,'pad1',1),
(2,'pad2Kit','pad2',1,'pad2',1),
(2,'lead1Kit','lead1',1,'lead1',1),
(2,'lead2Kit','lead2',1,'lead2',1),
(2,'drumKit','drumSub',1,'drumSub',1),
(2,'drumKit','drumKick',1,'drumKick',2),
(2,'drumKit','drumClick',1,'drumClick',3),
(2,'drumKit','drumBeepHi',1,'drumBeepHi',4),
(2,'drumKit','drumBeepLo',1,'drumBeepLo',5),
(2,'drumKit','drumNoise',1,'drumNoise',6),
(2,'drumKit','drumMembrane',1,'drumMembrane',7),
(2,'granularKit','granularVoice1',1,'granularVoice1',1),
(2,'granularKit','granularVoice2',1,'granularVoice2',2),
(2,'granularKit','granularVoice3',1,'granularVoice3',3),
(2,'granularKit','granularVoice4',1,'granularVoice4',4),
(2,'granularKit','granularLegacy',1,'granularLegacy',5),
(2,'granularKit','legacyGranular',1,'legacyGranular',6),
(2,'delayKit','leadDelay',1,'leadDelay',1),
(2,'delayKit','echoLine',1,'echoLine',2),
(2,'delayKit','clockedSpace',1,'clockedSpace',3),
(2,'reverbKit','reverbEngine',1,'reverbEngine',1),
(2,'reverbKit','spectralFreeze',1,'spectralFreeze',2),
(2,'earthKit','water',1,'water',1),
(2,'earthKit','insects1',1,'insects1',2),
(2,'earthKit','insects2',1,'insects2',3)) x(parent_level,parent_scope,slot,child_level,child_scope,slot_order) EXCEPT SELECT parent_level,parent_scope,slot,child_level,child_scope,slot_order FROM kessho_studio_v3.edge_registry)
 AND (SELECT count(*)=17 FROM kessho_studio_v3.asset_registry) AND NOT EXISTS(SELECT asset_id,revision_hash,manifest_sha FROM (VALUES ('sample-library:piano','8fb55e543045351863250dbd43a5b9a7e445df2e057883a286a81a83094f2aed','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:pneuma-eleni-teaser','aeb59700e1fc71afd1f89097850bc3183fa2446b032d61a74503c9761f49d971','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:soft-string-spurs','4ae8d79a5312e1f8f63f5efc616f06f91cc8b83d0cef28797f43e309b39f5a94','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:archive-found-strings-001','c4748f24c2870d203ac7f76ab9187c3388e862359e2a3967c0dcc3a96f085bc9','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:array-mbira','5fd5676cfa0e9634f120ebc0a5b74661ce33ebbfc76f1f4719914f69b5a4b5dd','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:the-spellsinger','1f3a5a5e2029602685b4dd860f2ccfc45b7d5ebc590d9fac6580cb7250f14902','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('sample-library:wild-percussion','ffc6cb87a01fcceb46400d97d7762eae2ef40c6315c4df9dce30486f141dbd1d','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:ghetary-waves','33f402a4b96b1dabdd2549c4bece3539aafb8ddcdef2d6e84b4dc94a5c00314f','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:birds-alps','d0c0f7417f54a20e28c71bc813e9e708d10035e5ff4b02b0f5475d7c1913a6d6','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:birds-fujian','81271da1dade82d8d18f671a5b260d4bf3303b47d9578ebb08956de2c426d91d','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('nature:frogs-fujian','fedffacec69b539e7331cc1e6c6c54722e2a4039f5ea8327f35ab750e47e3985','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:ocean','7a5638494bb5ac03db49e9509f8174e0f2912ed00f557079299eac723d86e4c1','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:water','e22039903ed84ae3ad5dd5a6bbdcaae87fe691d8b0ef80fa54e85bf236937740','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:birds','5d7c1a3d891fd7348aef46738876d1205183398732a75ac1ea3f8dea5daaf11f','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:birds2','bbcc838f26cb63ea6fd355cfd933d74f28268d8034396eb6e86b4dd662064198','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:frogs','46d8c1482b9bc1be347912df2a49f414443e30315ed5b183f1db06c22f5e7112','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583'),
('soundscape:insects','48e1bd8ce16796e52bdd7f830c870a7234156c3a5410b7e22efe0930637865f6','2d926e737b791345b76dc064ec3fe260aea7a30f25777e18389ec772fca87583')) x(asset_id,revision_hash,manifest_sha) EXCEPT SELECT asset_id,revision_hash,manifest_sha FROM kessho_studio_v3.asset_registry)
 ,false);
$ready$;
REVOKE ALL ON ALL TABLES IN SCHEMA kessho_studio_v3 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA kessho_studio_v3 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kessho_save_studio_graph_v3(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_save_studio_graph_v3(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_mutate_studio_entry_v3(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_mutate_studio_entry_v3(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_list_studio_history_v3(uuid,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_list_studio_history_v3(uuid,integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_list_studio_entries_v3(uuid,smallint,text,boolean,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_list_studio_entries_v3(uuid,smallint,text,boolean,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_get_studio_manifest_v3(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_manifest_v3(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_get_studio_bodies_v3(uuid,uuid,text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_bodies_v3(uuid,uuid,text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_studio_graph_ready_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_studio_graph_ready_v3() TO anon, authenticated;
DO $verify$
BEGIN IF public.kessho_studio_graph_ready_v3() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'V3 installation readiness failed; transaction rolled back'; END IF; END;
$verify$;
COMMIT;
