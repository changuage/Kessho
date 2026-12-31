-- Complete private V3 graph + Journey backup/restore. Existing graph-only import
-- remains explicit compatible; old graph-only export refuses when Journey exists.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $pre$
BEGIN IF public.kessho_studio_journey_ready_v3() IS DISTINCT FROM TRUE OR pg_catalog.to_regprocedure('public.kessho_studio_full_archive_ready_v3()') IS NOT NULL THEN RAISE EXCEPTION 'Verified Journey V3 prerequisite required';END IF;END;
$pre$;
CREATE FUNCTION kessho_studio_v3.graph_snapshot() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();result jsonb;
BEGIN
 IF NOT public.kessho_studio_archive_ready_v3() THEN RAISE EXCEPTION 'V3 archive capability unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM kessho_studio_v3.entries e WHERE e.owner_id=u AND e.head_revision=0) THEN RAISE EXCEPTION 'V3 incomplete library entry; snapshot refused'; END IF;
 -- A STABLE RPC uses one statement snapshot for listing and every immutable version.
 -- Every later body request remains pinned to an actual retained version witness.
 WITH RECURSIVE reach(entry_id,version_id,h) AS (
  SELECT x.entry_id,x.version_id,x.root_hash FROM kessho_studio_v3.versions x WHERE x.owner_id=u
  UNION SELECT r.entry_id,r.version_id,e.child_hash FROM reach r JOIN kessho_studio_v3.definition_edges e ON e.owner_id=u AND e.parent_hash=r.h
 ), witness AS (
  SELECT DISTINCT ON(h) h,entry_id,version_id FROM reach ORDER BY h,entry_id,version_id
 )
 SELECT jsonb_build_object('format','kessho-library-snapshot-v3','snapshotAt',statement_timestamp(),
  'entries',(SELECT COALESCE(jsonb_agg(kessho_studio_v3.entry_json(e) ORDER BY e.entry_id),'[]'::jsonb) FROM kessho_studio_v3.entries e WHERE e.owner_id=u),
  'versions',(SELECT COALESCE(jsonb_agg(kessho_studio_v3.version_json(v) ORDER BY v.entry_id,v.revision),'[]'::jsonb) FROM kessho_studio_v3.versions v WHERE v.owner_id=u),
  'bindings',(SELECT COALESCE(jsonb_agg(jsonb_build_object('versionId',b.version_id,'path',b.path,'sourceEntryId',b.source_entry_id,'sourceVersionId',b.source_version_id,'sourceHash',b.source_hash,'effectiveHash',b.effective_hash,'mode',b.mode,'sourceName',b.source_name) ORDER BY b.version_id,b.path),'[]'::jsonb) FROM kessho_studio_v3.version_bindings b WHERE b.owner_id=u),
  'requiredHashes',(SELECT COALESCE(jsonb_agg(w.h ORDER BY w.h),'[]'::jsonb) FROM witness w),
  'witnesses',(SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',w.h,'entryId',w.entry_id,'versionId',w.version_id) ORDER BY w.h),'[]'::jsonb) FROM witness w)) INTO result;
 IF octet_length(result::text)>16777216 THEN RAISE EXCEPTION 'V3 library snapshot too large for this atomic interface; no incomplete export'; END IF;
 RETURN result || jsonb_build_object('fingerprint',kessho_studio_v3.request_fingerprint('library-snapshot',result));
END;
$fn$;
CREATE OR REPLACE FUNCTION public.kessho_get_studio_library_snapshot_v3() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();
BEGIN
 IF NOT public.kessho_studio_archive_ready_v3() THEN RAISE EXCEPTION 'V3 archive capability unavailable';END IF;
 IF EXISTS(SELECT 1 FROM kessho_studio_journey_v3.entries j WHERE j.owner_id=u) THEN RAISE EXCEPTION 'Journey history exists; use full library backup (no incomplete export)';END IF;
 RETURN kessho_studio_v3.graph_snapshot();
END;
$fn$;
CREATE FUNCTION public.kessho_get_studio_full_library_snapshot_v3() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();g jsonb;j jsonb;result jsonb;
BEGIN
 IF NOT public.kessho_studio_full_archive_ready_v3() THEN RAISE EXCEPTION 'Full Studio archive capability unavailable';END IF;
 IF EXISTS(SELECT 1 FROM kessho_studio_journey_v3.entries e WHERE e.owner_id=u AND e.head_revision=0) THEN RAISE EXCEPTION 'Incomplete Journey entry; snapshot refused';END IF;
 -- Both STABLE reads share one statement snapshot; graph bodies have retained exact witnesses.
 g:=kessho_studio_v3.graph_snapshot();
 SELECT jsonb_build_object('entries',(SELECT COALESCE(jsonb_agg(kessho_studio_journey_v3.entry_json(e) ORDER BY e.entry_id),'[]'::jsonb) FROM kessho_studio_journey_v3.entries e WHERE e.owner_id=u),
  'versions',(SELECT COALESCE(jsonb_agg(kessho_studio_journey_v3.version_json(v) ORDER BY v.entry_id,v.revision),'[]'::jsonb) FROM kessho_studio_journey_v3.versions v WHERE v.owner_id=u),
  'documents',(SELECT COALESCE(jsonb_agg(jsonb_build_object('hash',d.document_hash,'encoded',d.encoded) ORDER BY d.document_hash),'[]'::jsonb) FROM kessho_studio_journey_v3.documents d WHERE d.owner_id=u AND EXISTS(SELECT 1 FROM kessho_studio_journey_v3.versions v WHERE v.owner_id=u AND v.document_hash=d.document_hash)),
  'bindings',(SELECT COALESCE(jsonb_agg(jsonb_build_object('journeyVersionId',b.version_id,'slot',b.slot,'mode',b.mode,'entryId',b.target_entry_id,'versionId',b.target_version_id,'capturedVersionId',b.captured_version_id,'capturedRootHash',b.captured_root_hash) ORDER BY b.version_id,b.slot),'[]'::jsonb) FROM kessho_studio_journey_v3.bindings b WHERE b.owner_id=u)) INTO j;
 result:=jsonb_build_object('format','kessho-full-studio-library-snapshot-v1','snapshotAt',statement_timestamp(),'graph',g,'journeys',j);
 IF octet_length(result::text)>16777216 THEN RAISE EXCEPTION 'Full Studio snapshot too large for this atomic interface; no incomplete export';END IF;
 RETURN result||jsonb_build_object('fingerprint',kessho_studio_v3.request_fingerprint('full-library-snapshot',result));
END;
$fn$;

CREATE FUNCTION public.kessho_import_studio_full_library_v3(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();op uuid;pin text;prior jsonb;snapshot jsonb;g jsonb;j jsonb;g_receipt jsonb;res jsonb;graph_entry_map jsonb:='{}'::jsonb;graph_version_map jsonb:='{}'::jsonb;
 item jsonb;oe jsonb;ov jsonb;b jsonb;d jsonb;doc text;encoded text;stored text;doc_valid jsonb;provided_docs text[]:=ARRAY[]::text[];used_docs text[]:=ARRAY[]::text[];
 names jsonb;name_map jsonb:='{}'::jsonb;entry_map jsonb:='{}'::jsonb;version_map jsonb:='{}'::jsonb;entry_results jsonb:='[]'::jsonb;version_results jsonb:='[]'::jsonb;
 oid uuid;ovid uuid;old_head uuid;nid uuid;prior_old uuid;idx integer;entry_count integer;version_count integer:=0;binding_count integer:=0;
 nm text;meta jsonb;t timestamptz;created timestamptz;updated timestamptz;stamp timestamptz;last_stamp timestamptz;old_rows jsonb;rows jsonb;slots text[];expected text[];
 old_target uuid;old_version uuid;old_capture uuid;new_target uuid;new_version uuid;new_capture uuid;mode text;slot text;e kessho_studio_journey_v3.entries%ROWTYPE;v kessho_studio_journey_v3.versions%ROWTYPE;
BEGIN
 IF NOT public.kessho_studio_full_archive_ready_v3() OR current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Full Studio archive capability and READ COMMITTED required';END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['operationId','snapshot','nodes','nameOverrides','journeyNameOverrides'],ARRAY['operationId','snapshot','nodes','nameOverrides','journeyNameOverrides']);
 IF octet_length(request::text)>67108864 THEN RAISE EXCEPTION 'Full Studio archive too large for atomic import; no partial import';END IF;
 op:=(request->>'operationId')::uuid;pin:=kessho_studio_v3.request_fingerprint('full-library-import',request);prior:=kessho_studio_journey_v3.existing_receipt(u,op,'full-import',pin);IF prior IS NOT NULL THEN RETURN prior;END IF;
 snapshot:=request->'snapshot';g:=snapshot->'graph';j:=snapshot->'journeys';names:=request->'journeyNameOverrides';
 PERFORM kessho_studio_v3.require_keys(snapshot,ARRAY['format','snapshotAt','graph','journeys','fingerprint'],ARRAY['format','snapshotAt','graph','journeys','fingerprint']);
 IF snapshot->>'format' IS DISTINCT FROM 'kessho-full-studio-library-snapshot-v1' OR jsonb_typeof(snapshot->'snapshotAt') IS DISTINCT FROM 'string' OR snapshot->>'fingerprint' IS DISTINCT FROM kessho_studio_v3.request_fingerprint('full-library-snapshot',snapshot-'fingerprint') THEN RAISE EXCEPTION 'Full Studio archive fingerprint/format invalid';END IF;
 PERFORM kessho_studio_v3.require_keys(j,ARRAY['entries','versions','documents','bindings'],ARRAY['entries','versions','documents','bindings']);
 IF jsonb_typeof(j->'entries') IS DISTINCT FROM 'array' OR jsonb_typeof(j->'versions') IS DISTINCT FROM 'array' OR jsonb_typeof(j->'documents') IS DISTINCT FROM 'array' OR jsonb_typeof(j->'bindings') IS DISTINCT FROM 'array' OR jsonb_typeof(names) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Full Studio Journey arrays invalid';END IF;
 entry_count:=jsonb_array_length(j->'entries');
 IF entry_count>1000 OR jsonb_array_length(j->'versions')>10000 OR jsonb_array_length(j->'documents')>10000 OR jsonb_array_length(j->'bindings')>40000 OR jsonb_array_length(names)>entry_count THEN RAISE EXCEPTION 'Full Studio Journey archive outside atomic count bounds';END IF;
 -- The graph import is part of this same outer transaction. A later Journey
 -- failure rolls back every graph row and internal graph operation receipt.
 PERFORM kessho_studio_v3.require_keys(g,ARRAY['format','snapshotAt','entries','versions','bindings','requiredHashes','witnesses','fingerprint'],ARRAY['format','snapshotAt','entries','versions','bindings','requiredHashes','witnesses','fingerprint']);
 IF jsonb_typeof(g->'entries') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Full Studio graph entries invalid';END IF;
 IF jsonb_array_length(g->'entries')=0 THEN
  IF g->>'format' IS DISTINCT FROM 'kessho-library-snapshot-v3' OR g->>'fingerprint' IS DISTINCT FROM kessho_studio_v3.request_fingerprint('library-snapshot',g-'fingerprint') OR g->'versions' IS DISTINCT FROM '[]'::jsonb OR g->'bindings' IS DISTINCT FROM '[]'::jsonb OR g->'requiredHashes' IS DISTINCT FROM '[]'::jsonb OR g->'witnesses' IS DISTINCT FROM '[]'::jsonb OR request->'nodes' IS DISTINCT FROM '[]'::jsonb OR request->'nameOverrides' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Full Studio empty graph snapshot invalid';END IF;
  g_receipt:=jsonb_build_object('operationId',NULL,'entryMap','[]'::jsonb,'versionMap','[]'::jsonb,'entryCount',0,'versionCount',0,'definitionCount',0);
 ELSE
  g_receipt:=public.kessho_import_studio_library_v3(jsonb_build_object('operationId',pg_catalog.gen_random_uuid(),'snapshot',g,'nodes',request->'nodes','nameOverrides',request->'nameOverrides'));
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(g_receipt->'entryMap') LOOP graph_entry_map:=graph_entry_map||jsonb_build_object(item->>'originalEntryId',item->>'entryId');END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(g_receipt->'versionMap') LOOP graph_version_map:=graph_version_map||jsonb_build_object(item->>'originalVersionId',item->>'versionId');END LOOP;

 FOR item IN SELECT value FROM jsonb_array_elements(names) LOOP
  PERFORM kessho_studio_v3.require_keys(item,ARRAY['entryId','name'],ARRAY['entryId','name']);
  oid:=(item->>'entryId')::uuid;
  IF oid IS NULL OR name_map?oid::text OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR length(btrim(item->>'name')) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Full Studio Journey name override invalid';END IF;
  name_map:=name_map||jsonb_build_object(oid::text,item->>'name');
 END LOOP;
 FOR d IN SELECT value FROM jsonb_array_elements(j->'documents') LOOP
  PERFORM kessho_studio_v3.require_keys(d,ARRAY['hash','encoded'],ARRAY['hash','encoded']);doc:=d->>'hash';encoded:=d->>'encoded';
  IF jsonb_typeof(d->'hash') IS DISTINCT FROM 'string' OR jsonb_typeof(d->'encoded') IS DISTINCT FROM 'string' OR doc IS DISTINCT FROM kessho_studio_v3.definition_hash(encoded) OR doc=ANY(provided_docs) THEN RAISE EXCEPTION 'Full Studio Journey document bytes/hash invalid';END IF;
  PERFORM kessho_studio_journey_v3.validate_document(encoded);
  INSERT INTO kessho_studio_journey_v3.documents VALUES(u,doc,encoded) ON CONFLICT(owner_id,document_hash) DO NOTHING;
  SELECT x.encoded INTO stored FROM kessho_studio_journey_v3.documents x WHERE x.owner_id=u AND x.document_hash=doc;
  IF stored IS DISTINCT FROM encoded THEN RAISE EXCEPTION 'Full Studio Journey exact document conflict';END IF;
  provided_docs:=array_append(provided_docs,doc);
 END LOOP;
 FOR oe IN SELECT value FROM jsonb_array_elements(j->'entries') LOOP
  PERFORM kessho_studio_v3.require_keys(oe,ARRAY['entryId','level','scope','name','metadata','headVersionId','headRevision','editToken','trashedAt','createdAt','updatedAt','visibility'],ARRAY['entryId','level','scope','name','metadata','headVersionId','headRevision','editToken','trashedAt','createdAt','updatedAt','visibility']);
  oid:=(oe->>'entryId')::uuid;old_head:=(oe->>'headVersionId')::uuid;nm:=COALESCE(name_map->>oid::text,oe->>'name');meta:=oe->'metadata';created:=(oe->>'createdAt')::timestamptz;updated:=(oe->>'updatedAt')::timestamptz;t:=(oe->>'trashedAt')::timestamptz;
  IF oid IS NULL OR entry_map?oid::text OR old_head IS NULL OR (oe->>'headRevision')::int<1 OR oe->>'level' IS DISTINCT FROM '5' OR oe->>'scope' IS DISTINCT FROM 'journey' OR oe->>'visibility' IS DISTINCT FROM 'private' OR jsonb_typeof(oe->'name') IS DISTINCT FROM 'string' OR length(btrim(nm)) NOT BETWEEN 1 AND 200 OR created IS NULL OR updated IS NULL OR updated<created OR (t IS NOT NULL AND (t<created OR t>updated)) THEN RAISE EXCEPTION 'Full Studio Journey archived entry invalid';END IF;
  PERFORM kessho_studio_v3.validate_metadata(meta);
  INSERT INTO kessho_studio_journey_v3.entries(owner_id,name,metadata,created_at,updated_at,trashed_at) VALUES(u,nm,meta,created,created,t) RETURNING entry_id INTO nid;
  entry_map:=entry_map||jsonb_build_object(oid::text,nid);entry_results:=entry_results||jsonb_build_array(jsonb_build_object('originalEntryId',oid,'entryId',nid));
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(name_map) k WHERE NOT(entry_map?k)) THEN RAISE EXCEPTION 'Full Studio Journey name override target unavailable';END IF;
 FOR oe IN SELECT value FROM jsonb_array_elements(j->'entries') LOOP
  oid:=(oe->>'entryId')::uuid;nid:=(entry_map->>oid::text)::uuid;old_head:=(oe->>'headVersionId')::uuid;updated:=(oe->>'updatedAt')::timestamptz;last_stamp:=(oe->>'createdAt')::timestamptz;idx:=0;prior_old:=NULL;
  FOR ov IN SELECT z.value FROM jsonb_array_elements(j->'versions') z WHERE z.value->>'entryId'=oid::text ORDER BY (z.value->>'revision')::int LOOP
   PERFORM kessho_studio_v3.require_keys(ov,ARRAY['entryId','versionId','revision','parentVersionId','documentHash','bindingFingerprint','note','createdAt'],ARRAY['entryId','versionId','revision','parentVersionId','documentHash','bindingFingerprint','note','createdAt']);
   idx:=idx+1;ovid:=(ov->>'versionId')::uuid;doc:=ov->>'documentHash';stamp:=(ov->>'createdAt')::timestamptz;
   IF ovid IS NULL OR version_map?ovid::text OR (ov->>'parentVersionId')::uuid IS DISTINCT FROM prior_old OR (ov->>'revision')::int IS DISTINCT FROM idx OR COALESCE(doc,'')!~'^[0-9a-f]{64}$' OR NOT doc=ANY(provided_docs) OR jsonb_typeof(ov->'note') IS DISTINCT FROM 'string' OR stamp IS NULL OR stamp<last_stamp OR stamp>updated THEN RAISE EXCEPTION 'Full Studio Journey version lineage invalid';END IF;
   IF NOT doc=ANY(used_docs) THEN used_docs:=array_append(used_docs,doc);END IF;
   SELECT x.encoded INTO stored FROM kessho_studio_journey_v3.documents x WHERE x.owner_id=u AND x.document_hash=doc;
   doc_valid:=kessho_studio_journey_v3.validate_document(stored);expected:=ARRAY(SELECT value FROM jsonb_array_elements_text(doc_valid->'slots') ORDER BY value);slots:=ARRAY[]::text[];rows:='[]'::jsonb;old_rows:='[]'::jsonb;
   FOR b IN SELECT z.value FROM jsonb_array_elements(j->'bindings') z WHERE z.value->>'journeyVersionId'=ovid::text ORDER BY z.value->>'slot' LOOP
    PERFORM kessho_studio_v3.require_keys(b,ARRAY['journeyVersionId','slot','mode','entryId','versionId','capturedVersionId','capturedRootHash'],ARRAY['journeyVersionId','slot','mode','entryId','versionId','capturedVersionId','capturedRootHash']);
    slot:=b->>'slot';mode:=b->>'mode';old_target:=(b->>'entryId')::uuid;old_version:=(b->>'versionId')::uuid;old_capture:=(b->>'capturedVersionId')::uuid;
    new_target:=(graph_entry_map->>old_target::text)::uuid;new_version:=(graph_version_map->>old_version::text)::uuid;new_capture:=(graph_version_map->>old_capture::text)::uuid;
    IF slot IS NULL OR NOT(slot=ANY(expected)) OR slot=ANY(slots) OR new_target IS NULL OR new_capture IS NULL OR COALESCE(mode,'') NOT IN ('pinned','followLatest') OR (mode='pinned' AND (new_version IS NULL OR old_version IS DISTINCT FROM old_capture)) OR (mode='followLatest' AND old_version IS NOT NULL) OR COALESCE(b->>'capturedRootHash','')!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Full Studio Journey binding remap invalid';END IF;
    slots:=array_append(slots,slot);old_rows:=old_rows||jsonb_build_array(b-'journeyVersionId');rows:=rows||jsonb_build_array(jsonb_build_object('slot',slot,'mode',mode,'entryId',new_target,'versionId',new_version,'capturedVersionId',new_capture,'capturedRootHash',b->>'capturedRootHash'));
    binding_count:=binding_count+1;
   END LOOP;
   IF slots IS DISTINCT FROM expected OR kessho_studio_v3.request_fingerprint('journey-bindings',old_rows) IS DISTINCT FROM ov->>'bindingFingerprint' THEN RAISE EXCEPTION 'Full Studio Journey archived binding closure/fingerprint invalid';END IF;
   SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=nid;
   v:=kessho_studio_journey_v3.append_version(e,doc,rows,ov->>'note',e.name,e.metadata,e.trashed_at,stamp);
   version_map:=version_map||jsonb_build_object(ovid::text,v.version_id);version_results:=version_results||jsonb_build_array(jsonb_build_object('originalVersionId',ovid,'versionId',v.version_id));
   prior_old:=ovid;last_stamp:=stamp;version_count:=version_count+1;
  END LOOP;
  IF idx IS DISTINCT FROM (oe->>'headRevision')::int OR prior_old IS DISTINCT FROM old_head THEN RAISE EXCEPTION 'Full Studio Journey incomplete retained history';END IF;
  UPDATE kessho_studio_journey_v3.entries SET edit_token=pg_catalog.gen_random_uuid(),updated_at=updated WHERE owner_id=u AND entry_id=nid;
 END LOOP;
 IF version_count<>jsonb_array_length(j->'versions') OR binding_count<>jsonb_array_length(j->'bindings') OR ARRAY(SELECT h FROM unnest(provided_docs) h ORDER BY h) IS DISTINCT FROM ARRAY(SELECT h FROM unnest(used_docs) h ORDER BY h) THEN RAISE EXCEPTION 'Full Studio Journey unbound version/binding/body';END IF;
 IF EXISTS(SELECT 1 FROM kessho_studio_journey_v3.entries je JOIN kessho_studio_journey_v3.bindings b ON b.owner_id=je.owner_id AND b.version_id=je.head_version_id JOIN kessho_studio_v3.entries se ON se.owner_id=b.owner_id AND se.entry_id=b.target_entry_id WHERE je.owner_id=u AND je.trashed_at IS NULL AND se.trashed_at IS NOT NULL AND b.mode='followLatest' AND EXISTS(SELECT 1 FROM jsonb_each_text(entry_map) m WHERE m.value=je.entry_id::text)) THEN RAISE EXCEPTION 'Full Studio imported active Journey follows trashed scene';END IF;
 res:=jsonb_build_object('operationId',op,'graph',g_receipt,'journeyEntryMap',entry_results,'journeyVersionMap',version_results,'journeyEntryCount',entry_count,'journeyVersionCount',version_count,'journeyDocumentCount',cardinality(provided_docs));
 INSERT INTO kessho_studio_journey_v3.operation_receipts(owner_id,operation_id,request_hash,action,result) VALUES(u,op,pin,'full-import',res);
 RETURN res;
END;
$fn$;
CREATE FUNCTION public.kessho_get_studio_full_storage_stats_v3() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();g jsonb;bytes bigint;n bigint;
BEGIN
 IF NOT public.kessho_studio_full_archive_ready_v3() THEN RAISE EXCEPTION 'Full Studio archive capability unavailable';END IF;
 g:=public.kessho_get_studio_storage_stats_v3();
 SELECT COALESCE(sum(octet_length(d.encoded)),0),count(*) INTO bytes,n FROM kessho_studio_journey_v3.documents d WHERE d.owner_id=u AND EXISTS(SELECT 1 FROM kessho_studio_journey_v3.versions v WHERE v.owner_id=u AND v.document_hash=d.document_hash);
 RETURN jsonb_build_object('graphBytes',(g->>'bytes')::bigint,'graphCount',(g->>'count')::bigint,'journeyBytes',bytes,'journeyCount',n,'bytes',(g->>'bytes')::bigint+bytes,'count',(g->>'count')::bigint+n);
END;
$fn$;
CREATE OR REPLACE FUNCTION public.kessho_studio_archive_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_graph_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_graph_ready_v3()') AND pg_catalog.md5(p.prosrc)='556061dbe04d976d0725546f48755bae' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.kessho_get_studio_library_snapshot_v3()','bb69385c51efb0a8b4a55011c998d022',true,true),
('kessho_studio_v3.graph_snapshot()','c4690aa9b0b85f32aefe32019aef8e00',false,false),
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
CREATE OR REPLACE FUNCTION public.kessho_studio_convenience_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_archive_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_archive_ready_v3()') AND pg_catalog.md5(p.prosrc)='b1ac561bb37fa71490d0d7220d82847b' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.kessho_get_studio_storage_stats_v3()','e4899ca5842f86f55cc1043630b1f73a'),
('public.kessho_lookup_studio_entry_v3(smallint,text,text)','aac435bfd380149818381614aa1c8d68')) f(sig,body)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),false);
$ready$;
CREATE OR REPLACE FUNCTION public.kessho_studio_migration_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_convenience_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_convenience_ready_v3()') AND pg_catalog.md5(p.prosrc)='5660c8464a0f9698b726c2987f95b69f' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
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
CREATE OR REPLACE FUNCTION public.kessho_studio_journey_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_migration_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_migration_ready_v3()') AND pg_catalog.md5(p.prosrc)='87b50e85857771197c3b130010d7593e' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('kessho_studio_journey_v3.entry_guard()','7253e50406de2f728aadba8846891f65',false,false),
('kessho_studio_journey_v3.guard_scene_trash()','2e93b5f27f2b69c86ffec8ed9dfe57fa',true,false),
('kessho_studio_journey_v3.validate_document(text)','0d827ac36ba5d932dd2896f43c92f845',false,false),
('kessho_studio_journey_v3.entry_json(kessho_studio_journey_v3.entries)','84bb583a2c21aa611bac959ff389e36d',false,false),
('kessho_studio_journey_v3.version_json(kessho_studio_journey_v3.versions)','99fe2220bf7c27d615a719e724e863d5',false,false),
('kessho_studio_journey_v3.binding_rows(uuid,uuid)','e3cea9364d9906666863f1a51bd9a2ec',false,false),
('kessho_studio_journey_v3.existing_receipt(uuid,uuid,text,text)','09097b7f6629d047bcfcf64013200666',false,false),
('kessho_studio_journey_v3.capture_bindings(uuid,jsonb,jsonb)','4e44022022c51b65bb2a8159a4c0f3d6',false,false),
('kessho_studio_journey_v3.append_version(kessho_studio_journey_v3.entries,text,jsonb,text,text,jsonb,timestamptz,timestamptz)','bf71a493039f1b7d2b4dcaaa59287256',false,false),
('public.kessho_save_studio_journey_v3(jsonb)','3e230a62317076321ff516a987bc7e66',true,true),
('public.kessho_get_studio_journey_v3(uuid,uuid)','797b03a8886a3a031e76e9609523d2e1',true,true),
('public.kessho_resolve_studio_journey_session_v3(uuid,uuid)','d5d14f2cb5cbf89966fdb757d3c1f197',true,true),
('public.kessho_list_studio_journeys_v3(uuid,boolean,integer)','8f7a15c6f39ff87e5066c449862a2840',true,true),
('public.kessho_lookup_studio_journey_v3(text)','4bbbc5194ee92ea8ca0df18250aef9e9',true,true),
('public.kessho_list_studio_journey_history_v3(uuid,integer,integer)','e973159ac97590b4cfc2a03ae51bd6cf',true,true),
('public.kessho_mutate_studio_journey_v3(jsonb)','14f81c594d4adee5c08e4543961410f5',true,true),
('public.kessho_pin_journey_targets_and_trash_scene_v3(jsonb)','ef120b4c3931cd0cafb38d0fda0fb34e',true,true),
('public.kessho_get_studio_scene_journey_usage_v3(uuid)','8f5dcc1639522bfdb7ca7254c8e12d2d',true,true)) f(sig,body,definer,api)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR p.prosecdef<>f.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')<>f.api
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 AND (SELECT count(*)=10 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_journey_v3' AND NOT t.tgisinternal)
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('kessho_studio_journey_v3.documents','v3_journey_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_journey_v3.documents','v3_journey_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_journey_v3.entries','v3_journey_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_journey_v3.entries','v3_journey_guard_update','kessho_studio_journey_v3.entry_guard()',19),
('kessho_studio_journey_v3.versions','v3_journey_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_journey_v3.versions','v3_journey_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_journey_v3.bindings','v3_journey_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_journey_v3.bindings','v3_journey_guard_update','kessho_studio_v3.deny_mutation()',19),
('kessho_studio_journey_v3.operation_receipts','v3_journey_forbid_delete','kessho_studio_v3.deny_delete()',42),
('kessho_studio_journey_v3.operation_receipts','v3_journey_guard_update','kessho_studio_v3.deny_mutation()',19)) r(tab,name,fn,typ)
 LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(r.tab) AND t.tgname=r.name
 WHERE t.oid IS NULL OR t.tgenabled<>'A' OR t.tgtype<>r.typ OR t.tgfoid<>pg_catalog.to_regprocedure(r.fn) OR t.tgisinternal OR t.tgqual IS NOT NULL OR t.tgnargs<>0 OR t.tgattr::text<>'')
 AND (SELECT count(*)=5 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_journey_v3' AND c.relkind='r')
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_journey_v3' AND c.relkind='r' AND
  (NOT c.relrowsecurity OR EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid)
   OR EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role) WHERE pg_catalog.has_table_privilege(r.role,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))))
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) r(role) WHERE pg_catalog.has_schema_privilege(r.role,'kessho_studio_journey_v3','USAGE,CREATE')),false);
$ready$;
CREATE FUNCTION public.kessho_studio_full_archive_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_journey_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_journey_ready_v3()') AND pg_catalog.md5(p.prosrc)='1d9eb540e16c7f29d12e0e312e9a8361' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
 AND NOT EXISTS(SELECT 1 FROM (VALUES ('kessho_studio_v3.graph_snapshot()','c4690aa9b0b85f32aefe32019aef8e00',false,false),
('public.kessho_get_studio_library_snapshot_v3()','bb69385c51efb0a8b4a55011c998d022',true,true),
('public.kessho_get_studio_full_library_snapshot_v3()','547bf14f0c902db085e073be3d6d2b56',true,true),
('public.kessho_import_studio_full_library_v3(jsonb)','6d0c63ec482ace1e2a5a37787ffe28b0',true,true),
('public.kessho_get_studio_full_storage_stats_v3()','ade97fa032fcaef25bf26af3f0b9ef33',true,true)) f(sig,body,definer,api)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR p.prosecdef<>f.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')<>f.api
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),false);
$ready$;
REVOKE ALL ON FUNCTION kessho_studio_v3.graph_snapshot() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kessho_get_studio_library_snapshot_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_library_snapshot_v3() TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_get_studio_full_library_snapshot_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_full_library_snapshot_v3() TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_import_studio_full_library_v3(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_import_studio_full_library_v3(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_get_studio_full_storage_stats_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_full_storage_stats_v3() TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_studio_full_archive_ready_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_studio_full_archive_ready_v3() TO anon, authenticated;
DO $verify$
BEGIN IF public.kessho_studio_full_archive_ready_v3() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Full Studio archive readiness failed; rolled back';END IF;END;
$verify$;
COMMIT;
