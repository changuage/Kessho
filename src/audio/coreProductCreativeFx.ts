/** Additive authored creative FX state. Product SnapshotV2 remains byte-exact.
 * Undefined state means legacy, never an implicit conversion or preset rewrite.
 * Only preparation-time flags select the rendering algorithm. */
export const CREATIVE_FORM_FLAG = 0x10000;
export const CREATIVE_CHARACTER_FLAG = 0x20000;
export const CREATIVE_MASK = 0x30000;
export const CREATIVE_VERSION = 1;
export const CREATIVE_MAX_BYTES = 464;
const FORM_BYTES = 84, FORM_LAYER_BYTES=212, CHARACTER_BYTES = 232, FROZEN_CHARACTER_BYTES=236, HEADER_BYTES = 16;
const KFX1 = 0x3158464b, KGF1 = 0x3146474b, KGF2=0x3246474b, KRC1 = 0x3143524b, KRC2=0x3243524b;
export const macroNames = ['size','decay','distance','bloom','tone','motion','pre'] as const;
export const advancedNames = ['density','bass','width','driftRate','trail','treble'] as const;
export type CharacterMacro = typeof macroNames[number];
export type CharacterAdvanced = typeof advancedNames[number];
export type CharacterState = {
  revision: 1; character: number; macroPins: number; advPins: number;
  macroAnchors: number[][]; advAnchors: number[][]; heldMacro: number[]; heldAdv: number[];
  freeze?: true; // absent: original KRC1; no stored tail audio
};
export type FormLayerState={mask:number;direction:number;position:number;lengthMs:number;renewalMs:number;motion:number;scatter:number;offset:number};
export const formLayerKeys=['direction','position','lengthMs','renewalMs','motion','scatter','offset'] as const;
export type FormLayerKey=typeof formLayerKeys[number];
export const emptyFormLayer=():FormLayerState=>({mask:0,direction:0,position:0,lengthMs:0,renewalMs:0,motion:0,scatter:0,offset:0});
export const formLayerBounds: readonly (readonly [number,number])[]=[[1,3],[0,1],[20,4000],[20,8000],[0,1],[0,1],[-1,1]];
export type FormState = {
  form: number; timeMs: number; activity: number; repeats: number; shape: number; space: number; filter: number;
  variant: number; echoOverrideMask: number; echoTimeMs: number; echoAmount: number; echoFeedback: number;
  rates: number[]; layers?:FormLayerState[]; reverbPreEcho: number; follow: number;
};
export interface CreativeFxState { granular?: FormState; reverb?: CharacterState }
type Bounds = readonly [number,number];
export const macroBounds: readonly Bounds[] = [[0,100],[.4,18],[0,100],[-100,100],[-100,100],[0,100],[0,100]];
export const advancedBounds: readonly Bounds[] = [[0,100],[.5,1.5],[0,100],[.05,1.2],[0,60],[.15,1]];
const f32=Math.fround;
const finite=(x:unknown,b:Bounds):x is number=> typeof x==='number' && Number.isFinite(x)&&f32(x)>=f32(b[0])&&f32(x)<=f32(b[1]);
const integer=(x:unknown,hi:number):x is number=> typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=hi;
const row=(x:unknown,b:readonly Bounds[]):x is number[]=>Array.isArray(x)&&x.length===b.length&&x.every((v,i)=>finite(v,b[i]!));
const anchors=(x:unknown,b:readonly Bounds[]):x is number[][]=>Array.isArray(x)&&x.length===3&&x.every(a=>row(a,b));
const held=(x:unknown,mask:number,b:readonly Bounds[]):x is number[]=>Array.isArray(x)&&x.length===b.length&&x.every((v,i)=>!(mask&(1<<i))||finite(v,b[i]!));
function isObject(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==='object'&&!Array.isArray(x)}
export function validCharacter(x:unknown):x is CharacterState {
  if(!isObject(x)||x.revision!==1||(x.freeze!==undefined&&x.freeze!==true)||!finite(x.character,[0,100])||!integer(x.macroPins,127)||!integer(x.advPins,63))return false;
  return anchors(x.macroAnchors,macroBounds)&&anchors(x.advAnchors,advancedBounds)&&held(x.heldMacro,x.macroPins,macroBounds)&&held(x.heldAdv,x.advPins,advancedBounds);
}
export function validFormLayer(x:unknown):x is FormLayerState {
 if(!isObject(x)||!integer(x.mask,127))return false;
 const mask=x.mask as number;
 return formLayerKeys.every((key,i)=>mask&(1<<i)?(i===0?integer(x[key],3)&&Number(x[key])>=1:finite(x[key],formLayerBounds[i]!)):x[key]===0);
}
export function hasExtendedForm(s:FormState):boolean {return s.echoTimeMs>682||Boolean(s.layers?.some(l=>l.mask));}
export function holdFormLayer(s:FormState,layer:number,key:FormLayerKey,value:number|null):FormState {
 if(!validForm(s)||!integer(layer,3))throw new Error('Invalid Form layer');
 const i=formLayerKeys.indexOf(key),layers=(s.layers??Array.from({length:4},emptyFormLayer)).map(x=>({...x})),l=layers[layer]!;
 l[key]=value??0;l.mask=value===null?l.mask&~(1<<i):l.mask|(1<<i);
 const out={...s};if(layers.some(l=>l.mask))out.layers=layers;else delete out.layers;
 if(!validForm(out))throw new Error('Invalid authored Form layer value');return out;
}
export function validForm(x:unknown):x is FormState {
  if(!isObject(x))return false;
  return ['form','activity','repeats','shape','space','echoAmount','reverbPreEcho','follow'].every(k=>finite(x[k],[0,1]))&&
    finite(x.timeMs,[20,4000])&&finite(x.filter,[-1,1])&&integer(x.variant,5)&&integer(x.echoOverrideMask,7)&&
    finite(x.echoTimeMs,[1,683])&&finite(x.echoFeedback,[0,.45])&&Array.isArray(x.rates)&&x.rates.length===4&&x.rates.every(v=>v===0||finite(v,[.5,4]))&&
    (x.layers===undefined||(Array.isArray(x.layers)&&x.layers.length===4&&x.layers.every(validFormLayer)&&x.layers.some(l=>l.mask!==0)));
}
export function createForm():FormState {return {form:0,timeMs:125,activity:.5,repeats:.5,shape:.5,space:.25,filter:0,variant:0,echoOverrideMask:0,echoTimeMs:250,echoAmount:.3,echoFeedback:.1,rates:[0,0,0,0],reverbPreEcho:0,follow:0}}
export function createCharacter():CharacterState {return {revision:1,character:50,macroPins:0,advPins:0,macroAnchors:[[32,3.3,30,34,12,14,0],[58,4.82,87,18,0,26,23],[92,9.8,8,86,-28,65,0]],advAnchors:[[78,.96,94,.32,8,.64],[36,1.06,100,.44,10,.51],[18,1.10,100,.53,18,.42]],heldMacro:[0,0,0,0,0,0,0],heldAdv:[0,0,0,0,0,0]}}
const cloneCharacter=(s:CharacterState):CharacterState=>({...s,macroAnchors:s.macroAnchors.map(a=>[...a]),advAnchors:s.advAnchors.map(a=>[...a]),heldMacro:[...s.heldMacro],heldAdv:[...s.heldAdv]});
export function creativeFlags(s:CreativeFxState):number {
  if(!isObject(s)||(s.granular!==undefined&&!validForm(s.granular))||(s.reverb!==undefined&&!validCharacter(s.reverb)))throw new Error('Invalid authored creative FX state');
  return (s.granular!==undefined?CREATIVE_FORM_FLAG:0)|(s.reverb!==undefined?CREATIVE_CHARACTER_FLAG:0);
}
const sizeForFlags=(f:number,extended=false,frozen=false):number=>f===0?0:HEADER_BYTES+((f&CREATIVE_FORM_FLAG)?(extended?FORM_LAYER_BYTES:FORM_BYTES):0)+((f&CREATIVE_CHARACTER_FLAG)?(frozen?FROZEN_CHARACTER_BYTES:CHARACTER_BYTES):0);
/** Width admission shared with actual native prepared capabilities. Core still validates every field. */
export function compatibleCreativeFxWidth(flags:number,capability:number,width:number):boolean {
  if(flags===0)return width===0;
  if(flags&~CREATIVE_MASK||capability<1)return false;
  const extra=width-sizeForFlags(flags),layers=!!(flags&CREATIVE_FORM_FLAG)&&capability>=2&&extra>=128,frozen=!!(flags&CREATIVE_CHARACTER_FLAG)&&capability>=3&&(extra===4||extra===132);
  return width===sizeForFlags(flags,layers,frozen);
}
export function encodeCreativeFx(s:CreativeFxState):ArrayBuffer {
  const flags=creativeFlags(s),extended=!!s.granular&&hasExtendedForm(s.granular),frozen=s.reverb?.freeze===true,size=sizeForFlags(flags,extended,frozen),buf=new ArrayBuffer(size);if(!size)return buf;
  const d=new DataView(buf);let p=0;const u=(v:number)=>{d.setUint32(p,v,true);p+=4},f=(v:number)=>{d.setFloat32(p,v,true);p+=4};
  u(KFX1);u(CREATIVE_VERSION);u(size);u(flags);
  if(s.granular){const g=s.granular;u(extended?KGF2:KGF1);u(extended?2:1);u(extended?FORM_LAYER_BYTES:FORM_BYTES);
    [g.form,g.timeMs,g.activity,g.repeats,g.shape,g.space,g.filter].forEach(f);u(g.variant);u(g.echoOverrideMask);
    [g.echoTimeMs,g.echoAmount,g.echoFeedback,...g.rates,g.reverbPreEcho,g.follow].forEach(f);
    if(extended)for(const l of g.layers??Array.from({length:4},emptyFormLayer)){u(l.mask);u(l.direction);[l.position,l.lengthMs,l.renewalMs,l.motion,l.scatter,l.offset].forEach((v,i)=>{if(l.mask&(2<<i))f(v);else u(0)});}}
  if(s.reverb){const r=s.reverb;u(frozen?KRC2:KRC1);u(frozen?2:1);u(frozen?FROZEN_CHARACTER_BYTES:CHARACTER_BYTES);u(r.macroPins);u(r.advPins);f(r.character);
    r.macroAnchors.forEach(a=>a.forEach(f));r.advAnchors.forEach(a=>a.forEach(f));
    r.heldMacro.forEach((v,i)=>{if(r.macroPins&(1<<i))f(v);else u(0)});r.heldAdv.forEach((v,i)=>{if(r.advPins&(1<<i))f(v);else u(0)});if(frozen)u(1);}
  if(p!==size)throw new Error('Creative FX width mismatch');return buf;
}
export function decodeCreativeFx(bytes:ArrayBuffer|ArrayBufferView):CreativeFxState {
  const d=ArrayBuffer.isView(bytes)?new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength):new DataView(bytes);const n=d.byteLength;
  if(n===0)return {};if(n<HEADER_BYTES||n>CREATIVE_MAX_BYTES)throw new Error('Creative FX width');
  let p=0;const u=()=>{const v=d.getUint32(p,true);p+=4;return v},f=()=>{const v=d.getFloat32(p,true);p+=4;return v};
  if(u()!==KFX1||u()!==CREATIVE_VERSION||u()!==n)throw new Error('Creative FX header');const flags=u();
  if(!flags||(flags&~CREATIVE_MASK))throw new Error('Creative FX flags');const extra=n-sizeForFlags(flags),extended=!!(flags&CREATIVE_FORM_FLAG)&&extra>=128,frozen=!!(flags&CREATIVE_CHARACTER_FLAG)&&(extra===4||extra===132);if(sizeForFlags(flags,extended,frozen)!==n)throw new Error('Creative FX width');const out:CreativeFxState={};
  if(flags&CREATIVE_FORM_FLAG){if(u()!==(extended?KGF2:KGF1)||u()!==(extended?2:1)||u()!==(extended?FORM_LAYER_BYTES:FORM_BYTES))throw new Error('Form header');
    const g:FormState={form:f(),timeMs:f(),activity:f(),repeats:f(),shape:f(),space:f(),filter:f(),variant:u(),echoOverrideMask:u(),echoTimeMs:f(),echoAmount:f(),echoFeedback:f(),rates:Array.from({length:4},f),reverbPreEcho:f(),follow:f()};
    if(extended){const layers=Array.from({length:4},()=>({mask:u(),direction:u(),position:f(),lengthMs:f(),renewalMs:f(),motion:f(),scatter:f(),offset:f()}));if(!layers.every(l=>validFormLayer(l)&&formLayerKeys.every((k,i)=>(l.mask&(1<<i))||Object.is(l[k],0))))throw new Error('Invalid Form layer');if(layers.some(l=>l.mask))g.layers=layers;}
    if(!validForm(g)||hasExtendedForm(g)!==extended)throw new Error('Invalid Form state');out.granular=g;}
  if(flags&CREATIVE_CHARACTER_FLAG){if(u()!==(frozen?KRC2:KRC1)||u()!==(frozen?2:1)||u()!==(frozen?FROZEN_CHARACTER_BYTES:CHARACTER_BYTES))throw new Error('Character header');
    const x:CharacterState={revision:1,macroPins:u(),advPins:u(),character:f(),macroAnchors:Array.from({length:3},()=>Array.from({length:7},f)),advAnchors:Array.from({length:3},()=>Array.from({length:6},f)),heldMacro:[],heldAdv:[]};
    const readHeld=(count:number,mask:number)=>Array.from({length:count},(_,i)=>{if(mask&(1<<i))return f();if(u()!==0)throw new Error('Invalid dormant Character data');return 0});x.heldMacro=readHeld(7,x.macroPins);x.heldAdv=readHeld(6,x.advPins);
    if(frozen){if(u()!==1)throw new Error('Invalid Freeze latch');x.freeze=true;}if(!validCharacter(x))throw new Error('Invalid Character state');out.reverb=x;}
  if(p!==n||creativeFlags(out)!==flags)throw new Error('Creative FX trailing bytes');return out;
}
const lerp=(a:number,b:number,t:number)=>t<=0?a:t>=1?b:a+(b-a)*t;
const logLerp=(a:number,b:number,t:number)=>t<=0?a:t>=1?b:Math.exp(lerp(Math.log(a),Math.log(b),t));
export interface CharacterTargets {macro:number[]; advanced:number[]}
export function resolveCharacter(s:CharacterState):CharacterTargets {
  if(!validCharacter(s))throw new Error('Invalid Character state');const a=s.character<=50?0:1,b=a+1,t=s.character<=50?s.character/50:(s.character-50)/50;
  const macro=macroNames.map((_,j)=>s.macroPins&(1<<j)?s.heldMacro[j]!:(j===1?logLerp:lerp)(s.macroAnchors[a]![j]!,s.macroAnchors[b]![j]!,t));
  const advanced=advancedNames.map((_,j)=>{if(s.advPins&(1<<j))return s.heldAdv[j]!;let v=lerp(s.advAnchors[a]![j]!,s.advAnchors[b]![j]!,t);if(j===5)v=Math.max(.15,Math.min(1,v*2**(macro[4]!/95)));return v});
  return {macro,advanced};
}
export function holdCharacter(s:CharacterState,key:CharacterMacro|CharacterAdvanced,value:number|null):CharacterState {
  if(!validCharacter(s))throw new Error('Invalid Character state');const a=cloneCharacter(s),m=macroNames.indexOf(key as CharacterMacro),i=m>=0?m:advancedNames.indexOf(key as CharacterAdvanced),bounds=m>=0?macroBounds:advancedBounds;if(i<0)throw new Error('Unknown Character parameter');if(value!==null&&!finite(value,bounds[i]!))throw new Error('Invalid Character physical value');
  const held=m>=0?a.heldMacro:a.heldAdv;held[i]=value??0;if(m>=0)a.macroPins=value===null?a.macroPins&~(1<<i):a.macroPins|(1<<i);else a.advPins=value===null?a.advPins&~(1<<i):a.advPins|(1<<i);return a;
}
export function followAllCharacter(s:CharacterState):CharacterState {const a=cloneCharacter(s);a.macroPins=a.advPins=0;a.heldMacro.fill(0);a.heldAdv.fill(0);return a}
export function calibratedCharacter(id:number):CharacterState {
  if(!integer(id,12))throw new Error('Unknown Character preset');const s=createCharacter();const anchor=id<3?0:id<6?1:2;s.character=anchor*50;const rows:Record<number,number[]>={1:[41,3.53,40,30,6,18,8],2:[55,5.13,55,24,-5,26,18],3:[43,3.7,78,22,8,18,16],5:[76,7.10,94,12,-14,34,31]};if(rows[id])s.macroAnchors[anchor]=[...rows[id]!];if(id===1)s.advAnchors[0]![0]=67;if(id===2)s.advAnchors[0]![0]=82;
  if(id<6){const m=s.macroAnchors[anchor]!,a=s.advAnchors[anchor]!;m[2]=[60,70,50,10,80,90][id]!;m[6]=[0,12.5,4.3,16.7,23,30][id]!;a[1]=[3.16543/3.29601,3.50121/3.53163,4.70075/5.12742,3.10083/3.70042,5.13155/4.82213,6.74588/7.09903][id]!;a[5]=[2.32568/3.29601,2.16732/3.53163,2.84166/5.12742,2.1898/3.70042,2.4631/4.82213,2.81532/7.09903][id]!/2**(m[4]!/95);}
  if(id>=7){s.macroPins|=8;s.heldMacro[3]=id===7?-10:id===8?-50:id===10?-100:-80;}if(id===11)s.macroAnchors[2]![0]=60;if(id===12)s.advAnchors[2]![4]=40;return s;
}
/** Local compare/morph does not own Return, sends, routing, or the renderer flag. */
export function morphCharacter(a:CharacterState,b:CharacterState,t:number):CharacterState {
  if(!validCharacter(a)||!validCharacter(b)||!Number.isFinite(t)||t<0||t>1||a.freeze!==b.freeze)throw new Error('Invalid Character morph or Freeze latch differs');if(t===0)return cloneCharacter(a);if(t===1)return cloneCharacter(b);
  const av=resolveCharacter(a),bv=resolveCharacter(b);let s=createCharacter();s.character=lerp(a.character,b.character,t);if(a.freeze)s.freeze=true;
  s.macroAnchors=a.macroAnchors.map((v,k)=>v.map((x,j)=>(j===1?logLerp:lerp)(x,b.macroAnchors[k]![j]!,t)));
  s.advAnchors=a.advAnchors.map((v,k)=>v.map((x,j)=>lerp(x,b.advAnchors[k]![j]!,t)));
  macroNames.forEach((k,j)=>{if((a.macroPins|b.macroPins)&(1<<j))s=holdCharacter(s,k,(j===1?logLerp:lerp)(av.macro[j]!,bv.macro[j]!,t))});
  advancedNames.forEach((k,j)=>{if((a.advPins|b.advPins)&(1<<j))s=holdCharacter(s,k,lerp(av.advanced[j]!,bv.advanced[j]!,t))});
  return s;
}

/** The two optional scoped fields permit old presets to omit the feature. */
export function creativeFxFromSliderState(state?: Record<string, unknown> | null): CreativeFxState {
  const out:CreativeFxState={};
  const g=state?.granularFormV1,r=state?.reverbCharacterV1;
  if(g!==undefined&&g!==null){if(!validForm(g))throw new Error('Invalid authored Granular Form preset');out.granular=g}
  if(r!==undefined&&r!==null){if(!validCharacter(r))throw new Error('Invalid authored Reverb Character preset');out.reverb=r}
  return out;
}
export function creativeFxEqual(a:CreativeFxState|undefined,b:CreativeFxState|undefined):boolean {
  const aa=new Uint8Array(encodeCreativeFx(a??{})),bb=new Uint8Array(encodeCreativeFx(b??{}));return aa.length===bb.length&&aa.every((x,i)=>x===bb[i]);
}

export function resolvedFormEcho(s:FormState):{timeMs:number; amount:number; feedback:number} {
  if(!validForm(s))throw new Error('Invalid Form state');const r=s.repeats,sp=s.space;
  return {timeMs:s.echoOverrideMask&1?s.echoTimeMs:Math.min(683,Math.floor(2*s.timeMs)),
    amount:s.echoOverrideMask&2?s.echoAmount:.7*Math.max(0,Math.min(1,(s.activity-.4)/.6)),
    feedback:s.echoOverrideMask&4?s.echoFeedback:r<.4?0:r<.7?.45*(r-.4)/.3*(1-sp):.45*(1-Math.min(1,2*sp))};
}
export function morphForm(a:FormState,b:FormState,t:number):FormState {
  if(!validForm(a)||!validForm(b)||!Number.isFinite(t)||t<0||t>1)throw new Error('Invalid Form morph');
  if(t===0)return {...a,rates:[...a.rates],...(a.layers?{layers:a.layers.map(x=>({...x}))}:{})};if(t===1)return {...b,rates:[...b.rates],...(b.layers?{layers:b.layers.map(x=>({...x}))}:{})};
  const ea=resolvedFormEcho(a),eb=resolvedFormEcho(b),mask=a.echoOverrideMask|b.echoOverrideMask;
  // Retain the actual admitted playback speed until the next reader boundary;
  // never turn a semitone relation into a continuous tape gliss by accident.
  const discrete=t<.5?a:b;
  // Address/length/renewal defaults depend on the actual reader family. When
  // only one endpoint authors one, use the appropriate reader-boundary handoff
  // rather than inventing a fallback physical value. Both authored endpoints
  // interpolate continuously. Neutral offset/motion/scatter may ramp from zero.
  const layers=Array.from({length:4},(_,j)=>{
    const x=a.layers?.[j]??emptyFormLayer(),y=b.layers?.[j]??emptyFormLayer(),out=emptyFormLayer();
    for(let i=0;i<formLayerKeys.length;i++){const k=formLayerKeys[i]!,bit=1<<i,ax=!!(x.mask&bit),by=!!(y.mask&bit);
      if(!ax&&!by)continue;
      if(i>=4||(ax&&by&&i!==0)){out.mask|=bit;out[k]=(i===2||i===3)?logLerp(x[k],y[k],t):lerp(x[k],y[k],t);}
      else{const q=t<.5?x:y;if(q.mask&bit){out.mask|=bit;out[k]=q[k];}}
    }return out;
  });
  return {form:lerp(a.form,b.form,t),timeMs:logLerp(a.timeMs,b.timeMs,t),activity:lerp(a.activity,b.activity,t),repeats:lerp(a.repeats,b.repeats,t),shape:lerp(a.shape,b.shape,t),space:lerp(a.space,b.space,t),filter:lerp(a.filter,b.filter,t),variant:discrete.variant,echoOverrideMask:mask,
    echoTimeMs:mask&1?logLerp(ea.timeMs,eb.timeMs,t):logLerp(a.echoTimeMs,b.echoTimeMs,t),echoAmount:mask&2?lerp(ea.amount,eb.amount,t):lerp(a.echoAmount,b.echoAmount,t),echoFeedback:mask&4?lerp(ea.feedback,eb.feedback,t):lerp(a.echoFeedback,b.echoFeedback,t),rates:[...discrete.rates],...(layers.some(l=>l.mask)?{layers}:{}),reverbPreEcho:lerp(a.reverbPreEcho,b.reverbPreEcho,t),follow:lerp(a.follow,b.follow,t)};
}
