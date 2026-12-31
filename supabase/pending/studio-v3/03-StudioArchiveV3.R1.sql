-- Additive read-only snapshot and atomic archival restore for the private V3 graph.
-- Never changes V2 rows, old public catalog, account settings, or deployment behavior.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $pre$
BEGIN
 IF public.kessho_studio_graph_ready_v3() IS DISTINCT FROM TRUE OR pg_catalog.to_regprocedure('public.kessho_studio_archive_ready_v3()') IS NOT NULL THEN
  RAISE EXCEPTION 'Verified V3 graph and no previous archive install required';
 END IF;
END;
$pre$;

CREATE FUNCTION public.kessho_get_studio_library_snapshot_v3() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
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

-- Same exact validation and child-first insertion as graph save. Only the enclosing
-- atomic archive transaction may call this internal function; no public grant.
CREATE FUNCTION kessho_studio_v3.import_definitions(u uuid,nodes jsonb) RETURNS text[]
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE node jsonb;doc jsonb;dep jsonb;asset jsonb;n text;encoded text;
 d kessho_studio_v3.definitions%ROWTYPE;ch kessho_studio_v3.definitions%ROWTYPE;
 ord integer;inserted integer;supplied text[]:=ARRAY[]::text[];
BEGIN
 IF pg_catalog.jsonb_typeof(nodes) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(nodes)>10000 THEN RAISE EXCEPTION 'V3 archive definition count outside atomic bounds'; END IF;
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

 RETURN supplied;
END;
$fn$;

CREATE FUNCTION public.kessho_import_studio_library_v3(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();op uuid;pin text;prior jsonb;snapshot jsonb;nodes jsonb;overrides jsonb;
 original_entry jsonb;original_version jsonb;binding jsonb;witness jsonb;override_row jsonb;x jsonb;
 entry_id_old uuid;version_id_old uuid;new_entry_id uuid;new_version_id uuid;prior_old uuid;
 old_version_parent uuid;source_old uuid;source_entry_old uuid;source_new_id uuid;source_new_entry uuid;
 old_head uuid;head_revision integer;lvl smallint;sc text;nm text;meta jsonb;created timestamptz;updated timestamptz;t timestamptz;v_created timestamptz;last_created timestamptz;
 entry_map jsonb:='{}'::jsonb;version_map jsonb:='{}'::jsonb;entry_results jsonb:='[]'::jsonb;version_results jsonb:='[]'::jsonb;name_map jsonb:='{}'::jsonb;
 root text;effective text;mode text;slots text[];supplied text[];hashes text[];actual_hashes text[];witness_hashes text[]:=ARRAY[]::text[];
 anchor_entry uuid;idx integer;entry_count integer;version_count integer:=0;result jsonb;current_version kessho_studio_v3.versions%ROWTYPE;source_version kessho_studio_v3.versions%ROWTYPE;effective_def kessho_studio_v3.definitions%ROWTYPE;
BEGIN
 IF NOT public.kessho_studio_archive_ready_v3() THEN RAISE EXCEPTION 'V3 archive capability unavailable'; END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['operationId','snapshot','nodes','nameOverrides'],ARRAY['operationId','snapshot','nodes','nameOverrides']);
 IF octet_length(request::text)>67108864 THEN RAISE EXCEPTION 'V3 archive too large for atomic import; no partial import'; END IF;
 op:=(request->>'operationId')::uuid;pin:=kessho_studio_v3.request_fingerprint('import',request);prior:=kessho_studio_v3.existing_receipt(u,op,'import',pin);IF prior IS NOT NULL THEN RETURN prior;END IF;
 snapshot:=request->'snapshot';nodes:=request->'nodes';overrides:=request->'nameOverrides';
 PERFORM kessho_studio_v3.require_keys(snapshot,ARRAY['format','snapshotAt','entries','versions','bindings','requiredHashes','witnesses','fingerprint'],ARRAY['format','snapshotAt','entries','versions','bindings','requiredHashes','witnesses','fingerprint']);
 IF snapshot->>'format' IS DISTINCT FROM 'kessho-library-snapshot-v3' OR pg_catalog.jsonb_typeof(snapshot->'snapshotAt') IS DISTINCT FROM 'string' OR snapshot->>'fingerprint' IS DISTINCT FROM kessho_studio_v3.request_fingerprint('library-snapshot',snapshot-'fingerprint') THEN RAISE EXCEPTION 'V3 archive snapshot fingerprint or format invalid'; END IF;
 IF pg_catalog.jsonb_typeof(snapshot->'entries') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(snapshot->'versions') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(snapshot->'bindings') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(snapshot->'requiredHashes') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(snapshot->'witnesses') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(overrides) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'V3 archive arrays invalid'; END IF;
 entry_count:=pg_catalog.jsonb_array_length(snapshot->'entries');
 IF entry_count NOT BETWEEN 1 AND 1000 OR pg_catalog.jsonb_array_length(snapshot->'versions') NOT BETWEEN 1 AND 10000 OR pg_catalog.jsonb_array_length(snapshot->'bindings')>50000 OR pg_catalog.jsonb_array_length(snapshot->'requiredHashes')>10000 OR pg_catalog.jsonb_array_length(overrides)>entry_count THEN RAISE EXCEPTION 'V3 archive count outside atomic bounds; no partial import'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(snapshot->'requiredHashes') z WHERE pg_catalog.jsonb_typeof(z)<>'string' OR COALESCE(z#>>'{}','')!~'^[0-9a-f]{64}$') THEN RAISE EXCEPTION 'V3 invalid archive body hash'; END IF;
 hashes:=ARRAY(SELECT value FROM pg_catalog.jsonb_array_elements_text(snapshot->'requiredHashes') ORDER BY value);
 IF cardinality(hashes)<>(SELECT count(DISTINCT h) FROM unnest(hashes) h) THEN RAISE EXCEPTION 'V3 duplicate archive hash'; END IF;
 FOR override_row IN SELECT value FROM pg_catalog.jsonb_array_elements(overrides) LOOP
  PERFORM kessho_studio_v3.require_keys(override_row,ARRAY['entryId','name'],ARRAY['entryId','name']);
  entry_id_old:=(override_row->>'entryId')::uuid;
  IF entry_id_old IS NULL OR name_map?entry_id_old::text OR pg_catalog.jsonb_typeof(override_row->'name') IS DISTINCT FROM 'string' OR length(btrim(override_row->>'name')) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'V3 invalid archive name override'; END IF;
  name_map:=name_map||jsonb_build_object(entry_id_old::text,override_row->>'name');
 END LOOP;
 supplied:=kessho_studio_v3.import_definitions(u,nodes);
 IF ARRAY(SELECT h FROM unnest(supplied) h ORDER BY h) IS DISTINCT FROM hashes THEN RAISE EXCEPTION 'V3 archive body closure incomplete or unexpected'; END IF;
 -- All destination IDs are generated server-side; source archive IDs can never target an existing entry.
 FOR original_entry IN SELECT value FROM pg_catalog.jsonb_array_elements(snapshot->'entries') LOOP
  PERFORM kessho_studio_v3.require_keys(original_entry,ARRAY['entryId','level','scope','name','metadata','headVersionId','headRevision','editToken','trashedAt','createdAt','updatedAt','visibility'],ARRAY['entryId','level','scope','name','metadata','headVersionId','headRevision','editToken','trashedAt','createdAt','updatedAt','visibility']);
  entry_id_old:=(original_entry->>'entryId')::uuid;old_head:=(original_entry->>'headVersionId')::uuid;head_revision:=(original_entry->>'headRevision')::int;lvl:=(original_entry->>'level')::smallint;sc:=original_entry->>'scope';
  nm:=COALESCE(name_map->>entry_id_old::text,original_entry->>'name');meta:=original_entry->'metadata';created:=(original_entry->>'createdAt')::timestamptz;updated:=(original_entry->>'updatedAt')::timestamptz;t:=(original_entry->>'trashedAt')::timestamptz;
  IF entry_id_old IS NULL OR entry_map?entry_id_old::text OR old_head IS NULL OR head_revision IS NULL OR head_revision<1 OR lvl IS NULL OR sc IS NULL OR original_entry->>'visibility' IS DISTINCT FROM 'private' OR pg_catalog.jsonb_typeof(original_entry->'name') IS DISTINCT FROM 'string' OR length(btrim(nm)) NOT BETWEEN 1 AND 200 OR created IS NULL OR updated IS NULL OR updated<created OR (t IS NOT NULL AND (t<created OR t>updated)) THEN RAISE EXCEPTION 'V3 invalid archived entry identity or chronology'; END IF;
  PERFORM kessho_studio_v3.validate_metadata(meta);
  INSERT INTO kessho_studio_v3.entries(owner_id,level,scope,name,metadata,created_at,updated_at,trashed_at)
   VALUES(u,lvl,sc,nm,meta,created,created,t) RETURNING entry_id INTO new_entry_id;
  IF anchor_entry IS NULL THEN anchor_entry:=new_entry_id;END IF;
  entry_map:=entry_map||jsonb_build_object(entry_id_old::text,new_entry_id);entry_results:=entry_results||jsonb_build_array(jsonb_build_object('originalEntryId',entry_id_old,'entryId',new_entry_id));
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_object_keys(name_map) k WHERE NOT(entry_map?k)) THEN RAISE EXCEPTION 'V3 archive name override target unavailable'; END IF;
 -- Republish each immutable version in chronological entry order, preserving dates and note.
 FOR original_entry IN SELECT value FROM pg_catalog.jsonb_array_elements(snapshot->'entries') LOOP
  entry_id_old:=(original_entry->>'entryId')::uuid;new_entry_id:=(entry_map->>entry_id_old::text)::uuid;old_head:=(original_entry->>'headVersionId')::uuid;head_revision:=(original_entry->>'headRevision')::int;lvl:=(original_entry->>'level')::smallint;sc:=original_entry->>'scope';created:=(original_entry->>'createdAt')::timestamptz;updated:=(original_entry->>'updatedAt')::timestamptz;
  idx:=0;prior_old:=NULL;last_created:=created;
  FOR original_version IN SELECT val.value FROM pg_catalog.jsonb_array_elements(snapshot->'versions') val WHERE val.value->>'entryId'=entry_id_old::text ORDER BY (val.value->>'revision')::int LOOP
   PERFORM kessho_studio_v3.require_keys(original_version,ARRAY['entryId','versionId','revision','parentVersionId','rootHash','level','scope','note','createdAt'],ARRAY['entryId','versionId','revision','parentVersionId','rootHash','level','scope','note','createdAt']);
   idx:=idx+1;version_id_old:=(original_version->>'versionId')::uuid;old_version_parent:=(original_version->>'parentVersionId')::uuid;root:=original_version->>'rootHash';v_created:=(original_version->>'createdAt')::timestamptz;
   IF version_id_old IS NULL OR version_map?version_id_old::text OR old_version_parent IS DISTINCT FROM prior_old OR (original_version->>'revision')::int IS DISTINCT FROM idx OR (original_version->>'level')::smallint IS DISTINCT FROM lvl OR original_version->>'scope' IS DISTINCT FROM sc OR COALESCE(root,'')!~'^[0-9a-f]{64}$' OR pg_catalog.jsonb_typeof(original_version->'note') IS DISTINCT FROM 'string' OR v_created IS NULL OR v_created<last_created OR v_created>updated THEN RAISE EXCEPTION 'V3 archive version ancestry/content/chronology invalid'; END IF;
   IF NOT root=ANY(hashes) OR (SELECT count(*) FROM kessho_studio_v3.closure(u,root))>256 OR (SELECT COALESCE(sum(octet_length(d.encoded)),0) FROM kessho_studio_v3.definitions d JOIN kessho_studio_v3.closure(u,root) c ON c.hash=d.definition_hash WHERE d.owner_id=u)>4194304 THEN RAISE EXCEPTION 'V3 archive root or graph bounds invalid'; END IF;
   INSERT INTO kessho_studio_v3.versions(owner_id,entry_id,revision,parent_version_id,level,scope,root_hash,note,created_at)
    VALUES(u,new_entry_id,idx,(version_map->>prior_old::text)::uuid,lvl,sc,root,original_version->>'note',v_created) RETURNING version_id INTO new_version_id;
   version_map:=version_map||jsonb_build_object(version_id_old::text,new_version_id);version_results:=version_results||jsonb_build_array(jsonb_build_object('originalVersionId',version_id_old,'versionId',new_version_id));
   UPDATE kessho_studio_v3.entries SET head_version_id=new_version_id,head_revision=idx,edit_token=pg_catalog.gen_random_uuid(),updated_at=v_created WHERE owner_id=u AND entry_id=new_entry_id;
   prior_old:=version_id_old;last_created:=v_created;version_count:=version_count+1;
  END LOOP;
  IF idx IS DISTINCT FROM head_revision OR prior_old IS DISTINCT FROM old_head THEN RAISE EXCEPTION 'V3 incomplete archival entry history'; END IF;
  UPDATE kessho_studio_v3.entries SET edit_token=pg_catalog.gen_random_uuid(),updated_at=updated WHERE owner_id=u AND entry_id=new_entry_id;
 END LOOP;
 IF version_count<>pg_catalog.jsonb_array_length(snapshot->'versions') THEN RAISE EXCEPTION 'V3 unbound archive version'; END IF;
 WITH RECURSIVE reachable(h) AS (
  SELECT root_hash FROM kessho_studio_v3.versions v WHERE v.owner_id=u AND EXISTS(SELECT 1 FROM pg_catalog.jsonb_each_text(version_map) m WHERE m.value=v.version_id::text)
  UNION SELECT e.child_hash FROM reachable r JOIN kessho_studio_v3.definition_edges e ON e.owner_id=u AND e.parent_hash=r.h
 ) SELECT array_agg(h ORDER BY h) INTO actual_hashes FROM reachable;
 IF actual_hashes IS DISTINCT FROM hashes THEN RAISE EXCEPTION 'V3 archive definitions do not equal full retained graph closure'; END IF;
 -- Provenance references are remapped only after every version has been inserted.
 FOR binding IN SELECT value FROM pg_catalog.jsonb_array_elements(snapshot->'bindings') LOOP
  PERFORM kessho_studio_v3.require_keys(binding,ARRAY['versionId','path','sourceEntryId','sourceVersionId','sourceHash','effectiveHash','mode','sourceName'],ARRAY['versionId','path','sourceEntryId','sourceVersionId','sourceHash','effectiveHash','mode','sourceName']);
  version_id_old:=(binding->>'versionId')::uuid;source_old:=(binding->>'sourceVersionId')::uuid;source_entry_old:=(binding->>'sourceEntryId')::uuid;new_version_id:=(version_map->>version_id_old::text)::uuid;source_new_id:=(version_map->>source_old::text)::uuid;source_new_entry:=(entry_map->>source_entry_old::text)::uuid;mode:=binding->>'mode';
  IF new_version_id IS NULL OR source_new_id IS NULL OR source_new_entry IS NULL OR pg_catalog.jsonb_typeof(binding->'path') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(binding->'path') NOT BETWEEN 1 AND 3 OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(binding->'path') z WHERE pg_catalog.jsonb_typeof(z)<>'string') OR COALESCE(mode,'') NOT IN ('exact','detached') OR pg_catalog.jsonb_typeof(binding->'sourceName') NOT IN ('string','null') THEN RAISE EXCEPTION 'V3 archive provenance invalid'; END IF;
  slots:=ARRAY(SELECT value FROM pg_catalog.jsonb_array_elements_text(binding->'path'));
  SELECT * INTO current_version FROM kessho_studio_v3.versions v WHERE v.owner_id=u AND v.version_id=new_version_id;
  SELECT * INTO source_version FROM kessho_studio_v3.versions v WHERE v.owner_id=u AND v.version_id=source_new_id AND v.entry_id=source_new_entry;
  IF NOT FOUND THEN RAISE EXCEPTION 'V3 archive provenance source unavailable'; END IF;
  effective:=kessho_studio_v3.path_hash(u,current_version.root_hash,slots);
  SELECT * INTO effective_def FROM kessho_studio_v3.definitions d WHERE d.owner_id=u AND d.definition_hash=effective;
  IF NOT FOUND OR binding->>'effectiveHash' IS DISTINCT FROM effective OR binding->>'sourceHash' IS DISTINCT FROM source_version.root_hash OR (source_version.level,source_version.scope) IS DISTINCT FROM (effective_def.level,effective_def.scope) OR (mode='exact' AND effective IS DISTINCT FROM source_version.root_hash) THEN RAISE EXCEPTION 'V3 archive provenance content mismatch'; END IF;
  INSERT INTO kessho_studio_v3.version_bindings VALUES(u,new_version_id,slots,effective,effective_def.level,effective_def.scope,source_new_entry,source_new_id,source_version.root_hash,mode,binding->>'sourceName');
 END LOOP;
 -- Every unique body must have an original-version witness and be reachable there.
 FOR witness IN SELECT value FROM pg_catalog.jsonb_array_elements(snapshot->'witnesses') LOOP
  PERFORM kessho_studio_v3.require_keys(witness,ARRAY['hash','entryId','versionId'],ARRAY['hash','entryId','versionId']);
  root:=witness->>'hash';new_version_id:=(version_map->>(witness->>'versionId')::uuid::text)::uuid;new_entry_id:=(entry_map->>(witness->>'entryId')::uuid::text)::uuid;
  IF COALESCE(root,'')!~'^[0-9a-f]{64}$' OR root=ANY(witness_hashes) OR NOT root=ANY(hashes) OR new_version_id IS NULL OR new_entry_id IS NULL THEN RAISE EXCEPTION 'V3 invalid archive body witness'; END IF;
  SELECT * INTO current_version FROM kessho_studio_v3.versions v WHERE v.owner_id=u AND v.version_id=new_version_id AND v.entry_id=new_entry_id;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM kessho_studio_v3.closure(u,current_version.root_hash) c WHERE c.hash=root) THEN RAISE EXCEPTION 'V3 archive body witness unavailable'; END IF;
  witness_hashes:=array_append(witness_hashes,root);
 END LOOP;
 IF ARRAY(SELECT h FROM unnest(witness_hashes) h ORDER BY h) IS DISTINCT FROM hashes THEN RAISE EXCEPTION 'V3 archive body witness incomplete'; END IF;
 result:=jsonb_build_object('operationId',op,'entryMap',entry_results,'versionMap',version_results,'entryCount',entry_count,'versionCount',version_count,'definitionCount',cardinality(hashes));
 INSERT INTO kessho_studio_v3.operation_receipts(owner_id,operation_id,request_hash,action,entry_id,result) VALUES(u,op,pin,'import',anchor_entry,result);
 RETURN result;
END;
$fn$;

CREATE FUNCTION public.kessho_get_studio_entry_usage_v3(entry_id uuid,after_version_id uuid DEFAULT NULL,limit_count integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();result jsonb;
BEGIN
 IF NOT public.kessho_studio_archive_ready_v3() THEN RAISE EXCEPTION 'V3 archive capability unavailable'; END IF;
 IF limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'V3 invalid usage page'; END IF;
 IF NOT EXISTS(SELECT 1 FROM kessho_studio_v3.entries e WHERE e.owner_id=u AND e.entry_id=kessho_get_studio_entry_usage_v3.entry_id) THEN RAISE EXCEPTION 'V3 entry unavailable'; END IF;
 WITH RECURSIVE ancestry(source_hash,h) AS (
  SELECT v.root_hash,v.root_hash FROM kessho_studio_v3.versions v WHERE v.owner_id=u AND v.entry_id=kessho_get_studio_entry_usage_v3.entry_id
  UNION SELECT a.source_hash,e.parent_hash FROM ancestry a JOIN kessho_studio_v3.definition_edges e ON e.owner_id=u AND e.child_hash=a.h
 ), matched AS (
  SELECT v.version_id FROM kessho_studio_v3.versions v JOIN ancestry a ON a.h=v.root_hash WHERE v.owner_id=u AND v.entry_id<>kessho_get_studio_entry_usage_v3.entry_id
  UNION SELECT b.version_id FROM kessho_studio_v3.version_bindings b WHERE b.owner_id=u AND b.source_entry_id=kessho_get_studio_entry_usage_v3.entry_id
 ), page AS (
  SELECT v.*,e.name,e.head_version_id,e.trashed_at FROM matched m JOIN kessho_studio_v3.versions v ON v.owner_id=u AND v.version_id=m.version_id JOIN kessho_studio_v3.entries e ON e.owner_id=u AND e.entry_id=v.entry_id
  WHERE after_version_id IS NULL OR v.version_id>after_version_id ORDER BY v.version_id LIMIT limit_count
 )
 SELECT COALESCE(jsonb_agg(jsonb_build_object('entryId',p.entry_id,'versionId',p.version_id,'revision',p.revision,'name',p.name,'isHead',p.version_id=p.head_version_id,'trashedAt',p.trashed_at,
  'sharedDefinitionHashes',(SELECT COALESCE(jsonb_agg(DISTINCT a.source_hash ORDER BY a.source_hash),'[]'::jsonb) FROM ancestry a WHERE a.h=p.root_hash),
  'namedBindings',(SELECT COALESCE(jsonb_agg(jsonb_build_object('path',b.path,'sourceVersionId',b.source_version_id,'sourceHash',b.source_hash,'effectiveHash',b.effective_hash,'mode',b.mode) ORDER BY b.path),'[]'::jsonb) FROM kessho_studio_v3.version_bindings b WHERE b.owner_id=u AND b.version_id=p.version_id AND b.source_entry_id=kessho_get_studio_entry_usage_v3.entry_id)) ORDER BY p.version_id),'[]'::jsonb) INTO result FROM page p;
 RETURN result;
END;
$fn$;
CREATE FUNCTION public.kessho_studio_archive_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_graph_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_graph_ready_v3()') AND pg_catalog.md5(p.prosrc)='57a8c9311a6bbd17494c158b8b4a953e' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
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
REVOKE ALL ON FUNCTION public.kessho_get_studio_library_snapshot_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_library_snapshot_v3() TO authenticated;
REVOKE ALL ON FUNCTION kessho_studio_v3.import_definitions(uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kessho_import_studio_library_v3(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_import_studio_library_v3(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_get_studio_entry_usage_v3(uuid,uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_entry_usage_v3(uuid,uuid,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_studio_archive_ready_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_studio_archive_ready_v3() TO anon, authenticated;
DO $verify$
BEGIN IF public.kessho_studio_archive_ready_v3() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'V3 archive readiness failed; transaction rolled back'; END IF;END;
$verify$;
COMMIT;
