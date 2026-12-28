import { advancedBounds,advancedNames,macroBounds,macroNames,holdCharacter,resolveCharacter,validCharacter,validForm } from './coreProductCreativeFx';
export const CREATIVE_RANGE_TARGET=0x7ffffff1,CREATIVE_RANGE_BASE=0x4b520000;
export type CreativeRangeOwner='reverbEngine'|'granular';
export type CreativeRangeSpec={key:string;paramId:number;owner:CreativeRangeOwner;min:number;max:number;step:number;factor:number;index:number};
const capitalize=(s:string)=>s[0]!.toUpperCase()+s.slice(1);
const mk=(key:string,index:number,owner:CreativeRangeOwner,bounds:readonly [number,number],step:number,factor=1):CreativeRangeSpec=>({key,paramId:CREATIVE_RANGE_BASE+index,index,owner,min:bounds[0]*factor,max:bounds[1]*factor,step,factor});
export const characterRangeSpecs:readonly CreativeRangeSpec[]=[
 mk('reverbCharacterPosition',0,'reverbEngine',[0,150],1),
 ...macroNames.map((k,i)=>mk('reverbCharacter'+capitalize(k),1+i,'reverbEngine',macroBounds[i]!,i===1?.01:i===6?.1:1)),
 ...advancedNames.map((k,i)=>mk('reverbCharacter'+capitalize(k),8+i,'reverbEngine',advancedBounds[i]!,i===1||i===3||i===5?.01:1)),
 mk('reverbCharacterWarp',14,'reverbEngine',[0,100],1),
 mk('reverbCharacterInverseBlend',15,'reverbEngine',[0,100],1),
];
const formFields=['form','timeMs','activity','repeats','shape','space','filter','follow','reverbPreEcho'] as const;
export const formRangeSpecs:readonly CreativeRangeSpec[]=formFields.map((k,i)=>mk('granularForm'+capitalize(k),16+i,'granular',i===1?[20,4000]:i===6?[-1,1]:[0,1],1,i===1?1:100));
export const creativeRangeSpecs:readonly CreativeRangeSpec[]=[...characterRangeSpecs,...formRangeSpecs];
export const creativeRangeSpec=(key:string):CreativeRangeSpec|undefined=>lookup.get(key);
const lookup=new Map(creativeRangeSpecs.map(s=>[s.key,s]));
export function authoredCreativeRangeValue(state:Record<string,unknown>,key:string):number|undefined{
 const spec=creativeRangeSpec(key);if(!spec)return undefined;
 if(spec.owner==='reverbEngine'){
  if(!validCharacter(state.reverbCharacterV1))return undefined;
  const s=state.reverbCharacterV1,t=resolveCharacter(s),i=spec.index;
  return i===14?t.warp:i===15?t.blend:i===0?s.character:i<=7?t.macro[i-1]:t.advanced[i-8];
 }
 if(!validForm(state.granularFormV1))return undefined;
 return state.granularFormV1[formFields[spec.index-16]!]!*spec.factor;
}

// External direct editing (including a learned MIDI control) belongs to the
// structured authored state, never to a parallel numerical property.
export function setAuthoredCreativeRangeValue<T extends Record<string,unknown>>(state:T,key:string,value:number):T{
 const spec=creativeRangeSpec(key);if(!spec||!Number.isFinite(value))return state;
 const v=Math.max(spec.min,Math.min(spec.max,value));
 if(spec.owner==='reverbEngine'){
  if(!validCharacter(state.reverbCharacterV1))return state;
  const s=state.reverbCharacterV1,i=spec.index;
  return {...state,reverbCharacterV1:i===14?{...s,warp:v}:i===15?{...s,blend:v}:i===0?{...s,character:v}:holdCharacter(s,i<=7?macroNames[i-1]!:advancedNames[i-8]!,v)};
 }
 if(!validForm(state.granularFormV1))return state;
 return {...state,granularFormV1:{...state.granularFormV1,[formFields[spec.index-16]!]:v/spec.factor}};
}
