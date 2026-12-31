/** Immutable, exact authored preset definitions. Listing identities and named
 * provenance are deliberately outside the definition hash. No V2 fallback. */
import { PARAM_REGISTRY, type ParamLevel } from './ParamRegistry';
import { getPresetContentOwner } from './contentOwnership';
import { encodeExactPresetJson, PRESET_EXACT_ENCODING, exactPresetValuesEqual } from './presetExactEncoding';
import { hashCanonicalContentText } from './contentCanonicalization';
import { PresetDataIntegrityError } from './PresetStore';
import { canonicalizePresetScope } from './presetScopeAliases';
import schema from './studioGraphSchemaV3.json';
import assetManifest from './presetAssetRevisions.generated.json';

export interface StudioGraphIdentity { level: ParamLevel; scope: string }
interface Dependency { slot: string; hash: string }
export interface StudioAssetRevision { id: string; revision: string }
export interface StudioDefinition extends StudioGraphIdentity {
  format: 'kessho-definition-v1'; renderer: 'kessho-app-state-v1';
  body: { values: Record<string,unknown>; metadata: Record<string,unknown>; auditionValues?: Record<string,unknown> };
  dependencies: Dependency[];
  assets: StudioAssetRevision[];
}
export interface StudioEncodedNode { hash: string; encoded: string }
export interface StudioGraphPlan { rootHash: string; nodes: StudioEncodedNode[] }
export interface StudioGraphBinding {
  path: string[]; sourceEntryId: string; sourceVersionId: string;
  mode: 'exact' | 'detached'; sourceName?: string;
}
export const STUDIO_GRAPH_MAX_NODES = 256;
export const STUDIO_GRAPH_MAX_BYTES = 4 * 1024 * 1024;
const HASH = /^[a-f0-9]{64}$/;
const slots = schema.nodes as Record<string, Record<string, StudioGraphIdentity>>;
const revisions = assetManifest.groups as Record<string, { revision: string }>;
const maps = new Set(['dualRanges','sliderModes','dualSliderConfigs']);
const own = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o,key);
const record = (): Record<string,unknown> => Object.create(null) as Record<string,unknown>;
const plain = (o: unknown): o is Record<string,unknown> => o !== null && typeof o === 'object' && !Array.isArray(o)
  && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
const identityKey = ({level,scope}: StudioGraphIdentity) => `${level}:${scope}`;
function fail(message: string): never { throw new PresetDataIntegrityError([`Studio graph: ${message}`]); }
function ownKeys(o: Record<string,unknown>, allowed: readonly string[], label: string) {
  if (Object.keys(o).some(k => !allowed.includes(k))) fail(`unexpected ${label} field`);
}
function children(id: StudioGraphIdentity) {
  const key = identityKey(id);
  if (!own(slots,key)) fail(`unknown scope ${key}`);
  return slots[key]!;
}
function normalizeIdentity(id: StudioGraphIdentity): StudioGraphIdentity {
  if (own(slots,identityKey(id))) return {level:id.level,scope:id.scope};
  const scope = canonicalizePresetScope(id.scope) ?? id.scope;
  const result = {level:id.level,scope}; children(result); return result;
}
interface Draft extends StudioGraphIdentity {
  path: string[]; values: Record<string,unknown>; metadata: Record<string,unknown>;
  auditionValues: Record<string,unknown>; children: [string,Draft][];
}
function drafts(id: StudioGraphIdentity, path: string[] = []): Draft {
  return {...id,path,values:record(),metadata:record(),auditionValues:record(),
    children:Object.entries(children(id)).map(([slot,child])=>[slot,drafts(child,[...path,slot])])};
}
function descendants(root: Draft): Draft[] { return [root,...root.children.flatMap(([,c])=>descendants(c))]; }
function ownerFor(key:string,root:Draft,available:Map<string,Draft>): [Draft,'values'|'auditionValues'] {
  const info = own(PARAM_REGISTRY,key) ? PARAM_REGISTRY[key] : undefined;
  if (!info) return [root,'values']; // Preserve unknown authored fields; no inferred defaults.
  if (root.level===4) {
    const kind = getPresetContentOwner(key,'state-composition');
    if (kind==='slot-binding'||kind==='arrangement-global'||['global','synthEuclidean','drumEuclidean'].includes(info.scope)) return [root,'values'];
  }
  if (root.level===1 && ['equalizer','saturator'].includes(root.scope) && canonicalizePresetScope(info.scope)===root.scope) return [root,'values'];
  let target=available.get(identityKey(info));
  // Historical L3 saturation power has one authoritative parent in a scene.
  if (!target && info.level===3 && info.scope==='dynamicsSaturation') target=available.get('3:masterFx');
  // Source editors include context controls (including cross-source sends).
  // They are retained for standalone audition, never merged from a child.
  return target ? [target,'values'] : [root, root.level===4 ? 'values' : 'auditionValues'];
}
function expectedAssets(values: Record<string,unknown>, auditionValues?:Record<string,unknown>): StudioAssetRevision[] {
  const combined = {...values,...auditionValues}; const ids=new Set<string>();
  const select=(key:string,prefix:string)=>{
    if (!own(combined,key)) return;
    const value=combined[key];
    if (typeof value !== 'string' || !value) fail(`invalid asset selection ${key}`);
    ids.add(prefix+value);
  };
  select('sample1LibraryKey','sample-library:'); select('sample2LibraryKey','sample-library:');
  for(let i=1;i<=4;i++) select(`nature${i}SampleId`,'nature:');
  if(own(combined,'pianoEnabled')) ids.add('sample-library:piano');
  const legacy: Record<string,string> = {oceanSampleEnabled:'ocean',waterEnabled:'water',birdsEnabled:'birds',birds2Enabled:'birds2',frogsEnabled:'frogs',insectsEnabled:'insects',insects2Enabled:'insects'};
  for (const [k,v] of Object.entries(legacy)) if (own(combined,k)) ids.add('soundscape:'+v);
  return [...ids].sort().map(id=>{
    if (!own(revisions,id)||!HASH.test(revisions[id]!.revision)) fail(`unavailable asset revision ${id}`);
    return {id,revision:revisions[id]!.revision};
  });
}
function authored(root:Draft): boolean { return Object.keys(root.values).length>0||Object.keys(root.metadata).length>0||Object.keys(root.auditionValues).length>0||root.children.some(([,c])=>authored(c)); }
export async function planStudioGraph(input:{identity:StudioGraphIdentity;data:Record<string,unknown>;metadata?:Record<string,unknown>}): Promise<StudioGraphPlan> {
  if (!plain(input.data)||!plain(input.metadata??{})) fail('authored data is not a record');
  // Reject unsupported values instead of dropping or normalizing them.
  encodeExactPresetJson(input.data); encodeExactPresetJson(input.metadata??{});
  if (own(input.metadata??{},'refs')) fail('named references must be resolved to explicit version bindings');
  const root=drafts(normalizeIdentity(input.identity));
  const available=new Map(descendants(root).map(node=>[identityKey(node),node]));
  for(const [key,value] of Object.entries(input.data)) { const [node,kind]=ownerFor(key,root,available); node[kind][key]=value; }
  for(const [key,value] of Object.entries(input.metadata??{})) {
    if (maps.has(key)&&plain(value)&&Object.keys(value).length) {
      for(const [param,setting] of Object.entries(value)) {
        const [node]=ownerFor(param,root,available);
        if(!own(node.metadata,key)) node.metadata[key]=record();
        (node.metadata[key] as Record<string,unknown>)[param]=setting;
      }
    } else root.metadata[key]=value;
  }
  const unique=new Map<string,StudioEncodedNode>(); let totalBytes=0;
  async function encode(node:Draft):Promise<string> {
    const dependencies:Dependency[]=[];
    for (const [slot,child] of node.children) if (authored(child)) dependencies.push({slot,hash:await encode(child)});
    const doc:StudioDefinition={format:'kessho-definition-v1',renderer:'kessho-app-state-v1',level:node.level,scope:node.scope,
      body:{values:node.values,metadata:node.metadata,...(Object.keys(node.auditionValues).length?{auditionValues:node.auditionValues}:{})},dependencies,
      assets:expectedAssets(node.values,node.auditionValues)};
    const encoded=encodeExactPresetJson(doc),hash=await hashCanonicalContentText(`${PRESET_EXACT_ENCODING}\n${encoded}`);
    const prior=unique.get(hash);
    if(prior&&prior.encoded!==encoded) fail('hash collision');
    if (!prior) {totalBytes+=new TextEncoder().encode(encoded).length;unique.set(hash,{hash,encoded});}
    if(unique.size>STUDIO_GRAPH_MAX_NODES||totalBytes>STUDIO_GRAPH_MAX_BYTES) fail('graph exceeds safe bounded size');
    return hash;
  }
  return {rootHash:await encode(root),nodes:[...unique.values()]};
}
export async function decodeStudioDefinition(node:StudioEncodedNode):Promise<StudioDefinition> {
  if (!HASH.test(node.hash)||typeof node.encoded!=='string') fail('invalid encoded node');
  if(await hashCanonicalContentText(`${PRESET_EXACT_ENCODING}\n${node.encoded}`)!==node.hash) fail(`definition hash mismatch ${node.hash}`);
  let raw:unknown;
  try {raw=JSON.parse(node.encoded);} catch {fail('invalid definition JSON');}
  if (encodeExactPresetJson(raw)!==node.encoded || !plain(raw)) fail('noncanonical definition bytes');
  ownKeys(raw,['format','renderer','level','scope','body','dependencies','assets'],'definition');
  if(raw.format!=='kessho-definition-v1'||raw.renderer!=='kessho-app-state-v1'||typeof raw.scope!=='string'||typeof raw.level!=='number'||!plain(raw.body)||!Array.isArray(raw.dependencies)||!Array.isArray(raw.assets)) fail('unsupported definition shape');
  const id={level:raw.level as ParamLevel,scope:raw.scope}, allowed=children(id);
  ownKeys(raw.body,['values','metadata','auditionValues'],'body');
  if(!plain(raw.body.values)||!plain(raw.body.metadata)||(own(raw.body,'auditionValues')&&!plain(raw.body.auditionValues))||own(raw.body.metadata,'refs')) fail('invalid authored body');
  let index=-1;
  for(const dep of raw.dependencies) {
    if(!plain(dep)||Object.keys(dep).length!==2||typeof dep.slot!=='string'||typeof dep.hash!=='string'||!HASH.test(dep.hash)) fail('invalid dependency');
    const next=Object.keys(allowed).indexOf(dep.slot);
    if(next<=index) fail('unknown, repeated or out-of-order role'); index=next;
  }
  if(!exactPresetValuesEqual(raw.assets,expectedAssets(raw.body.values,raw.body.auditionValues as Record<string,unknown>|undefined))) fail('missing or changed asset revision');
  return raw as unknown as StudioDefinition;
}
export async function resolveStudioGraph(plan:StudioGraphPlan):Promise<{identity:StudioGraphIdentity;data:Record<string,unknown>;metadata:Record<string,unknown>}> {
  if(!HASH.test(plan.rootHash)||!Array.isArray(plan.nodes)||plan.nodes.length>STUDIO_GRAPH_MAX_NODES) fail('invalid graph root or count');
  let bytes=0;const byHash=new Map<string,StudioDefinition>();
  for(const node of plan.nodes) {
    if(byHash.has(node.hash)) fail('duplicate encoded node');
    if(typeof node.encoded!=='string') fail('invalid encoded body');
    bytes+=new TextEncoder().encode(node.encoded).length;if(bytes>STUDIO_GRAPH_MAX_BYTES) fail('graph byte limit');
    byHash.set(node.hash,await decodeStudioDefinition(node));
  }
  const top=byHash.get(plan.rootHash);if(!top) fail('required root definition missing');
  const identity={level:top.level,scope:top.scope}; const root=drafts(identity);
  const available=new Map(descendants(root).map(node=>[identityKey(node),node]));
  const seen=new Set<string>(),active=new Set<string>(),data=record(),metadata=record();
  const put=(target:Record<string,unknown>,key:string,value:unknown)=>{if(own(target,key)) fail(`duplicate authored field ${key}`);target[key]=value;};
  function walk(hash:string,id:StudioGraphIdentity,isRoot:boolean) {
    if(active.has(hash)) fail('definition cycle');const doc=byHash.get(hash);if(!doc) fail(`required definition missing ${hash}`);
    if(identityKey(doc)!==identityKey(id)) fail('dependency level/scope mismatch');
    seen.add(hash);active.add(hash);
    for(const [k,v] of Object.entries(doc.body.values)) {
      const [owner,kind]=ownerFor(k,root,available);if(identityKey(owner)!==identityKey(doc)||kind!=='values') fail(`wrong owner for ${k}`);put(data,k,v);
    }
    if(doc.body.auditionValues) {
      // A standalone-only projection is never applied as an inherited sound.
      if(isRoot) for(const [k,v] of Object.entries(doc.body.auditionValues)) {
        const [owner,kind]=ownerFor(k,root,available);if(identityKey(owner)!==identityKey(doc)||kind!=='auditionValues') fail(`wrong audition owner ${k}`);put(data,k,v);
      }
    }
    for(const [k,v] of Object.entries(doc.body.metadata)) {
      if(maps.has(k)&&plain(v)&&Object.keys(v).length) {
        if(!own(metadata,k)) metadata[k]=record();
        if(!plain(metadata[k])) fail(`inconsistent metadata ${k}`);
        for(const [param,setting] of Object.entries(v)) {
          const [owner]=ownerFor(param,root,available);if(identityKey(owner)!==identityKey(doc)) fail(`wrong behavior owner ${param}`);
          put(metadata[k] as Record<string,unknown>,param,setting);
        }
      } else {if(!isRoot) fail(`non-root metadata ${k}`);put(metadata,k,v);}
    }
    const expected=children(doc);
    for(const dep of doc.dependencies) walk(dep.hash,expected[dep.slot]!,false);
    active.delete(hash);
  }
  walk(plan.rootHash,identity,true);
  if(seen.size!==byHash.size) fail('unexpected unreachable definition');
  return {identity,data,metadata};
}
