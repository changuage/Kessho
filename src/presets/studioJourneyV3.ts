/** Exact new Journey documents: listing name and scene identity bindings are
 * separate from authored timing/shape bytes, and never hashed as audio data. */
import type { DiamondPosition,JourneyConfig,JourneyConnection,JourneyNode,JourneySceneBinding } from '../audio/journeyTypes';
import { generateJourneyId } from '../audio/journeyTypes';
import { encodeExactPresetJson,hashExactPresetJson } from './presetExactEncoding';
import { hashCanonicalContentText } from './contentCanonicalization';
import { PresetDataIntegrityError } from './PresetStore';
import { PRESET_EXACT_ENCODING } from './presetExactEncoding';
const positions=['left','top','right','bottom','center'] as const;
const pos=(x:unknown):x is DiamondPosition=>typeof x==='string'&&positions.includes(x as DiamondPosition);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const number=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const own=(x:object,k:string)=>Object.prototype.hasOwnProperty.call(x,k);
function refuse(msg:string):never {throw new PresetDataIntegrityError([`Studio Journey: ${msg}`]);}
function keys(x:Record<string,unknown>,allowed:string[]){if(Object.keys(x).some(k=>!allowed.includes(k)))refuse('unknown authored field');}
export interface StudioJourneyNodeV3 {position:DiamondPosition;phraseLength:number;phraseLengthMax?:number;color:string;slot?:string}
export interface StudioJourneyConnectionV3 {fromPosition:DiamondPosition;toPosition:DiamondPosition;morphDuration:number;morphDurationMax?:number;probability:number}
export interface StudioJourneyDocumentV3 {format:'kessho-journey-document-v1';body:{autoAdvance:boolean;loopEnabled:boolean;nodes:StudioJourneyNodeV3[];connections:StudioJourneyConnectionV3[]}}
export interface StudioJourneyEncodedV3 {hash:string;encoded:string}
export interface StudioJourneySessionV3 {entryId:string;versionId:string;document:StudioJourneyEncodedV3;bindings:StudioJourneyBindingV3[];resolvedBindings:StudioJourneyResolvedBindingV3[]}
export type StudioJourneyBindingV3=JourneySceneBinding&{slot:string};
export interface StudioJourneyCapturedBindingV3 extends StudioJourneyBindingV3 {capturedVersionId:string;capturedRootHash:string}
export interface StudioJourneyResolvedBindingV3 {slot:string;name?:string;mode:'pinned'|'followLatest';entryId:string;versionId:string;rootHash:string;trashedAt:string|null}
export function validateStudioJourneyDocument(x:unknown):StudioJourneyDocumentV3 {
  if(!record(x)||x.format!=='kessho-journey-document-v1'||!record(x.body))refuse('unsupported document');keys(x,['format','body']);const b=x.body;keys(b,['autoAdvance','loopEnabled','nodes','connections']);
  if(typeof b.autoAdvance!=='boolean'||typeof b.loopEnabled!=='boolean'||!Array.isArray(b.nodes)||(b.nodes.length<2||b.nodes.length>5)||!Array.isArray(b.connections)||b.connections.length>25)refuse('invalid Journey shape');
  const p=new Set<string>();for(const n of b.nodes){if(!record(n)||!pos(n.position)||p.has(n.position)||!number(n.phraseLength)||(n.position==='center'?n.phraseLength<0:n.phraseLength<=0)||typeof n.color!=='string'||!n.color.length||n.color.length>100)refuse('invalid authored node');keys(n,['position','phraseLength','phraseLengthMax','color','slot']);p.add(n.position);
    if(own(n,'phraseLengthMax')&&(!number(n.phraseLengthMax)||n.phraseLengthMax<n.phraseLength))refuse('invalid phrase range');
    if(own(n,'slot')&&(n.position==='center'||n.slot!==`node:${n.position}`))refuse('wrong scene slot');}
  const edges=new Set<string>();for(const e of b.connections){if(!record(e)||!pos(e.fromPosition)||!pos(e.toPosition)||!p.has(e.fromPosition)||!p.has(e.toPosition)||!number(e.morphDuration)||e.morphDuration<=0||!number(e.probability)||e.probability<0||e.probability>1)refuse('invalid authored connection');keys(e,['fromPosition','toPosition','morphDuration','morphDurationMax','probability']);
    if(own(e,'morphDurationMax')&&(!number(e.morphDurationMax)||e.morphDurationMax<e.morphDuration))refuse('invalid morph range');const k=`${e.fromPosition}:${e.toPosition}`;if(edges.has(k))refuse('duplicate connection');edges.add(k);}
  return x as unknown as StudioJourneyDocumentV3;
}
export async function encodeStudioJourney(config:JourneyConfig):Promise<{document:StudioJourneyEncodedV3;slots:JourneyNode[]}> {
  const positionById=new Map(config.nodes.map(n=>[n.id,n.position]));const slots=config.nodes.filter(n=>n.position!=='center'&&!!n.presetId&&n.presetId!=='__CENTER__');const ids=new Set(slots.map(n=>n.id));
  const doc:StudioJourneyDocumentV3={format:'kessho-journey-document-v1',body:{autoAdvance:config.autoAdvance,loopEnabled:config.loopEnabled,nodes:config.nodes.map(n=>({position:n.position,phraseLength:n.phraseLength,color:n.color,...(n.phraseLengthMax!==undefined?{phraseLengthMax:n.phraseLengthMax}:{}),...(ids.has(n.id)?{slot:`node:${n.position}`}:{})})),connections:config.connections.map(c=>({fromPosition:positionById.get(c.fromNodeId)??refuse('unknown from node'),toPosition:positionById.get(c.toNodeId)??refuse('unknown to node'),morphDuration:c.morphDuration,probability:c.probability,...(c.morphDurationMax!==undefined?{morphDurationMax:c.morphDurationMax}:{})}))}};
  validateStudioJourneyDocument(doc);return {document:{hash:await hashExactPresetJson(doc),encoded:encodeExactPresetJson(doc)},slots};
}
export async function decodeStudioJourney(document:StudioJourneyEncodedV3):Promise<StudioJourneyDocumentV3>{
  if(typeof document.encoded!=='string'||await hashCanonicalContentText(`${PRESET_EXACT_ENCODING}\n${document.encoded}`)!==document.hash)refuse('document hash mismatch');let x:unknown;try{x=JSON.parse(document.encoded);}catch{refuse('invalid JSON');}if(encodeExactPresetJson(x)!==document.encoded)refuse('noncanonical exact bytes');return validateStudioJourneyDocument(x);
}
export function verifyStudioJourneyBindings(doc:StudioJourneyDocumentV3,bindings:readonly StudioJourneyBindingV3[],allowDraft=false):void {
  const slots=new Set(doc.body.nodes.flatMap(n=>n.slot?[n.slot]:[])),seen=new Set<string>();for(const b of bindings){if(!slots.has(b.slot)||seen.has(b.slot)||!uuid(b.entryId)||!['pinned','followLatest'].includes(b.mode)||(b.mode==='followLatest'?b.versionId!==null:(!uuid(b.versionId)&&!(allowDraft&&b.versionId===null))))refuse('missing, duplicate or invalid exact scene binding');seen.add(b.slot);}if(seen.size!==slots.size)refuse('required scene binding absent');
}
export async function prepareStudioJourney(config:JourneyConfig,resolveCurrent:(entryId:string)=>Promise<{versionId:string}|null>):Promise<{document:StudioJourneyEncodedV3;bindings:StudioJourneyBindingV3[]}> {
  const {document,slots}=await encodeStudioJourney(config),bindings:StudioJourneyBindingV3[]=[];const current=new Map<string,string>();
  for(const node of slots){const id=node.sceneBinding?.entryId??(node.presetId.startsWith('studio-v3:')?node.presetId.slice(10):null);if(!uuid(id))refuse(`copy ${node.presetName} into the private scene library before saving this Journey`);
    const mode=node.sceneBinding?.mode??'pinned';if(mode==='followLatest'){bindings.push({slot:`node:${node.position}`,entryId:id,mode,versionId:null});continue;}
    let version=node.sceneBinding?.versionId??current.get(id);if(!version){const found=await resolveCurrent(id);if(!found||!uuid(found.versionId))refuse('selected scene revision unavailable');version=found.versionId;current.set(id,version);}
    bindings.push({slot:`node:${node.position}`,entryId:id,mode:'pinned',versionId:version});}
  verifyStudioJourneyBindings(await decodeStudioJourney(document),bindings);return {document,bindings};
}
export function materializeStudioJourney(doc:StudioJourneyDocumentV3,bindings:readonly StudioJourneyBindingV3[],sceneNames:ReadonlyMap<string,string>,name:string):JourneyConfig {
  verifyStudioJourneyBindings(doc,bindings);const bySlot=new Map(bindings.map(b=>[b.slot,b]));const nodes:JourneyNode[]=doc.body.nodes.map(n=>{
    const b=n.slot?bySlot.get(n.slot):undefined;const display=b?sceneNames.get(b.slot):undefined;if(b&&!display)refuse('selected scene name unavailable');return {id:generateJourneyId(),position:n.position,color:n.color,phraseLength:n.phraseLength,...(n.phraseLengthMax!==undefined?{phraseLengthMax:n.phraseLengthMax}:{}),presetId:n.position==='center'?'__CENTER__':b?'studio-v3:'+b.entryId:'',presetName:n.position==='center'?'START/END':display??'',...(b?{sceneBinding:{entryId:b.entryId,mode:b.mode,versionId:b.versionId}}:{})};});
  const ids=new Map(nodes.map(n=>[n.position,n.id]));const connections:JourneyConnection[]=doc.body.connections.map(c=>({id:generateJourneyId(),fromNodeId:ids.get(c.fromPosition)!,toNodeId:ids.get(c.toPosition)!,morphDuration:c.morphDuration,probability:c.probability,...(c.morphDurationMax!==undefined?{morphDurationMax:c.morphDurationMax}:{})}));return {id:generateJourneyId(),name,nodes,connections,autoAdvance:doc.body.autoAdvance,loopEnabled:doc.body.loopEnabled};
}
export function freezeResolvedJourneyBindings(doc:StudioJourneyDocumentV3,original:readonly StudioJourneyBindingV3[],resolved:readonly StudioJourneyResolvedBindingV3[]):StudioJourneyBindingV3[]{verifyStudioJourneyBindings(doc,original);const bySlot=new Map(resolved.map(b=>[b.slot,b]));if(bySlot.size!==resolved.length||resolved.length!==original.length)refuse('session binding count mismatch');return original.map(b=>{const r=bySlot.get(b.slot);if(!r||r.entryId!==b.entryId||r.mode!==b.mode||!uuid(r.versionId)||!/^[a-f0-9]{64}$/.test(r.rootHash)||(b.mode==='pinned'&&r.versionId!==b.versionId))refuse('session resolved wrong scene revision');return {slot:b.slot,entryId:b.entryId,mode:'pinned',versionId:r.versionId};});}
