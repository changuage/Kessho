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

test('Nebula and long inverse voices round trip through the extended record', async () => {
  const { compatibleCreativeFxWidth, holdFormLayer } = await import('./coreProductCreativeFx');
  const granular=holdFormLayer(createForm(),0,'direction',3);
  const reverb={...calibratedCharacter(15),time:-.5,warp:33,feedback:95,blend:82,crossover:316,freeze:true as const};
  const bytes=encodeCreativeFx({granular,reverb}),flags=creativeFlags({granular,reverb});
  assert.equal(bytes.byteLength,484);
  assert(!compatibleCreativeFxWidth(flags,4,bytes.byteLength));
  assert(compatibleCreativeFxWidth(flags,5,bytes.byteLength));
  assert.equal(hex(encodeCreativeFx(decodeCreativeFx(bytes))),hex(bytes));
  for (const [offset,value] of [[24,255],[20,101],[16,-2],[12,0],[8,-8],[4,101]] as const) {
    const bad=bytes.slice(0);
    new DataView(bad).setFloat32(bad.byteLength-offset,value,true);
    assert.throws(()=>decodeCreativeFx(bad));
  }
  for(const id of [13,14,15,16,17]){
    const voice=calibratedCharacter(id);
    const raw=encodeCreativeFx({reverb:voice});
    assert.equal(raw.byteLength,272);
    assert.equal(hex(encodeCreativeFx(decodeCreativeFx(raw))),hex(raw));
  }
  assert.equal(resolveCharacter(reverb,120).timeMs,250);
  assert.equal(resolveCharacter(reverb,60).timeMs,500);
  assert.equal(resolveCharacter({...reverb,feedback:100}).macro[1],120);
  assert.equal(resolveCharacter(calibratedCharacter(17)).blend,50);
  assert.equal(resolveCharacter(calibratedCharacter(8)).blend,100);
  assert.equal(resolveCharacter(calibratedCharacter(15)).linger,1);
  assert.equal(resolveCharacter(calibratedCharacter(13)).timeMs,400);
  const mid=morphCharacter(reverb,{...reverb,time:-1,warp:65},.5);
  assert.equal(mid.time,-.75);
  assert.equal(mid.warp,49);
  assert.equal(holdCharacter(reverb,'size',50).time,undefined);
  assert.equal(holdCharacter(reverb,'decay',10).feedback,undefined);
});

test('mixed synchronized and millisecond Character morph resolves actual endpoint tempo',()=>{
 const a={...calibratedCharacter(4),time:-.5}, b={...calibratedCharacter(4),time:250};
 assert.equal(resolveCharacter(a,60).timeMs,500);
 for(const t of [.01,.5,.99])assert.ok(Math.abs(resolveCharacter(morphCharacter(a,b,t,60,60),60).timeMs-(500-250*t))<1e-8);
 assert.equal(resolveCharacter(morphCharacter(a,b,0,60,60),60).timeMs,500);
 assert.equal(resolveCharacter(morphCharacter(a,b,1,60,60),60).timeMs,250);
});
