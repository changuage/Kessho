import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STATE as base } from '../state';
import { getEqBandStates } from '../dynamics/DynamicsVisualizers';
import { frequencyResponse, duck, compressor, transfer, motion, media } from './textureResponse';

test('EQ evaluates the mixed biquad response at the band centre and honors trim', () => {
  const bands = getEqBandStates(
    {
      ...base,
      dynamicsEq1LowGain: 0,
      dynamicsEq1HighGain: 0,
      dynamicsEq1MidGain: 12,
      dynamicsEq1MidFreq: 1200,
    },
    'eq1',
    () => ({ mode: 'single' }),
  );
  assert.ok(Math.abs(frequencyResponse(bands, 1, 0)(1200) - 12) < 0.001);
  assert.ok(Math.abs(frequencyResponse(bands, 0.5, 0)(1200) - 20 * Math.log10((1 + 10 ** 0.6) / 2)) < 0.001);
  assert.equal(frequencyResponse(bands, 0, -3)(1200), -3);
});

test('compressor transfer honors knee, bypass mix, attack and release', () => {
  const s = {
    ...base,
    endCompMix: 1,
    endCompThreshold: -24,
    endCompKnee: 0,
    endCompRatio: 4,
    endCompMakeup: 1,
    endCompAutoMakeup: 0,
  };
  assert.equal(compressor(s).output(-30), -30);
  assert.equal(compressor(s).output(-4), -19);
  assert.equal(compressor({ ...s, endCompMix: 0 }).output(-4), -4);
  assert.ok(compressor({ ...s, endCompKnee: 12 }).output(-24) < -24);
  const fast = compressor({ ...s, endCompAttackMs: 1, endCompReleaseMs: 30 }).recovery;
  const slow = compressor({ ...s, endCompAttackMs: 25, endCompReleaseMs: 600 }).recovery;
  assert.ok(fast[10]! < slow[10]! && fast[400]! > slow[400]!);
});

test('key weights, attack, hold, release and wet amount govern ducking', () => {
  const s = { ...base, sidechainAttackMs: 10, sidechainHoldMs: 30, sidechainReleaseMs: 100 };
  const result = duck(s, 'A');
  assert.equal(result(0), 0);
  assert.ok(result(10) < result(5));
  assert.equal(result(10), result(40));
  assert.ok(result(140) > result(40));
  assert.equal(duck({ ...s, sidechainMix: 0 }, 'A')(10), 0);
  assert.equal(duck({ ...s, sidechainKeyAWeight: 0 }, 'A')(10), 0);
  assert.equal(duck(s, 'B')(10), 0);
});
test('all saturation modes are linear at zero drive and change with tone and bias at working drive', () => {
  for (const mode of ['clean', 'tape', 'tube', 'diode', 'fold'] as const) {
    assert.equal(transfer(mode, 0, 0.2, 0.9)(0.25), 0.25);
    const v = transfer(mode, 0.6, 0.5, 0.5)(0.25);
    assert.notEqual(transfer(mode, 0.6, 0.8, 0.5)(0.25), v);
    assert.notEqual(transfer(mode, 0.6, 0.5, 0.2)(0.25), v);
  }
});
test('delay preview respects the head limits and the media probe is repeatable', () => {
  const s = {
    ...base,
    driftEnabled: true,
    driftMix: 0.6,
    driftDepth: 0.8,
    erosionMix: 0.7,
    erosionAge: 0.7,
    erosionAlias: 0.75,
  };
  const { delay } = motion(s);
  for (let i = 0; i < 200; i++)
    for (const limit of [-1, 0, 1]) {
      const ms = delay(i / 50, false, limit);
      assert.ok(ms >= 3 && ms <= 75);
    }
  const a = media(s);
  assert.deepEqual(a.samples, media(s).samples);
  assert.notDeepEqual(a.samples, media({ ...s, erosionAlias: 0 }).samples);
  assert.ok(a.cutoff < media({ ...s, erosionAge: 0 }).cutoff);
});

test('stereo Drift uses the actual profile bounds, independent widths and a zero-depth delay', async () => {
  const {stereoMotion} = await import('./textureResponse');
  const state={...base,textureModel:'uncolored' as const,driftMode:'shallowWater' as const,driftDepth:.58,driftRate:.7};
  const m=stereoMotion(state);
  assert.equal(m.span, .58*9);
  const a=stereoMotion({...state,driftDepth:0});
  assert.equal(a.delay(0),0);assert.equal(a.delay(3,true),0);
  const linked=stereoMotion({...state,driftStereo:0});
  let delta=0;
  for(let i=0;i<100;i++){
    const t=i*.04;assert.ok(m.delay(t)>=m.center-m.span-1e-8 && m.delay(t)<=m.center+m.span+1e-8);
    assert.equal(linked.delay(t),linked.delay(t,true));delta+=Math.abs(m.delay(t)-m.delay(t,true));
  }
  assert.ok(delta>0.1);
});

test('V2 media profiles alter spectral response and only explicit Digital can sample/hold', async()=>{
  const {stereoMedia}=await import('./textureResponse');
  const state={...base,erosionMix:1,erosionAge:.8,erosionAlias:1,erosionGeneration:.4};
  const analog=['uncolored','reel','cassette','vhs','copies'] as const;
  const responses=analog.map(textureModel=>stereoMedia({...state,textureModel}));
  assert.equal(new Set(responses.map(r=>r.cutoff)).size,5);
  for(const response of responses) assert.equal(response.quantize,false);
  const digital=stereoMedia({...state,textureModel:'digital'});
  assert.equal(digital.quantize,true);assert.equal(digital.bits,8);assert.ok(digital.ratio<.15);
  assert.notDeepEqual(digital.samples,responses[0]!.samples);
});

test('legacy mode IDs preserved and explicit stereo medium and profile encode without collisions', async()=>{
  const {dynamicsDriftModeId,TEXTURE_MODELS}=await import('../../audio/CoreProductModeIds');
  const profiles=['clean','abyssWater','shallowWater'];
  const ids=new Set<number>();
  for(let i=0;i<profiles.length;i++){
    assert.equal(dynamicsDriftModeId(profiles[i]),i);assert.equal(dynamicsDriftModeId(profiles[i],'legacy'),i);
    for(let n=0;n<TEXTURE_MODELS.length;n++){const id=dynamicsDriftModeId(profiles[i],TEXTURE_MODELS[n]);assert.equal(id,3+n*3+i);ids.add(id);}
  }
  assert.equal(ids.size,18); assert.equal(dynamicsDriftModeId('shallowWater','invalid'),2);
});

test('saturation model shows complementary spectral tilt and no biased DC at origin',()=>{
  for(const mode of ['clean','tape','tube','diode','fold'] as const){
    const high=transfer(mode,.6,1,.5,'high'),low=transfer(mode,.6,1,.5,'low'),flat=transfer(mode,.6,.5,.5);
    assert.ok(high(.03)>flat(.03)&&low(.03)<flat(.03));
    for(const bias of [0,.2,.7,1]){assert.equal(transfer(mode,.8,.2,bias,'high')(0),0);assert.equal(transfer(mode,.8,.2,bias,'low')(0),0);}
  }
});
