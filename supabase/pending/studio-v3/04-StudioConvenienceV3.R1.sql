BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $pre$
BEGIN
 IF public.kessho_studio_archive_ready_v3() IS DISTINCT FROM TRUE OR pg_catalog.to_regprocedure('public.kessho_studio_convenience_ready_v3()') IS NOT NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid='public.kessho_studio_archive_ready_v3()'::regprocedure AND pg_catalog.md5(p.prosrc)='cde1ba1fb98ead072b1555aebbc6310a') THEN RAISE EXCEPTION 'Verified exact Graph R3 and Archive R1 required';END IF;
END;
$pre$;
CREATE OR REPLACE FUNCTION public.kessho_mutate_studio_entry_v3(request jsonb) RETURNS jsonb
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
   PERFORM kessho_studio_v3.require_keys(changes,ARRAY['name'],ARRAY['name','author','library','creator','description','visibility','familyId','familyName','variantId','variantName','variantRank','rating','tags','playCount','featured']);nm:=changes->>'name';PERFORM kessho_studio_v3.validate_metadata(changes-'name');meta:=meta||(changes-'name');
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
CREATE OR REPLACE FUNCTION public.kessho_studio_graph_ready_v3() RETURNS boolean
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
('public.kessho_mutate_studio_entry_v3(jsonb)','6847cb1f0f5cfdfee2926141eb1fb8db',true,true),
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
CREATE OR REPLACE FUNCTION public.kessho_studio_archive_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_graph_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_graph_ready_v3()') AND pg_catalog.md5(p.prosrc)='1995bf5f5b217071bdab45b8716cd1c9' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.kessho_get_studio_library_snapshot_v3()','c4690aa9b0b85f32aefe32019aef8e00',true,true),
('kessho_studio_v3.import_definitions(uuid,jsonb)','3cfe89ab75ff6b7b399ac5f49eea0b24',false,false),
('public.kessho_import_studio_library_v3(jsonb)','bfc6a037036b1426e7884f0956bcdb40',true,true),
('public.kessho_get_studio_entry_usage_v3(uuid,uuid,integer)','e46557f31f61a2326ca394cbaa6dc013',true,true)) f(sig,body,definer,api)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR p.prosecdef<>f.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')<>f.api
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),false);
$ready$;
CREATE FUNCTION public.kessho_get_studio_storage_stats_v3() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();result jsonb;
BEGIN
 IF NOT public.kessho_studio_convenience_ready_v3() THEN RAISE EXCEPTION 'V3 convenience capability unavailable';END IF;
 WITH RECURSIVE reach(h) AS (
  SELECT root_hash FROM kessho_studio_v3.versions v WHERE v.owner_id=u
  UNION SELECT e.child_hash FROM reach r JOIN kessho_studio_v3.definition_edges e ON e.owner_id=u AND e.parent_hash=r.h
 ) SELECT jsonb_build_object('bytes',COALESCE(sum(octet_length(d.encoded)),0),'count',count(*)) INTO result
 FROM reach r JOIN kessho_studio_v3.definitions d ON d.owner_id=u AND d.definition_hash=r.h;
 RETURN result;
END;
$fn$;
CREATE FUNCTION public.kessho_lookup_studio_entry_v3(filter_level smallint,filter_scope text,filter_name text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();e kessho_studio_v3.entries%ROWTYPE;
BEGIN
 IF NOT public.kessho_studio_convenience_ready_v3() THEN RAISE EXCEPTION 'V3 convenience capability unavailable';END IF;
 IF filter_level IS NULL OR filter_scope IS NULL OR filter_name IS NULL OR length(btrim(filter_name)) NOT BETWEEN 1 AND 200 OR NOT EXISTS(SELECT 1 FROM kessho_studio_v3.scope_registry s WHERE s.level=filter_level AND s.scope=filter_scope) THEN RAISE EXCEPTION 'V3 invalid logical lookup';END IF;
 SELECT * INTO e FROM kessho_studio_v3.entries x WHERE x.owner_id=u AND x.level=filter_level AND x.scope=filter_scope AND x.name_key=lower(btrim(filter_name)) AND x.trashed_at IS NULL AND x.head_revision>0;
 IF NOT FOUND THEN RETURN NULL;END IF;
 RETURN kessho_studio_v3.entry_json(e);
END;
$fn$;
CREATE FUNCTION public.kessho_studio_convenience_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_archive_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_archive_ready_v3()') AND pg_catalog.md5(p.prosrc)='95d896e636817465c0128b30c121965f' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.kessho_get_studio_storage_stats_v3()','e4899ca5842f86f55cc1043630b1f73a'),
('public.kessho_lookup_studio_entry_v3(smallint,text,text)','aac435bfd380149818381614aa1c8d68')) f(sig,body)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),false);
$ready$;
REVOKE ALL ON FUNCTION public.kessho_get_studio_storage_stats_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_storage_stats_v3() TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_lookup_studio_entry_v3(smallint,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_lookup_studio_entry_v3(smallint,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_studio_convenience_ready_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_studio_convenience_ready_v3() TO anon, authenticated;
DO $verify$
BEGIN IF public.kessho_studio_convenience_ready_v3() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'V3 convenience readiness failed; rolled back';END IF;END;
$verify$;
COMMIT;
