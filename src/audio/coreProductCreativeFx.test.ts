import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calibratedCharacter,createForm,createCharacter,creativeFlags,decodeCreativeFx,encodeCreativeFx,resolveCharacter,holdCharacter,morphCharacter,followAllCharacter,CREATIVE_FORM_FLAG,CREATIVE_CHARACTER_FLAG } from './coreProductCreativeFx';
const hex=(b:ArrayBuffer)=>Buffer.from(b).toString('hex');
const fixture=(name:string)=>new URL('../../cpp/KesshoCore/tests/fixtures/creative-fx/'+name+'.hex',import.meta.url);
const file=process.env.KESSHO_CREATIVE_FIXTURE_PATH??fixture('standard');
test('three native C++ envelope fixtures round-trip exact bytes and legacy absence is byte-free',()=>{
 assert.equal(encodeCreativeFx({}).byteLength,0);assert.deepEqual(decodeCreativeFx(new ArrayBuffer(0)),{});assert.ok(file,'native fixture path required');
 for(const row of readFileSync(file,'utf8').trim().split('\n')){const b=Buffer.from(row,'hex'),s=decodeCreativeFx(b);assert.equal(hex(encodeCreativeFx(s)),row);assert.ok([CREATIVE_FORM_FLAG,CREATIVE_CHARACTER_FLAG,CREATIVE_FORM_FLAG|CREATIVE_CHARACTER_FLAG].includes(creativeFlags(s)))}
});
test('strict envelope and canonical dormant fields',()=>{
 const s={granular:createForm(),reverb:createCharacter()};const full=new Uint8Array(encodeCreativeFx(s));let refused=0;
 for(let n=1;n<full.length;n++){assert.throws(()=>decodeCreativeFx(full.subarray(0,n)));refused++}
 for(const pos of [0,4,8,12,16,20,24,100,104,108,112,116,280]){const bad=full.slice();new DataView(bad.buffer).setUint32(pos,0xffffffff,true);assert.throws(()=>decodeCreativeFx(bad));refused++}
 assert.throws(()=>encodeCreativeFx({granular:{...s.granular,rates:[1,1,1,1,1]}}));assert.throws(()=>encodeCreativeFx({reverb:{...s.reverb,character:NaN}}));assert.ok(refused>340);
});
test('thirteen measured-target candidate curves and continuous pin ownership',()=>{
 for(let i=0;i<13;i++){const a=calibratedCharacter(i),b=holdCharacter(a,'decay',10);for(let c=0;c<=100;c++){const s={...b,character:c};assert.equal(resolveCharacter(s).macro[1],10);assert.notEqual(encodeCreativeFx({reverb:s}).byteLength,0);assert.equal(resolveCharacter(followAllCharacter(s)).macro.length,7)}}
 const a=holdCharacter(calibratedCharacter(4),'bloom',-80),b=calibratedCharacter(6);
 assert.equal(resolveCharacter(morphCharacter(a,b,0)).macro[3],-80);assert.equal(resolveCharacter(morphCharacter(a,b,1)).macro[3],86);
 for(let t=0;t<=100;t++){const x=morphCharacter(a,b,t/100);assert.ok(Math.abs(resolveCharacter(x).macro[3]! -(-80+166*t/100))<1e-8);const saved=decodeCreativeFx(encodeCreativeFx({reverb:x})).reverb!;assert.ok(Math.abs(resolveCharacter(saved).macro[3]!-resolveCharacter(x).macro[3]!)<1e-5)}
});

test('actual KGF2 C++ fixtures round-trip and optional edits preserve independent layer scopes',async()=>{
 const {holdFormLayer,morphForm,emptyFormLayer}=await import('./coreProductCreativeFx');
 const path=process.env.KESSHO_CREATIVE_LAYER_FIXTURE_PATH??fixture('layers');assert.ok(path);
 for(const row of readFileSync(path,'utf8').trim().split('\n')){
  const raw=Buffer.from(row,'hex'),state=decodeCreativeFx(raw);assert.equal(hex(encodeCreativeFx(state)),row);
  assert.equal(state.granular!.layers![0]!.direction,3);assert.equal(state.granular!.layers![2]!.direction,2);
  assert.equal(state.granular!.layers![1]!.mask,0);assert.equal(state.granular!.echoTimeMs,683);
  for(let n=1;n<raw.length;n++)assert.throws(()=>decodeCreativeFx(raw.subarray(0,n)));
  const dormant=Uint8Array.from(raw);dormant[143]=128;assert.throws(()=>decodeCreativeFx(dormant));
  for(const off of [100,104,108,112,116,120,124,128]){const bad=Uint8Array.from(raw);new DataView(bad.buffer).setUint32(off,0xffffffff,true);assert.throws(()=>decodeCreativeFx(bad));}
 }
 const a=createForm(),b=holdFormLayer(holdFormLayer(a,0,'offset',.5),0,'motion',.8);
 assert.deepEqual(b.layers![1],emptyFormLayer());assert.equal(morphForm(a,b,.5).layers![0]!.offset,.25);assert.equal(morphForm(a,b,.5).layers![0]!.motion,.4);
 const c=holdFormLayer(b,0,'offset',null),d=holdFormLayer(c,0,'motion',null);assert.equal(d.layers,undefined);assert.equal(hex(encodeCreativeFx({granular:d})),hex(encodeCreativeFx({granular:a})));
 assert.throws(()=>holdFormLayer(a,0,'direction',4));assert.throws(()=>holdFormLayer(a,0,'lengthMs',NaN));
});

test('actual KRC2 C++ fixtures round-trip and capabilities cannot silently ignore Freeze',async()=>{
 const {compatibleCreativeFxWidth}=await import('./coreProductCreativeFx');
 const path=process.env.KESSHO_CREATIVE_FROZEN_FIXTURE_PATH??fixture('frozen');assert.ok(path);
 for(const row of readFileSync(path,'utf8').trim().split('\n')){
  const raw=Buffer.from(row,'hex'),s=decodeCreativeFx(raw),flags=creativeFlags(s);assert.equal(s.reverb!.freeze,true);assert.equal(hex(encodeCreativeFx(s)),row);
  assert.equal(compatibleCreativeFxWidth(flags,1,raw.length),false);assert.equal(compatibleCreativeFxWidth(flags,2,raw.length),false);assert.equal(compatibleCreativeFxWidth(flags,3,raw.length),true);
  for(let n=1;n<raw.length;n++)assert.throws(()=>decodeCreativeFx(raw.subarray(0,n)));
  for(const v of [0,2,255]){const bad=Uint8Array.from(raw);bad[bad.length-4]=v;assert.throws(()=>decodeCreativeFx(bad));}
  const thaw={...s,reverb:{...s.reverb!}};delete thaw.reverb.freeze;assert.equal(encodeCreativeFx(thaw).byteLength,raw.length-4);
  assert.equal(morphCharacter(s.reverb!,{...s.reverb!,character:100},.5).freeze,true);assert.throws(()=>morphCharacter(s.reverb!,thaw.reverb,.5));
 }
 assert.throws(()=>encodeCreativeFx({reverb:{...createCharacter(),freeze:false} as never}));
});
