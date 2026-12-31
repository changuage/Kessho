-- Additive private exact Journey history, explicit scene pins and session resolution.
-- V2 intentional Journey links and public catalog remain untouched.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $pre$
BEGIN
 IF public.kessho_studio_migration_ready_v3() IS DISTINCT FROM TRUE OR pg_catalog.to_regnamespace('kessho_studio_journey_v3') IS NOT NULL THEN RAISE EXCEPTION 'Verified full V3 graph/migration prerequisite required';END IF;
END;
$pre$;
CREATE SCHEMA kessho_studio_journey_v3;
REVOKE ALL ON SCHEMA kessho_studio_journey_v3 FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE kessho_studio_journey_v3.documents(
 owner_id uuid NOT NULL,document_hash text NOT NULL CHECK(document_hash~'^[0-9a-f]{64}$'),encoded text NOT NULL CHECK(octet_length(encoded) BETWEEN 1 AND 262144),
 PRIMARY KEY(owner_id,document_hash),CHECK(document_hash=kessho_studio_v3.definition_hash(encoded)));
CREATE TABLE kessho_studio_journey_v3.entries(
 owner_id uuid NOT NULL,entry_id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 name_key text GENERATED ALWAYS AS (lower(btrim(name))) STORED,metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(metadata)='object'),
 head_version_id uuid,head_revision integer NOT NULL DEFAULT 0 CHECK(head_revision>=0),edit_token uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
 trashed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,entry_id),CHECK((head_version_id IS NULL)=(head_revision=0)));
CREATE UNIQUE INDEX studio_journey_active_name_idx ON kessho_studio_journey_v3.entries(owner_id,name_key) WHERE trashed_at IS NULL;
CREATE TABLE kessho_studio_journey_v3.versions(
 owner_id uuid NOT NULL,version_id uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),entry_id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),parent_version_id uuid,
 document_hash text NOT NULL,binding_fingerprint text NOT NULL CHECK(binding_fingerprint~'^[0-9a-f]{64}$'),note text NOT NULL DEFAULT '' CHECK(octet_length(note)<=16000),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,version_id),UNIQUE(owner_id,entry_id,version_id),UNIQUE(owner_id,entry_id,revision),UNIQUE(owner_id,entry_id,version_id,revision),
 FOREIGN KEY(owner_id,entry_id) REFERENCES kessho_studio_journey_v3.entries(owner_id,entry_id),
 FOREIGN KEY(owner_id,document_hash) REFERENCES kessho_studio_journey_v3.documents(owner_id,document_hash),
 FOREIGN KEY(owner_id,entry_id,parent_version_id) REFERENCES kessho_studio_journey_v3.versions(owner_id,entry_id,version_id),
 CHECK((revision=1)=(parent_version_id IS NULL)));
ALTER TABLE kessho_studio_journey_v3.entries ADD CONSTRAINT studio_journey_exact_head_fk FOREIGN KEY(owner_id,entry_id,head_version_id,head_revision) REFERENCES kessho_studio_journey_v3.versions(owner_id,entry_id,version_id,revision);
CREATE TABLE kessho_studio_journey_v3.bindings(
 owner_id uuid NOT NULL,version_id uuid NOT NULL,slot text NOT NULL CHECK(slot IN ('node:left','node:top','node:right','node:bottom')),
 mode text NOT NULL CHECK(mode IN ('pinned','followLatest')),target_entry_id uuid NOT NULL,target_version_id uuid,
 captured_version_id uuid NOT NULL,captured_root_hash text NOT NULL,target_level smallint NOT NULL DEFAULT 4 CHECK(target_level=4),target_scope text NOT NULL DEFAULT 'global' CHECK(target_scope='global'),
 PRIMARY KEY(owner_id,version_id,slot),
 FOREIGN KEY(owner_id,version_id) REFERENCES kessho_studio_journey_v3.versions(owner_id,version_id),
 FOREIGN KEY(owner_id,target_entry_id,target_level,target_scope) REFERENCES kessho_studio_v3.entries(owner_id,entry_id,level,scope),
 FOREIGN KEY(owner_id,target_entry_id,captured_version_id,captured_root_hash,target_level,target_scope) REFERENCES kessho_studio_v3.versions(owner_id,entry_id,version_id,root_hash,level,scope),
 CHECK((mode='pinned' AND target_version_id IS NOT NULL AND target_version_id=captured_version_id) OR (mode='followLatest' AND target_version_id IS NULL)));
CREATE INDEX studio_journey_bindings_target_idx ON kessho_studio_journey_v3.bindings(owner_id,target_entry_id,mode);
CREATE TABLE kessho_studio_journey_v3.operation_receipts(
 owner_id uuid NOT NULL,operation_id uuid NOT NULL,request_hash text NOT NULL CHECK(request_hash~'^[0-9a-f]{64}$'),action text NOT NULL,
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,operation_id));

CREATE FUNCTION kessho_studio_journey_v3.entry_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF (NEW.owner_id,NEW.entry_id,NEW.created_at) IS DISTINCT FROM (OLD.owner_id,OLD.entry_id,OLD.created_at) OR NEW.edit_token IS NOT DISTINCT FROM OLD.edit_token OR NEW.updated_at<OLD.updated_at THEN RAISE EXCEPTION 'Journey stable identity or edit-token invariant';END IF;
 IF (NEW.head_version_id,NEW.head_revision) IS DISTINCT FROM (OLD.head_version_id,OLD.head_revision) AND (
  NEW.head_revision<>OLD.head_revision+1 OR NOT EXISTS(SELECT 1 FROM kessho_studio_journey_v3.versions v WHERE v.owner_id=NEW.owner_id AND v.entry_id=NEW.entry_id AND v.version_id=NEW.head_version_id AND v.revision=NEW.head_revision AND v.parent_version_id IS NOT DISTINCT FROM OLD.head_version_id)) THEN RAISE EXCEPTION 'Journey head must append exact ancestry';END IF;
 RETURN NEW;
END;
$fn$;
ALTER TABLE kessho_studio_journey_v3.documents ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_journey_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_journey_v3.documents FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_journey_v3.documents ENABLE ALWAYS TRIGGER v3_journey_forbid_delete;
CREATE TRIGGER v3_journey_guard_update BEFORE UPDATE ON kessho_studio_journey_v3.documents FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_journey_v3.documents ENABLE ALWAYS TRIGGER v3_journey_guard_update;
ALTER TABLE kessho_studio_journey_v3.entries ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_journey_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_journey_v3.entries FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_journey_v3.entries ENABLE ALWAYS TRIGGER v3_journey_forbid_delete;
CREATE TRIGGER v3_journey_guard_update BEFORE UPDATE ON kessho_studio_journey_v3.entries FOR EACH ROW EXECUTE FUNCTION kessho_studio_journey_v3.entry_guard();
ALTER TABLE kessho_studio_journey_v3.entries ENABLE ALWAYS TRIGGER v3_journey_guard_update;
ALTER TABLE kessho_studio_journey_v3.versions ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_journey_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_journey_v3.versions FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_journey_v3.versions ENABLE ALWAYS TRIGGER v3_journey_forbid_delete;
CREATE TRIGGER v3_journey_guard_update BEFORE UPDATE ON kessho_studio_journey_v3.versions FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_journey_v3.versions ENABLE ALWAYS TRIGGER v3_journey_guard_update;
ALTER TABLE kessho_studio_journey_v3.bindings ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_journey_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_journey_v3.bindings FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_journey_v3.bindings ENABLE ALWAYS TRIGGER v3_journey_forbid_delete;
CREATE TRIGGER v3_journey_guard_update BEFORE UPDATE ON kessho_studio_journey_v3.bindings FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_journey_v3.bindings ENABLE ALWAYS TRIGGER v3_journey_guard_update;
ALTER TABLE kessho_studio_journey_v3.operation_receipts ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER v3_journey_forbid_delete BEFORE DELETE OR TRUNCATE ON kessho_studio_journey_v3.operation_receipts FOR EACH STATEMENT EXECUTE FUNCTION kessho_studio_v3.deny_delete();
ALTER TABLE kessho_studio_journey_v3.operation_receipts ENABLE ALWAYS TRIGGER v3_journey_forbid_delete;
CREATE TRIGGER v3_journey_guard_update BEFORE UPDATE ON kessho_studio_journey_v3.operation_receipts FOR EACH ROW EXECUTE FUNCTION kessho_studio_v3.deny_mutation();
ALTER TABLE kessho_studio_journey_v3.operation_receipts ENABLE ALWAYS TRIGGER v3_journey_guard_update;
CREATE FUNCTION kessho_studio_journey_v3.guard_scene_trash() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF OLD.level=4 AND NEW.trashed_at IS DISTINCT FROM OLD.trashed_at THEN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Scene trash/restore requires READ COMMITTED with Journey bindings';END IF;
  IF OLD.trashed_at IS NULL AND NEW.trashed_at IS NOT NULL AND EXISTS(
   SELECT 1 FROM kessho_studio_journey_v3.bindings b JOIN kessho_studio_journey_v3.entries j ON j.owner_id=b.owner_id AND j.head_version_id=b.version_id
   WHERE b.owner_id=OLD.owner_id AND b.target_entry_id=OLD.entry_id AND b.mode='followLatest' AND j.trashed_at IS NULL) THEN
   RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Active Journey follows this scene; pin all live targets atomically or cancel';END IF;
 END IF;
 RETURN NEW;
END;
$fn$;
CREATE TRIGGER z_v3_journey_scene_trash BEFORE UPDATE ON kessho_studio_v3.entries FOR EACH ROW EXECUTE FUNCTION kessho_studio_journey_v3.guard_scene_trash();
ALTER TABLE kessho_studio_v3.entries ENABLE ALWAYS TRIGGER z_v3_journey_scene_trash;

-- Exact authored timing/graph bytes separate from named scene bindings.
CREATE FUNCTION kessho_studio_journey_v3.validate_document(encoded text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE d jsonb;b jsonb;n jsonb;c jsonb;p text;positions text[]:=ARRAY[]::text[];slots text[]:=ARRAY[]::text[];edges text[]:=ARRAY[]::text[];f text;t text;key text;
BEGIN
 IF encoded IS NULL OR octet_length(encoded) NOT BETWEEN 1 AND 262144 THEN RAISE EXCEPTION 'Journey document size invalid';END IF;
 PERFORM kessho_studio_v3.unique_json_keys(encoded::json);
 d:=encoded::jsonb;PERFORM kessho_studio_v3.require_keys(d,ARRAY['format','body'],ARRAY['format','body']);
 IF d->>'format' IS DISTINCT FROM 'kessho-journey-document-v1' THEN RAISE EXCEPTION 'Journey document format unsupported';END IF;
 b:=d->'body';PERFORM kessho_studio_v3.require_keys(b,ARRAY['autoAdvance','loopEnabled','nodes','connections'],ARRAY['autoAdvance','loopEnabled','nodes','connections']);
 IF jsonb_typeof(b->'autoAdvance') IS DISTINCT FROM 'boolean' OR jsonb_typeof(b->'loopEnabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(b->'nodes') IS DISTINCT FROM 'array' OR jsonb_array_length(b->'nodes') NOT BETWEEN 2 AND 5 OR jsonb_typeof(b->'connections') IS DISTINCT FROM 'array' OR jsonb_array_length(b->'connections')>25 THEN RAISE EXCEPTION 'Journey graph bounds invalid';END IF;
 FOR n IN SELECT value FROM jsonb_array_elements(b->'nodes') LOOP
  PERFORM kessho_studio_v3.require_keys(n,ARRAY['position','phraseLength','color'],ARRAY['position','phraseLength','phraseLengthMax','color','slot']);
  p:=n->>'position';
  IF COALESCE(p,'') NOT IN ('left','top','right','bottom','center') OR p=ANY(positions) OR jsonb_typeof(n->'color') IS DISTINCT FROM 'string' OR length(n->>'color') NOT BETWEEN 1 AND 100 OR jsonb_typeof(n->'phraseLength') IS DISTINCT FROM 'number' OR (n->>'phraseLength')::numeric<0 OR (p<>'center' AND (n->>'phraseLength')::numeric<=0) OR (n?'phraseLengthMax' AND (jsonb_typeof(n->'phraseLengthMax') IS DISTINCT FROM 'number' OR (n->>'phraseLengthMax')::numeric<(n->>'phraseLength')::numeric)) THEN RAISE EXCEPTION 'Journey invalid or duplicate node/timing';END IF;
  positions:=array_append(positions,p);
  IF n?'slot' THEN
   IF p='center' OR n->>'slot' IS DISTINCT FROM 'node:'||p THEN RAISE EXCEPTION 'Journey invalid node binding slot';END IF;
   slots:=array_append(slots,n->>'slot');
  END IF;
 END LOOP;
 FOR c IN SELECT value FROM jsonb_array_elements(b->'connections') LOOP
  PERFORM kessho_studio_v3.require_keys(c,ARRAY['fromPosition','toPosition','morphDuration','probability'],ARRAY['fromPosition','toPosition','morphDuration','morphDurationMax','probability']);
  f:=c->>'fromPosition';t:=c->>'toPosition';key:=f||'/'||t;
  IF f IS NULL OR t IS NULL OR NOT(f=ANY(positions)) OR NOT(t=ANY(positions)) OR key=ANY(edges) OR jsonb_typeof(c->'morphDuration') IS DISTINCT FROM 'number' OR (c->>'morphDuration')::numeric<=0 OR jsonb_typeof(c->'probability') IS DISTINCT FROM 'number' OR (c->>'probability')::numeric NOT BETWEEN 0 AND 1 OR (c?'morphDurationMax' AND (jsonb_typeof(c->'morphDurationMax') IS DISTINCT FROM 'number' OR (c->>'morphDurationMax')::numeric<(c->>'morphDuration')::numeric)) THEN RAISE EXCEPTION 'Journey invalid or duplicate connection/timing';END IF;
  edges:=array_append(edges,key);
 END LOOP;
 RETURN jsonb_build_object('document',d,'slots',to_jsonb(slots));
END;
$fn$;
CREATE FUNCTION kessho_studio_journey_v3.entry_json(e kessho_studio_journey_v3.entries) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('entryId',e.entry_id,'level',5,'scope','journey','name',e.name,'metadata',e.metadata,'headVersionId',e.head_version_id,'headRevision',e.head_revision,'editToken',e.edit_token,'trashedAt',e.trashed_at,'createdAt',e.created_at,'updatedAt',e.updated_at,'visibility','private');
$fn$;
CREATE FUNCTION kessho_studio_journey_v3.version_json(v kessho_studio_journey_v3.versions) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('entryId',v.entry_id,'versionId',v.version_id,'revision',v.revision,'parentVersionId',v.parent_version_id,'documentHash',v.document_hash,'bindingFingerprint',v.binding_fingerprint,'note',v.note,'createdAt',v.created_at);
$fn$;
CREATE FUNCTION kessho_studio_journey_v3.binding_rows(u uuid,v uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT COALESCE(jsonb_agg(jsonb_build_object('slot',b.slot,'mode',b.mode,'entryId',b.target_entry_id,'versionId',b.target_version_id,'capturedVersionId',b.captured_version_id,'capturedRootHash',b.captured_root_hash) ORDER BY b.slot),'[]'::jsonb) FROM kessho_studio_journey_v3.bindings b WHERE b.owner_id=u AND b.version_id=v;
$fn$;
CREATE FUNCTION kessho_studio_journey_v3.existing_receipt(u uuid,op uuid,act text,pin text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE r kessho_studio_journey_v3.operation_receipts%ROWTYPE;
BEGIN
 IF op IS NULL OR pin IS NULL THEN RAISE EXCEPTION 'Journey operation id required';END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('kessho-journey-v3:'||u::text||':'||op::text,0));
 SELECT * INTO r FROM kessho_studio_journey_v3.operation_receipts WHERE owner_id=u AND operation_id=op;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF r.action IS DISTINCT FROM act OR r.request_hash IS DISTINCT FROM pin THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Journey operation id reused with different request';END IF;
 RETURN r.result;
END;
$fn$;
CREATE FUNCTION kessho_studio_journey_v3.capture_bindings(u uuid,validated jsonb,incoming jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE b jsonb;slots text[]:=ARRAY[]::text[];expected text[];slot text;mode text;target uuid;target_version uuid;scene kessho_studio_v3.entries%ROWTYPE;v kessho_studio_v3.versions%ROWTYPE;rows jsonb:='[]'::jsonb;
BEGIN
 IF jsonb_typeof(incoming) IS DISTINCT FROM 'array' OR jsonb_array_length(incoming)>4 THEN RAISE EXCEPTION 'Journey binding bounds invalid';END IF;
 expected:=ARRAY(SELECT value FROM jsonb_array_elements_text(validated->'slots') ORDER BY value);
 FOR b IN SELECT value FROM jsonb_array_elements(incoming) LOOP
  PERFORM kessho_studio_v3.require_keys(b,ARRAY['slot','mode','entryId','versionId'],ARRAY['slot','mode','entryId','versionId']);
  slot:=b->>'slot';mode:=b->>'mode';target:=(b->>'entryId')::uuid;target_version:=(b->>'versionId')::uuid;
  IF slot IS NULL OR NOT(slot=ANY(expected)) OR slot=ANY(slots) OR target IS NULL OR COALESCE(mode,'') NOT IN ('pinned','followLatest') OR (mode='pinned' AND target_version IS NULL) OR (mode='followLatest' AND target_version IS NOT NULL) THEN RAISE EXCEPTION 'Journey invalid explicit binding';END IF;
  slots:=array_append(slots,slot);
 END LOOP;
 IF ARRAY(SELECT s FROM unnest(slots) s ORDER BY s) IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Journey binding slots incomplete';END IF;
 -- Lock every scene row before authoring an active link. A scene trash
 -- transaction takes the conflicting row lock; no unpinned live link races.
 FOR target IN SELECT DISTINCT (x->>'entryId')::uuid FROM jsonb_array_elements(incoming) x ORDER BY 1 LOOP
  PERFORM 1 FROM kessho_studio_v3.entries e WHERE e.owner_id=u AND e.entry_id=target AND e.level=4 AND e.scope='global' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journey target scene unavailable';END IF;
 END LOOP;
 FOR b IN SELECT value FROM jsonb_array_elements(incoming) ORDER BY value->>'slot' LOOP
  slot:=b->>'slot';mode:=b->>'mode';target:=(b->>'entryId')::uuid;target_version:=(b->>'versionId')::uuid;
  SELECT * INTO scene FROM kessho_studio_v3.entries e WHERE e.owner_id=u AND e.entry_id=target AND e.level=4 AND e.scope='global';
  IF mode='followLatest' AND scene.trashed_at IS NOT NULL THEN RAISE EXCEPTION 'Journey live target is trashed; pin exact revision or cancel';END IF;
  SELECT * INTO v FROM kessho_studio_v3.versions x WHERE x.owner_id=u AND x.entry_id=target AND x.version_id=COALESCE(target_version,scene.head_version_id) AND x.level=4 AND x.scope='global';
  IF NOT FOUND THEN RAISE EXCEPTION 'Journey target scene revision unavailable';END IF;
  rows:=rows||jsonb_build_array(jsonb_build_object('slot',slot,'mode',mode,'entryId',target,'versionId',target_version,'capturedVersionId',v.version_id,'capturedRootHash',v.root_hash));
 END LOOP;
 RETURN rows;
END;
$fn$;
CREATE FUNCTION kessho_studio_journey_v3.append_version(e kessho_studio_journey_v3.entries,doc text,rows jsonb,note text,nm text,meta jsonb,t timestamptz,stamp timestamptz) RETURNS kessho_studio_journey_v3.versions
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE v kessho_studio_journey_v3.versions%ROWTYPE;b jsonb;
BEGIN
 INSERT INTO kessho_studio_journey_v3.versions(owner_id,entry_id,revision,parent_version_id,document_hash,binding_fingerprint,note,created_at)
 VALUES(e.owner_id,e.entry_id,e.head_revision+1,e.head_version_id,doc,kessho_studio_v3.request_fingerprint('journey-bindings',rows),note,stamp) RETURNING * INTO v;
 FOR b IN SELECT value FROM jsonb_array_elements(rows) LOOP
  INSERT INTO kessho_studio_journey_v3.bindings(owner_id,version_id,slot,mode,target_entry_id,target_version_id,captured_version_id,captured_root_hash)
  VALUES(e.owner_id,v.version_id,b->>'slot',b->>'mode',(b->>'entryId')::uuid,(b->>'versionId')::uuid,(b->>'capturedVersionId')::uuid,b->>'capturedRootHash');
 END LOOP;
 IF kessho_studio_journey_v3.binding_rows(e.owner_id,v.version_id) IS DISTINCT FROM rows THEN RAISE EXCEPTION 'Journey exact binding receipt mismatch';END IF;
 UPDATE kessho_studio_journey_v3.entries SET name=nm,metadata=meta,trashed_at=t,head_version_id=v.version_id,head_revision=v.revision,edit_token=pg_catalog.gen_random_uuid(),updated_at=stamp WHERE owner_id=e.owner_id AND entry_id=e.entry_id;
 RETURN v;
END;
$fn$;

CREATE FUNCTION public.kessho_save_studio_journey_v3(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();op uuid;pin text;prior jsonb;id uuid;expected_head uuid;expected_token uuid;ident jsonb;meta jsonb;nm text;doc jsonb;h text;encoded text;validated jsonb;rows jsonb;note text;stored text;e kessho_studio_journey_v3.entries%ROWTYPE;v kessho_studio_journey_v3.versions%ROWTYPE;result jsonb;
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() OR current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Journey capability and READ COMMITTED required';END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['operationId','entryId','expectedHeadVersionId','expectedEditToken','identity','document','bindings','note'],ARRAY['operationId','entryId','expectedHeadVersionId','expectedEditToken','identity','document','bindings','note']);
 IF octet_length(request::text)>1048576 THEN RAISE EXCEPTION 'Journey request too large';END IF;
 op:=(request->>'operationId')::uuid;pin:=kessho_studio_v3.request_fingerprint('journey-save',request);prior:=kessho_studio_journey_v3.existing_receipt(u,op,'save',pin);IF prior IS NOT NULL THEN RETURN prior;END IF;
 id:=(request->>'entryId')::uuid;expected_head:=(request->>'expectedHeadVersionId')::uuid;expected_token:=(request->>'expectedEditToken')::uuid;ident:=request->'identity';doc:=request->'document';note:=request->>'note';
 PERFORM kessho_studio_v3.require_keys(ident,ARRAY['name'],ARRAY['name','author','library','creator','description','visibility','familyId','familyName','variantId','variantName','variantRank','rating','tags','playCount','featured']);
 nm:=ident->>'name';meta:=ident-'name';PERFORM kessho_studio_v3.validate_metadata(meta);
 IF jsonb_typeof(ident->'name') IS DISTINCT FROM 'string' OR length(btrim(nm)) NOT BETWEEN 1 AND 200 OR jsonb_typeof(request->'note') IS DISTINCT FROM 'string' OR octet_length(note)>16000 THEN RAISE EXCEPTION 'Journey identity or note invalid';END IF;
 PERFORM kessho_studio_v3.require_keys(doc,ARRAY['hash','encoded'],ARRAY['hash','encoded']);h:=doc->>'hash';encoded:=doc->>'encoded';
 IF jsonb_typeof(doc->'hash') IS DISTINCT FROM 'string' OR jsonb_typeof(doc->'encoded') IS DISTINCT FROM 'string' OR h IS DISTINCT FROM kessho_studio_v3.definition_hash(encoded) THEN RAISE EXCEPTION 'Journey document hash mismatch';END IF;
 validated:=kessho_studio_journey_v3.validate_document(encoded);rows:=kessho_studio_journey_v3.capture_bindings(u,validated,request->'bindings');
 IF id IS NULL THEN
  IF expected_head IS NOT NULL OR expected_token IS NOT NULL THEN RAISE EXCEPTION 'New Journey cannot carry old revision';END IF;
  INSERT INTO kessho_studio_journey_v3.entries(owner_id,name,metadata) VALUES(u,nm,meta) RETURNING * INTO e;
 ELSE
  SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=id FOR UPDATE;
  IF NOT FOUND OR e.trashed_at IS NOT NULL THEN RAISE EXCEPTION 'Journey entry unavailable';END IF;
  IF expected_head IS NULL OR expected_token IS NULL OR expected_head IS DISTINCT FROM e.head_version_id OR expected_token IS DISTINCT FROM e.edit_token THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Journey edit conflict';END IF;
  meta:=e.metadata||meta;PERFORM kessho_studio_v3.validate_metadata(meta);
 END IF;
 INSERT INTO kessho_studio_journey_v3.documents VALUES(u,h,encoded) ON CONFLICT(owner_id,document_hash) DO NOTHING;
 SELECT d.encoded INTO stored FROM kessho_studio_journey_v3.documents d WHERE d.owner_id=u AND d.document_hash=h;
 IF stored IS DISTINCT FROM encoded THEN RAISE EXCEPTION 'Journey exact document hash/body conflict';END IF;
 v:=kessho_studio_journey_v3.append_version(e,h,rows,note,nm,meta,NULL,now());
 SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=v.entry_id;
 result:=jsonb_build_object('operationId',op,'entryId',e.entry_id,'versionId',v.version_id,'revision',v.revision,'editToken',e.edit_token,'documentHash',h,'entry',kessho_studio_journey_v3.entry_json(e),'version',kessho_studio_journey_v3.version_json(v));
 INSERT INTO kessho_studio_journey_v3.operation_receipts(owner_id,operation_id,request_hash,action,result) VALUES(u,op,pin,'save',result);
 RETURN result;
END;
$fn$;
CREATE FUNCTION public.kessho_get_studio_journey_v3(entry_id uuid,version_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();e kessho_studio_journey_v3.entries%ROWTYPE;v kessho_studio_journey_v3.versions%ROWTYPE;encoded text;rows jsonb;
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() THEN RAISE EXCEPTION 'Journey capability unavailable';END IF;
 SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=kessho_get_studio_journey_v3.entry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Journey entry unavailable';END IF;
 SELECT * INTO v FROM kessho_studio_journey_v3.versions x WHERE x.owner_id=u AND x.entry_id=e.entry_id AND x.version_id=COALESCE(kessho_get_studio_journey_v3.version_id,e.head_version_id);
 IF NOT FOUND THEN RAISE EXCEPTION 'Journey version unavailable';END IF;
 SELECT d.encoded INTO encoded FROM kessho_studio_journey_v3.documents d WHERE d.owner_id=u AND d.document_hash=v.document_hash;
 rows:=kessho_studio_journey_v3.binding_rows(u,v.version_id);
 IF encoded IS NULL OR kessho_studio_v3.definition_hash(encoded) IS DISTINCT FROM v.document_hash OR kessho_studio_v3.request_fingerprint('journey-bindings',rows) IS DISTINCT FROM v.binding_fingerprint THEN RAISE EXCEPTION 'Journey exact document/binding integrity failed';END IF;
 RETURN jsonb_build_object('entry',kessho_studio_journey_v3.entry_json(e),'version',kessho_studio_journey_v3.version_json(v),'document',jsonb_build_object('hash',v.document_hash,'encoded',encoded),'bindings',rows);
END;
$fn$;
CREATE FUNCTION public.kessho_resolve_studio_journey_session_v3(entry_id uuid,version_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();j jsonb;rows jsonb;vid uuid;
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() THEN RAISE EXCEPTION 'Journey capability unavailable';END IF;
 j:=public.kessho_get_studio_journey_v3(entry_id,version_id);vid:=(j->'version'->>'versionId')::uuid;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('slot',b.slot,'mode',b.mode,'entryId',s.entry_id,'versionId',v.version_id,'rootHash',v.root_hash,'name',s.name,'trashedAt',s.trashed_at) ORDER BY b.slot),'[]'::jsonb) INTO rows
 FROM kessho_studio_journey_v3.bindings b JOIN kessho_studio_v3.entries s ON s.owner_id=b.owner_id AND s.entry_id=b.target_entry_id
 JOIN kessho_studio_v3.versions v ON v.owner_id=b.owner_id AND v.entry_id=s.entry_id AND v.version_id=COALESCE(b.target_version_id,s.head_version_id)
 WHERE b.owner_id=u AND b.version_id=vid;
 IF jsonb_array_length(rows)<>jsonb_array_length(j->'bindings') THEN RAISE EXCEPTION 'Journey session target unavailable';END IF;
 -- Explicit historical live references may point to a retained trashed last
 -- head; report that status. An active current Journey may never do so.
 IF j->'entry'->>'trashedAt' IS NULL AND j->'entry'->>'headVersionId'=vid::text AND EXISTS(SELECT 1 FROM jsonb_array_elements(rows) r WHERE r->>'mode'='followLatest' AND r->>'trashedAt' IS NOT NULL) THEN RAISE EXCEPTION 'Active Journey live target unavailable';END IF;
 RETURN j||jsonb_build_object('resolvedBindings',rows);
END;
$fn$;
CREATE FUNCTION public.kessho_list_studio_journeys_v3(after_entry_id uuid DEFAULT NULL,include_trashed boolean DEFAULT false,limit_count integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() OR limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 OR include_trashed IS NULL THEN RAISE EXCEPTION 'Journey capability/page invalid';END IF;
 RETURN (SELECT COALESCE(jsonb_agg(kessho_studio_journey_v3.entry_json(e) ORDER BY e.entry_id),'[]'::jsonb) FROM (SELECT x.* FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.head_revision>0 AND (after_entry_id IS NULL OR x.entry_id>after_entry_id) AND (include_trashed OR x.trashed_at IS NULL) ORDER BY x.entry_id LIMIT limit_count) e);
END;
$fn$;
CREATE FUNCTION public.kessho_lookup_studio_journey_v3(filter_name text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();e kessho_studio_journey_v3.entries%ROWTYPE;
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() OR filter_name IS NULL OR length(btrim(filter_name)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Journey capability/lookup invalid';END IF;
 SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.name_key=lower(btrim(filter_name)) AND x.trashed_at IS NULL AND x.head_revision>0;
 IF NOT FOUND THEN RETURN NULL;END IF;
 RETURN kessho_studio_journey_v3.entry_json(e);
END;
$fn$;
CREATE FUNCTION public.kessho_list_studio_journey_history_v3(entry_id uuid,before_revision integer DEFAULT NULL,limit_count integer DEFAULT 5) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();e kessho_studio_journey_v3.entries%ROWTYPE;
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() OR limit_count IS NULL OR limit_count NOT BETWEEN 1 AND 100 OR (before_revision IS NOT NULL AND before_revision<1) THEN RAISE EXCEPTION 'Journey capability/history page invalid';END IF;
 SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=kessho_list_studio_journey_history_v3.entry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Journey entry unavailable';END IF;
 RETURN jsonb_build_object('entry',kessho_studio_journey_v3.entry_json(e),'versions',(SELECT COALESCE(jsonb_agg(kessho_studio_journey_v3.version_json(v) ORDER BY v.revision DESC),'[]'::jsonb) FROM (SELECT x.* FROM kessho_studio_journey_v3.versions x WHERE x.owner_id=u AND x.entry_id=e.entry_id AND (before_revision IS NULL OR x.revision<before_revision) ORDER BY x.revision DESC LIMIT limit_count) v));
END;
$fn$;

CREATE FUNCTION public.kessho_mutate_studio_journey_v3(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();op uuid;pin text;prior jsonb;id uuid;expected_token uuid;act text;changes jsonb;nm text;meta jsonb;t timestamptz;e kessho_studio_journey_v3.entries%ROWTYPE;v kessho_studio_journey_v3.versions%ROWTYPE;result jsonb;rows jsonb;target uuid;has_trashed boolean;
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() OR current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Journey capability and READ COMMITTED required';END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['operationId','entryId','expectedEditToken','action','changes'],ARRAY['operationId','entryId','expectedEditToken','action','changes']);
 IF octet_length(request::text)>131072 THEN RAISE EXCEPTION 'Journey mutation too large';END IF;
 act:=request->>'action';IF COALESCE(act,'') NOT IN ('rename','metadata','trash','restore') THEN RAISE EXCEPTION 'Journey mutation invalid';END IF;
 op:=(request->>'operationId')::uuid;id:=(request->>'entryId')::uuid;expected_token:=(request->>'expectedEditToken')::uuid;pin:=kessho_studio_v3.request_fingerprint('journey-mutate',request);prior:=kessho_studio_journey_v3.existing_receipt(u,op,'mutate',pin);IF prior IS NOT NULL THEN RETURN prior;END IF;
 SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Journey entry unavailable';END IF;
 IF expected_token IS NULL OR expected_token IS DISTINCT FROM e.edit_token THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Journey edit conflict';END IF;
 changes:=request->'changes';nm:=e.name;meta:=e.metadata;t:=e.trashed_at;
 IF act='trash' THEN
  PERFORM kessho_studio_v3.require_keys(changes,ARRAY[]::text[],ARRAY[]::text[]);IF t IS NOT NULL THEN RAISE EXCEPTION 'Journey already trashed';END IF;t:=now();
 ELSIF act='restore' THEN
  PERFORM kessho_studio_v3.require_keys(changes,ARRAY[]::text[],ARRAY['name','pinTrashedTargets']);IF t IS NULL THEN RAISE EXCEPTION 'Journey is not trashed';END IF;t:=NULL;
  IF changes?'name' THEN nm:=changes->>'name';END IF;
  IF changes?'pinTrashedTargets' AND jsonb_typeof(changes->'pinTrashedTargets') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Journey restore pin flag invalid';END IF;
  FOR target IN SELECT DISTINCT b.target_entry_id FROM kessho_studio_journey_v3.bindings b WHERE b.owner_id=u AND b.version_id=e.head_version_id AND b.mode='followLatest' ORDER BY 1 LOOP
   PERFORM 1 FROM kessho_studio_v3.entries s WHERE s.owner_id=u AND s.entry_id=target FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Journey restore target unavailable';END IF;
  END LOOP;
  SELECT EXISTS(SELECT 1 FROM kessho_studio_journey_v3.bindings b JOIN kessho_studio_v3.entries s ON s.owner_id=b.owner_id AND s.entry_id=b.target_entry_id WHERE b.owner_id=u AND b.version_id=e.head_version_id AND b.mode='followLatest' AND s.trashed_at IS NOT NULL) INTO has_trashed;
  IF has_trashed AND changes->'pinTrashedTargets' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Journey restore requires explicit pin of trashed live targets';END IF;
 ELSE
  IF t IS NOT NULL THEN RAISE EXCEPTION 'Journey entry unavailable';END IF;
  IF act='rename' THEN
   PERFORM kessho_studio_v3.require_keys(changes,ARRAY['name'],ARRAY['name','author','library','creator','description','visibility','familyId','familyName','variantId','variantName','variantRank','rating','tags','playCount','featured']);nm:=changes->>'name';PERFORM kessho_studio_v3.validate_metadata(changes-'name');meta:=meta||(changes-'name');
  ELSE PERFORM kessho_studio_v3.validate_metadata(changes);meta:=meta||changes;END IF;
 END IF;
 IF nm IS NULL OR length(btrim(nm)) NOT BETWEEN 1 AND 200 OR (changes?'name' AND jsonb_typeof(changes->'name') IS DISTINCT FROM 'string') THEN RAISE EXCEPTION 'Journey name invalid';END IF;
 PERFORM kessho_studio_v3.validate_metadata(meta);
 IF act='restore' AND has_trashed THEN
  SELECT * INTO v FROM kessho_studio_journey_v3.versions x WHERE x.owner_id=u AND x.version_id=e.head_version_id;
  SELECT COALESCE(jsonb_agg(CASE WHEN b.mode='followLatest' AND s.trashed_at IS NOT NULL THEN jsonb_build_object('slot',b.slot,'mode','pinned','entryId',b.target_entry_id,'versionId',s.head_version_id,'capturedVersionId',s.head_version_id,'capturedRootHash',sv.root_hash)
   ELSE jsonb_build_object('slot',b.slot,'mode',b.mode,'entryId',b.target_entry_id,'versionId',b.target_version_id,'capturedVersionId',b.captured_version_id,'capturedRootHash',b.captured_root_hash) END ORDER BY b.slot),'[]'::jsonb) INTO rows
  FROM kessho_studio_journey_v3.bindings b JOIN kessho_studio_v3.entries s ON s.owner_id=b.owner_id AND s.entry_id=b.target_entry_id JOIN kessho_studio_v3.versions sv ON sv.owner_id=s.owner_id AND sv.version_id=s.head_version_id WHERE b.owner_id=u AND b.version_id=e.head_version_id;
  v:=kessho_studio_journey_v3.append_version(e,v.document_hash,rows,'Pinned retained trashed targets before restore',nm,meta,t,now());
 ELSE
  UPDATE kessho_studio_journey_v3.entries SET name=nm,metadata=meta,trashed_at=t,edit_token=pg_catalog.gen_random_uuid(),updated_at=now() WHERE owner_id=u AND entry_id=id;
 END IF;
 SELECT * INTO e FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=id;
 result:=jsonb_build_object('operationId',op,'entryId',id,'versionId',e.head_version_id,'revision',e.head_revision,'editToken',e.edit_token,'entry',kessho_studio_journey_v3.entry_json(e));
 INSERT INTO kessho_studio_journey_v3.operation_receipts(owner_id,operation_id,request_hash,action,result) VALUES(u,op,pin,'mutate',result);
 RETURN result;
END;
$fn$;
CREATE FUNCTION public.kessho_pin_journey_targets_and_trash_scene_v3(request jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();op uuid;pin text;prior jsonb;scene_id uuid;token uuid;scene kessho_studio_v3.entries%ROWTYPE;sv kessho_studio_v3.versions%ROWTYPE;proposed jsonb;actual uuid[];supplied uuid[]:=ARRAY[]::uuid[];part jsonb;jid uuid;j kessho_studio_journey_v3.entries%ROWTYPE;v kessho_studio_journey_v3.versions%ROWTYPE;rows jsonb;results jsonb:='[]'::jsonb;result jsonb;
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() OR current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Journey capability and READ COMMITTED required';END IF;
 PERFORM kessho_studio_v3.require_keys(request,ARRAY['operationId','sceneEntryId','expectedEditToken','journeys'],ARRAY['operationId','sceneEntryId','expectedEditToken','journeys']);
 IF octet_length(request::text)>1048576 THEN RAISE EXCEPTION 'Journey pin request too large';END IF;
 op:=(request->>'operationId')::uuid;scene_id:=(request->>'sceneEntryId')::uuid;token:=(request->>'expectedEditToken')::uuid;pin:=kessho_studio_v3.request_fingerprint('journey-pin-trash-scene',request);prior:=kessho_studio_journey_v3.existing_receipt(u,op,'pin-trash',pin);IF prior IS NOT NULL THEN RETURN prior;END IF;
 SELECT * INTO scene FROM kessho_studio_v3.entries e WHERE e.owner_id=u AND e.entry_id=scene_id AND e.level=4 AND e.scope='global' FOR UPDATE;
 IF NOT FOUND OR scene.trashed_at IS NOT NULL THEN RAISE EXCEPTION 'Scene unavailable';END IF;
 IF token IS NULL OR token IS DISTINCT FROM scene.edit_token THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Scene edit conflict';END IF;
 SELECT * INTO sv FROM kessho_studio_v3.versions x WHERE x.owner_id=u AND x.entry_id=scene_id AND x.version_id=scene.head_version_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Scene head unavailable';END IF;
 proposed:=request->'journeys';IF jsonb_typeof(proposed) IS DISTINCT FROM 'array' OR jsonb_array_length(proposed)>1000 THEN RAISE EXCEPTION 'Journey pin set bounds invalid';END IF;
 FOR part IN SELECT value FROM jsonb_array_elements(proposed) LOOP
  PERFORM kessho_studio_v3.require_keys(part,ARRAY['entryId','expectedHeadVersionId','expectedEditToken'],ARRAY['entryId','expectedHeadVersionId','expectedEditToken']);jid:=(part->>'entryId')::uuid;
  IF jid IS NULL OR jid=ANY(supplied) THEN RAISE EXCEPTION 'Journey duplicate pin target';END IF;supplied:=array_append(supplied,jid);
 END LOOP;
 SELECT COALESCE(array_agg(DISTINCT je.entry_id ORDER BY je.entry_id),ARRAY[]::uuid[]) INTO actual
 FROM kessho_studio_journey_v3.entries je JOIN kessho_studio_journey_v3.bindings b ON b.owner_id=je.owner_id AND b.version_id=je.head_version_id WHERE je.owner_id=u AND je.trashed_at IS NULL AND b.target_entry_id=scene_id AND b.mode='followLatest';
 IF cardinality(actual)=0 OR ARRAY(SELECT x FROM unnest(supplied) x ORDER BY x) IS DISTINCT FROM actual THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Journey live target impact changed; refresh all affected Journeys';END IF;
 FOR part IN SELECT value FROM jsonb_array_elements(proposed) ORDER BY (value->>'entryId')::uuid LOOP
  jid:=(part->>'entryId')::uuid;
  SELECT * INTO j FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=jid FOR UPDATE;
  IF NOT FOUND OR j.trashed_at IS NOT NULL OR j.head_version_id IS DISTINCT FROM (part->>'expectedHeadVersionId')::uuid OR j.edit_token IS DISTINCT FROM (part->>'expectedEditToken')::uuid THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Journey edit conflict';END IF;
  SELECT * INTO v FROM kessho_studio_journey_v3.versions x WHERE x.owner_id=u AND x.version_id=j.head_version_id;
  SELECT COALESCE(jsonb_agg(CASE WHEN b.mode='followLatest' AND b.target_entry_id=scene_id THEN jsonb_build_object('slot',b.slot,'mode','pinned','entryId',scene_id,'versionId',sv.version_id,'capturedVersionId',sv.version_id,'capturedRootHash',sv.root_hash)
    ELSE jsonb_build_object('slot',b.slot,'mode',b.mode,'entryId',b.target_entry_id,'versionId',b.target_version_id,'capturedVersionId',b.captured_version_id,'capturedRootHash',b.captured_root_hash) END ORDER BY b.slot),'[]'::jsonb) INTO rows
  FROM kessho_studio_journey_v3.bindings b WHERE b.owner_id=u AND b.version_id=j.head_version_id;
  v:=kessho_studio_journey_v3.append_version(j,v.document_hash,rows,'Pinned scene before trash',j.name,j.metadata,NULL,now());
  SELECT * INTO j FROM kessho_studio_journey_v3.entries x WHERE x.owner_id=u AND x.entry_id=jid;
  results:=results||jsonb_build_array(jsonb_build_object('entry',kessho_studio_journey_v3.entry_json(j),'version',kessho_studio_journey_v3.version_json(v)));
 END LOOP;
 UPDATE kessho_studio_v3.entries SET trashed_at=now(),edit_token=pg_catalog.gen_random_uuid(),updated_at=now() WHERE owner_id=u AND entry_id=scene_id RETURNING * INTO scene;
 result:=jsonb_build_object('operationId',op,'scene',kessho_studio_v3.entry_json(scene),'pinnedSceneVersionId',sv.version_id,'journeys',results);
 INSERT INTO kessho_studio_journey_v3.operation_receipts(owner_id,operation_id,request_hash,action,result) VALUES(u,op,pin,'pin-trash',result);
 RETURN result;
END;
$fn$;
CREATE FUNCTION public.kessho_get_studio_scene_journey_usage_v3(scene_entry_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE u uuid:=kessho_studio_v3.required_owner();
BEGIN
 IF NOT public.kessho_studio_journey_ready_v3() THEN RAISE EXCEPTION 'Journey capability unavailable';END IF;
 IF NOT EXISTS(SELECT 1 FROM kessho_studio_v3.entries e WHERE e.owner_id=u AND e.entry_id=scene_entry_id AND e.level=4 AND e.scope='global') THEN RAISE EXCEPTION 'Scene unavailable';END IF;
 RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('entry',kessho_studio_journey_v3.entry_json(j),'slots',(SELECT COALESCE(jsonb_agg(b.slot ORDER BY b.slot),'[]'::jsonb) FROM kessho_studio_journey_v3.bindings b WHERE b.owner_id=u AND b.version_id=j.head_version_id AND b.target_entry_id=scene_entry_id AND b.mode='followLatest')) ORDER BY j.entry_id),'[]'::jsonb)
 FROM kessho_studio_journey_v3.entries j WHERE j.owner_id=u AND j.trashed_at IS NULL AND EXISTS(SELECT 1 FROM kessho_studio_journey_v3.bindings b WHERE b.owner_id=u AND b.version_id=j.head_version_id AND b.target_entry_id=scene_entry_id AND b.mode='followLatest'));
END;
$fn$;
CREATE OR REPLACE FUNCTION public.kessho_studio_graph_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(
 public.kessho_studio_private_presets_ready_v1() AND public.kessho_studio_preservation_ready_v1()
 AND pg_catalog.to_regclass('kessho_studio_journey_v3.entries') IS NOT NULL AND pg_catalog.to_regclass('kessho_studio_journey_v3.bindings') IS NOT NULL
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
('public.kessho_get_studio_bodies_v3(uuid,uuid,text[])','3ea38ca3ffc03ec2e4b0b77ac83bd9df',true,true),
('kessho_studio_journey_v3.guard_scene_trash()','2e93b5f27f2b69c86ffec8ed9dfe57fa',true,false)) f(sig,body,definer,api)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.sig)
 WHERE p.oid IS NULL OR pg_catalog.md5(p.prosrc)<>f.body OR p.prosecdef<>f.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
 OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')<>f.api
 OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 AND (SELECT count(*)=21 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kessho_studio_v3' AND NOT t.tgisinternal)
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
('kessho_studio_v3.entries','z_v3_journey_scene_trash','kessho_studio_journey_v3.guard_scene_trash()',19),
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
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_graph_ready_v3()') AND pg_catalog.md5(p.prosrc)='556061dbe04d976d0725546f48755bae' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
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
CREATE OR REPLACE FUNCTION public.kessho_studio_convenience_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_archive_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_archive_ready_v3()') AND pg_catalog.md5(p.prosrc)='c1781a213a1588bb0009fd570d658b04' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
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
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_convenience_ready_v3()') AND pg_catalog.md5(p.prosrc)='f5235ab86b8bddb37b322fb0c0654e79' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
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
CREATE FUNCTION public.kessho_studio_journey_ready_v3() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $ready$
 SELECT COALESCE(public.kessho_studio_migration_ready_v3()
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.kessho_studio_migration_ready_v3()') AND pg_catalog.md5(p.prosrc)='450174967b3d84d7c36eb1b95eb67b2b' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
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
REVOKE ALL ON ALL TABLES IN SCHEMA kessho_studio_journey_v3 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA kessho_studio_journey_v3 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kessho_save_studio_journey_v3(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_save_studio_journey_v3(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_get_studio_journey_v3(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_journey_v3(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_resolve_studio_journey_session_v3(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_resolve_studio_journey_session_v3(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_list_studio_journeys_v3(uuid,boolean,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_list_studio_journeys_v3(uuid,boolean,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_lookup_studio_journey_v3(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_lookup_studio_journey_v3(text) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_list_studio_journey_history_v3(uuid,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_list_studio_journey_history_v3(uuid,integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_mutate_studio_journey_v3(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_mutate_studio_journey_v3(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_pin_journey_targets_and_trash_scene_v3(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_pin_journey_targets_and_trash_scene_v3(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_get_studio_scene_journey_usage_v3(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_get_studio_scene_journey_usage_v3(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.kessho_studio_journey_ready_v3() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kessho_studio_journey_ready_v3() TO anon, authenticated;
DO $verify$
BEGIN IF public.kessho_studio_journey_ready_v3() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Journey readiness failed; rolled back';END IF;END;
$verify$;
COMMIT;
