/** Additive authored creative FX state. Product SnapshotV2 remains byte-exact.
 * Undefined state means legacy, never an implicit conversion or preset rewrite.
 * Only preparation-time flags select the rendering algorithm. */
export const CREATIVE_FORM_FLAG = 0x10000;
export const CREATIVE_CHARACTER_FLAG = 0x20000;
export const CREATIVE_MASK = 0x30000;
export const CREATIVE_VERSION = 1;
export const CREATIVE_MAX_BYTES = 484;
const FORM_BYTES = 84, FORM_LAYER_BYTES=212, CHARACTER_BYTES = 232, FROZEN_CHARACTER_BYTES=236, SPACE_BYTES=256, HEADER_BYTES = 16;
const KFX1 = 0x3158464b, KGF1 = 0x3146474b, KGF2=0x3246474b, KRC1 = 0x3143524b, KRC2=0x3243524b, KRC3=0x3343524b;
export const macroNames = ['size','decay','distance','bloom','tone','motion','pre'] as const;
export const advancedNames = ['density','bass','width','driftRate','trail','treble'] as const;
export type CharacterMacro = typeof macroNames[number];
export type CharacterAdvanced = typeof advancedNames[number];
export type CharacterState = {
  revision: 1; character: number; macroPins: number; advPins: number;
  macroAnchors: number[][]; advAnchors: number[][]; heldMacro: number[]; heldAdv: number[];
  freeze?: true;
  contour?: true;
  warp?: number; blend?: number; crossover?: number;
  time?: number; // milliseconds or negative quarter-note beats, absent follows Size
  feedback?: number; // replaces the mid-band T60 control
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
export const macroBounds: readonly Bounds[] = [[0,100],[.4,120],[0,100],[-100,100],[-100,100],[0,100],[0,100]];
export const advancedBounds: readonly Bounds[] = [[0,100],[.5,1.5],[0,100],[.05,1.2],[0,60],[.15,1]];
const f32=Math.fround;
const finite=(x:unknown,b:Bounds):x is number=> typeof x==='number' && Number.isFinite(x)&&f32(x)>=f32(b[0])&&f32(x)<=f32(b[1]);
const integer=(x:unknown,hi:number):x is number=> typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=hi;
const row=(x:unknown,b:readonly Bounds[]):x is number[]=>Array.isArray(x)&&x.length===b.length&&x.every((v,i)=>finite(v,b[i]!));
const anchors=(x:unknown,b:readonly Bounds[]):x is number[][]=>Array.isArray(x)&&x.length===3&&x.every(a=>row(a,b));
const held=(x:unknown,mask:number,b:readonly Bounds[]):x is number[]=>Array.isArray(x)&&x.length===b.length&&x.every((v,i)=>!(mask&(1<<i))||finite(v,b[i]!));
function isObject(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==='object'&&!Array.isArray(x)}
export function validCharacter(x:unknown):x is CharacterState {
  if(!isObject(x)||x.revision!==1||(x.freeze!==undefined&&x.freeze!==true)||!finite(x.character,[0,150])||!integer(x.macroPins,127)||!integer(x.advPins,63))return false;
  if(x.contour!==undefined&&x.contour!==true)return false;
  if([x.warp,x.blend,x.feedback].some(v=>v!==undefined&&!finite(v,[0,100])))return false;
  if(x.crossover!==undefined&&!finite(x.crossover,[100,2000]))return false;
  if(x.time!==undefined&&!finite(x.time,[24,1000])&&!finite(x.time,[-4,-.0625]))return false;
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
function extendedVoice(s:CharacterState):boolean {
  return !!s.contour||f32(s.character)>100||s.warp!==undefined||s.blend!==undefined||f32(s.crossover??250)!==250||
    s.time!==undefined||s.feedback!==undefined||!!(s.macroPins&2)&&f32(s.heldMacro[1]!)>18||s.macroAnchors.some(a=>f32(a[1]!)>18);
}
const sizeForFlags=(f:number,extended=false,frozen=false,space=false):number=>f===0?0:HEADER_BYTES+((f&CREATIVE_FORM_FLAG)?(extended?FORM_LAYER_BYTES:FORM_BYTES):0)+((f&CREATIVE_CHARACTER_FLAG)?(space?SPACE_BYTES:frozen?FROZEN_CHARACTER_BYTES:CHARACTER_BYTES):0);
/** Width admission shared with actual native prepared capabilities. Core still validates every field. */
export function compatibleCreativeFxWidth(flags:number,capability:number,width:number):boolean {
  if(flags===0)return width===0;
  if(flags&~CREATIVE_MASK||capability<1)return false;
  const extra=width-sizeForFlags(flags),layers=!!(flags&CREATIVE_FORM_FLAG)&&capability>=2&&extra>=128,frozen=!!(flags&CREATIVE_CHARACTER_FLAG)&&capability>=3&&(extra===4||extra===132);
  const space=!!(flags&CREATIVE_CHARACTER_FLAG)&&capability>=5&&(extra===24||extra===152);
  return width===sizeForFlags(flags,layers,frozen,space);
}
export function encodeCreativeFx(s:CreativeFxState):ArrayBuffer {
  const flags=creativeFlags(s),extended=!!s.granular&&hasExtendedForm(s.granular),frozen=s.reverb?.freeze===true,space=!!s.reverb&&extendedVoice(s.reverb),size=sizeForFlags(flags,extended,frozen,space),buf=new ArrayBuffer(size);if(!size)return buf;
  const d=new DataView(buf);let p=0;const u=(v:number)=>{d.setUint32(p,v,true);p+=4},f=(v:number)=>{d.setFloat32(p,v,true);p+=4};
  u(KFX1);u(CREATIVE_VERSION);u(size);u(flags);
  if(s.granular){const g=s.granular;u(extended?KGF2:KGF1);u(extended?2:1);u(extended?FORM_LAYER_BYTES:FORM_BYTES);
    [g.form,g.timeMs,g.activity,g.repeats,g.shape,g.space,g.filter].forEach(f);u(g.variant);u(g.echoOverrideMask);
    [g.echoTimeMs,g.echoAmount,g.echoFeedback,...g.rates,g.reverbPreEcho,g.follow].forEach(f);
    if(extended)for(const l of g.layers??Array.from({length:4},emptyFormLayer)){u(l.mask);u(l.direction);[l.position,l.lengthMs,l.renewalMs,l.motion,l.scatter,l.offset].forEach((v,i)=>{if(l.mask&(2<<i))f(v);else u(0)});}}
  if(s.reverb){const r=s.reverb;u(space?KRC3:frozen?KRC2:KRC1);u(space?3:frozen?2:1);u(space?SPACE_BYTES:frozen?FROZEN_CHARACTER_BYTES:CHARACTER_BYTES);u(r.macroPins);u(r.advPins);f(r.character);
    r.macroAnchors.forEach(a=>a.forEach(f));r.advAnchors.forEach(a=>a.forEach(f));
    r.heldMacro.forEach((v,i)=>{if(r.macroPins&(1<<i))f(v);else u(0)});r.heldAdv.forEach((v,i)=>{if(r.advPins&(1<<i))f(v);else u(0)});
    if(space){
      u(Number(frozen)|(r.contour?2:0));
      [r.warp??-1,r.blend??-1,r.crossover??250,r.time??0,r.feedback??-1].forEach(f);
    }else if(frozen)u(1);}
  if(p!==size)throw new Error('Creative FX width mismatch');return buf;
}
export function decodeCreativeFx(bytes:ArrayBuffer|ArrayBufferView):CreativeFxState {
  const d=ArrayBuffer.isView(bytes)?new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength):new DataView(bytes);const n=d.byteLength;
  if(n===0)return {};if(n<HEADER_BYTES||n>CREATIVE_MAX_BYTES)throw new Error('Creative FX width');
  let p=0;const u=()=>{const v=d.getUint32(p,true);p+=4;return v},f=()=>{const v=d.getFloat32(p,true);p+=4;return v};
  if(u()!==KFX1||u()!==CREATIVE_VERSION||u()!==n)throw new Error('Creative FX header');const flags=u();
  if(!flags||(flags&~CREATIVE_MASK))throw new Error('Creative FX flags');const extra=n-sizeForFlags(flags),extended=!!(flags&CREATIVE_FORM_FLAG)&&extra>=128,frozen=!!(flags&CREATIVE_CHARACTER_FLAG)&&(extra===4||extra===132);const space=!!(flags&CREATIVE_CHARACTER_FLAG)&&(extra===24||extra===152);if(sizeForFlags(flags,extended,frozen,space)!==n)throw new Error('Creative FX width');const out:CreativeFxState={};
  if(flags&CREATIVE_FORM_FLAG){if(u()!==(extended?KGF2:KGF1)||u()!==(extended?2:1)||u()!==(extended?FORM_LAYER_BYTES:FORM_BYTES))throw new Error('Form header');
    const g:FormState={form:f(),timeMs:f(),activity:f(),repeats:f(),shape:f(),space:f(),filter:f(),variant:u(),echoOverrideMask:u(),echoTimeMs:f(),echoAmount:f(),echoFeedback:f(),rates:Array.from({length:4},f),reverbPreEcho:f(),follow:f()};
    if(extended){const layers=Array.from({length:4},()=>({mask:u(),direction:u(),position:f(),lengthMs:f(),renewalMs:f(),motion:f(),scatter:f(),offset:f()}));if(!layers.every(l=>validFormLayer(l)&&formLayerKeys.every((k,i)=>(l.mask&(1<<i))||Object.is(l[k],0))))throw new Error('Invalid Form layer');if(layers.some(l=>l.mask))g.layers=layers;}
    if(!validForm(g)||hasExtendedForm(g)!==extended)throw new Error('Invalid Form state');out.granular=g;}
  if(flags&CREATIVE_CHARACTER_FLAG){if(u()!==(space?KRC3:frozen?KRC2:KRC1)||u()!==(space?3:frozen?2:1)||u()!==(space?SPACE_BYTES:frozen?FROZEN_CHARACTER_BYTES:CHARACTER_BYTES))throw new Error('Character header');
    const x:CharacterState={revision:1,macroPins:u(),advPins:u(),character:f(),macroAnchors:Array.from({length:3},()=>Array.from({length:7},f)),advAnchors:Array.from({length:3},()=>Array.from({length:6},f)),heldMacro:[],heldAdv:[]};
    const readHeld=(count:number,mask:number)=>Array.from({length:count},(_,i)=>{if(mask&(1<<i))return f();if(u()!==0)throw new Error('Invalid dormant Character data');return 0});x.heldMacro=readHeld(7,x.macroPins);x.heldAdv=readHeld(6,x.advPins);
    if(space){
      const bits=u();if(bits>3)throw new Error('Invalid Character flags');
      if(bits&1)x.freeze=true;if(bits&2)x.contour=true;
      const warp=f(),blend=f(),cross=f(),time=f(),feedback=f();
      if(warp!==-1)x.warp=warp;if(blend!==-1)x.blend=blend;if(cross!==250)x.crossover=cross;
      if(time!==0)x.time=time;if(feedback!==-1)x.feedback=feedback;
    }else if(frozen){if(u()!==1)throw new Error('Invalid Freeze latch');x.freeze=true;}
    if(!validCharacter(x)||extendedVoice(x)!==space)throw new Error('Invalid Character state');out.reverb=x;}
  if(p!==n||creativeFlags(out)!==flags)throw new Error('Creative FX trailing bytes');return out;
}
const lerp=(a:number,b:number,t:number)=>t<=0?a:t>=1?b:a+(b-a)*t;
const logLerp=(a:number,b:number,t:number)=>t<=0?a:t>=1?b:Math.exp(lerp(Math.log(a),Math.log(b),t));
export interface CharacterTargets {macro:number[]; advanced:number[]; warp:number; blend:number; timeMs:number; linger:number}
const nebulaMacro=[92,40,45,75,-15,50,0],nebulaAdvanced=[97,.95,100,.25,40,.58];
export function resolveCharacter(s:CharacterState,bpm=120):CharacterTargets {
  if(!validCharacter(s))throw new Error('Invalid Character state');
  const a=s.character<=50?0:s.character<=100?1:2,t=(s.character-50*a)/50;
  const endMacro=s.macroAnchors[a+1]??nebulaMacro,endAdv=s.advAnchors[a+1]??nebulaAdvanced;
  const macro=macroNames.map((_,j)=>s.macroPins&(1<<j)?s.heldMacro[j]!:(j===1?logLerp:lerp)(s.macroAnchors[a]![j]!,endMacro[j]!,t));
  const longest=[127,199,353.7813,400];
  const natural=lerp(longest[a]!,longest[a+1]!,t)*(.58+.42*macro[0]!/92);
  const timeMs=s.time===undefined?natural:s.time>0?s.time:Math.min(1000,Math.max(24,-s.time*60000/Math.max(1,bpm)));
  if(s.feedback!==undefined)macro[1]=s.feedback>=100?120:Math.min(120,Math.max(.4,-.003*timeMs/Math.log10(Math.max(.000001,s.feedback/100))));
  const bloom=macro[3]!,decay=macro[1]!;
  const contour=s.contour?1:Math.max(0,(s.character-100)/50,Math.min(1,(decay-18)/8));
  const blend=s.blend??lerp(Math.min(1,Math.max(0,.5-bloom/20)),Math.max(0,-bloom/100),contour)*100;
  const linger=contour*Math.min(1,Math.max(0,(decay-6)/12));
  const advanced=advancedNames.map((_,j)=>{
    if(s.advPins&(1<<j))return s.heldAdv[j]!;
    let v=lerp(s.advAnchors[a]![j]!,endAdv[j]!,t);
    if(j===4)v=lerp(v,Math.max(v,40),linger);
    if(j===5)v=Math.max(.15,Math.min(1,v*2**(macro[4]!/95)));
    return v;
  });
  return {macro,advanced,warp:s.warp??65,blend,timeMs,linger};
}
export function holdCharacter(s:CharacterState,key:CharacterMacro|CharacterAdvanced,value:number|null):CharacterState {
  if(!validCharacter(s))throw new Error('Invalid Character state');const a=cloneCharacter(s),m=macroNames.indexOf(key as CharacterMacro),i=m>=0?m:advancedNames.indexOf(key as CharacterAdvanced),bounds=m>=0?macroBounds:advancedBounds;if(i<0)throw new Error('Unknown Character parameter');if(value!==null&&!finite(value,bounds[i]!))throw new Error('Invalid Character physical value');
  if(m===0)delete a.time;
  if(m===1)delete a.feedback;
  const held=m>=0?a.heldMacro:a.heldAdv;held[i]=value??0;if(m>=0)a.macroPins=value===null?a.macroPins&~(1<<i):a.macroPins|(1<<i);else a.advPins=value===null?a.advPins&~(1<<i):a.advPins|(1<<i);return a;
}
export function followAllCharacter(s:CharacterState):CharacterState {const a=cloneCharacter(s);a.macroPins=a.advPins=0;a.heldMacro.fill(0);a.heldAdv.fill(0);delete a.warp;delete a.blend;delete a.crossover;delete a.feedback;delete a.time;return a}
export function calibratedCharacter(id:number):CharacterState {
  if(!integer(id,17))throw new Error('Unknown Character preset');
  const s=createCharacter();
  if(id===13)return {...s,character:150};
  if(id===14)return holdCharacter({...s,character:150,warp:85},'decay',120);
  if(id>=15){
    const j=id-15;
    const voice=holdCharacter(holdCharacter({...s,character:[138,120,50][j]!,contour:true},'decay',[90,42,18][j]!),'bloom',[-100,-65,-50][j]!);
    return id===16?holdCharacter(voice,'density',90):voice;
  }
  const anchor=id<3?0:id<6?1:2;s.character=anchor*50;const rows:Record<number,number[]>={1:[41,3.53,40,30,6,18,8],2:[55,5.13,55,24,-5,26,18],3:[43,3.7,78,22,8,18,16],5:[76,7.10,94,12,-14,34,31]};if(rows[id])s.macroAnchors[anchor]=[...rows[id]!];if(id===1)s.advAnchors[0]![0]=67;if(id===2)s.advAnchors[0]![0]=82;
  if(id<6){const m=s.macroAnchors[anchor]!,a=s.advAnchors[anchor]!;m[2]=[60,70,50,10,80,90][id]!;m[6]=[0,12.5,4.3,16.7,23,30][id]!;a[1]=[3.16543/3.29601,3.50121/3.53163,4.70075/5.12742,3.10083/3.70042,5.13155/4.82213,6.74588/7.09903][id]!;a[5]=[2.32568/3.29601,2.16732/3.53163,2.84166/5.12742,2.1898/3.70042,2.4631/4.82213,2.81532/7.09903][id]!/2**(m[4]!/95);}
  if(id>=7){s.macroPins|=8;s.heldMacro[3]=id===7?-10:id===8?-50:id===10?-100:-80;}if(id===11)s.macroAnchors[2]![0]=60;if(id===12)s.advAnchors[2]![4]=40;return s;
}
/** Local compare/morph does not own Return, sends, routing, or the renderer flag. */
export function morphCharacter(a:CharacterState,b:CharacterState,t:number,bpmA=120,bpmB=bpmA):CharacterState {
  if(!validCharacter(a)||!validCharacter(b)||!Number.isFinite(t)||t<0||t>1||a.freeze!==b.freeze)throw new Error('Invalid Character morph or Freeze latch differs');if(t===0)return cloneCharacter(a);if(t===1)return cloneCharacter(b);
  const av=resolveCharacter(a,bpmA),bv=resolveCharacter(b,bpmB);let s=createCharacter();s.character=lerp(a.character,b.character,t);if(a.freeze)s.freeze=true;
  if(a.contour||b.contour)s.contour=true;
  if(a.warp!==undefined||b.warp!==undefined)s.warp=lerp(av.warp,bv.warp,t);
  if(a.blend!==undefined||b.blend!==undefined||a.contour!==b.contour)s.blend=lerp(av.blend,bv.blend,t);
  if(a.crossover!==undefined||b.crossover!==undefined)s.crossover=lerp(a.crossover??250,b.crossover??250,t);
  s.macroAnchors=a.macroAnchors.map((v,k)=>v.map((x,j)=>(j===1?logLerp:lerp)(x,b.macroAnchors[k]![j]!,t)));
  s.advAnchors=a.advAnchors.map((v,k)=>v.map((x,j)=>lerp(x,b.advAnchors[k]![j]!,t)));
  macroNames.forEach((k,j)=>{if(((a.macroPins|b.macroPins)&(1<<j))||(j===1&&(a.feedback!==undefined||b.feedback!==undefined)))s=holdCharacter(s,k,(j===1?logLerp:lerp)(av.macro[j]!,bv.macro[j]!,t))});
  if(a.time!==undefined&&b.time!==undefined&&a.time<0&&b.time<0)s.time=lerp(a.time,b.time,t);
  else if(a.time!==undefined||b.time!==undefined)s.time=lerp(av.timeMs,bv.timeMs,t);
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
    feedback:s.echoOverrideMask&4?s.echoFeedback:.45*Math.max(0,Math.min(1,(r-.4)/.3))*(1-sp)};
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
