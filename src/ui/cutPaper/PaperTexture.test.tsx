import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_STATE } from '../state';
import { PaperTexture, TextureCompatibility, OriginalTextureAuthoringNotice } from './PaperTexture';
import { EROSION_MOD_MATRIX_KEYS } from '../dynamics/dynamicsPresets';

const presets = {
  driftEnabled: 'Drift',
  erosionEnabled: 'Erosion',
  dynamicsSaturationEnabled: 'Saturator',
  dynamicsEq1Enabled: 'EQ 1',
  endCompEnabled: 'Compressor',
  dynamicsEq2Enabled: 'EQ 2',
  sidechainEnabled: 'Sidechain',
  masterSaturationEnabled: 'Master sat',
};
const engines = Object.keys(presets) as (keyof typeof presets)[];
function render(active: (keyof typeof presets)[], changes: Partial<typeof DEFAULT_STATE> = {}) {
  const flags = Object.fromEntries(engines.map((key) => [key, active.includes(key)]));
  return renderToStaticMarkup(
    <PaperTexture
      state={{ ...DEFAULT_STATE, ...flags, ...changes }}
      onParamChange={() => {}}
      onSelectChange={() => {}}
      enable={() => {}}
      sliderProps={() => ({ mode: 'single' })}
      presets={presets}
      groupPresets={{ Degrade: 'Group preset', Dynamics: null, Master: null }}
      render={(c) => <span key={c.key} data-control={c.key} />}
      SliderComponent={({ paramKey }) => <span data-control={paramKey} />}
    />,
  );
}

test('all eight switches stay available with the paired editors regardless of activation', () => {
  for (const active of [[], [engines[0]!], engines]) {
    const html = render(active);
    assert.equal(html.match(/role="switch"/g)?.length, 8);
    assert.equal(html.match(/aria-checked="true"/g)?.length ?? 0, active.length);
    assert.equal(html.match(/class="cp-print-pick"[^>]*aria-pressed="true"/g)?.length, 1);
    assert.equal(html.match(/<article/g)?.length, 2);
    assert.equal(html.match(/class="cp-print"/g)?.length, 8);
    assert.match(html, /Group preset/);
    assert.doesNotMatch(html, /NaN|undefined|Edit rack|Move Drift|Fold Drift/);
    for (const name of Object.values(presets)) assert.ok(html.includes('aria-label="Edit ' + name + '"'));
    for (const key of ['driftDepth', 'driftRate', 'driftStereo', 'driftMix', 'degradeHp', 'degradeLp'])
      assert.equal(html.split('data-control="' + key + '"').length, 2, key);
  }
});

test('each engine opens its own controls and responds to parameter changes', () => {
  const changes: Partial<typeof DEFAULT_STATE>[] = [
    { driftDepth: 0.59, driftRate: 0.81 },
    { erosionAge: 0.85 },
    { dynamicsSaturationDrive: 0.78 },
    { dynamicsEq1MidGain: -9 },
    { endCompThreshold: -37, endCompRatio: 7 },
    { dynamicsEq2MidGain: 8 },
    { sidechainThreshold: -22, sidechainRatio: 4 },
    { masterSaturationDrive: 0.65 },
  ];
  const figure = (html: string) => html.match(/data-focused="true".*?(<figure.*?<\/figure>)/s)?.[1];
  engines.forEach((key, i) => {
    const html = render([key]);
    assert.ok(html.includes('aria-label="' + presets[key] + ' editor"'));
    assert.ok(figure(html));
    assert.notEqual(figure(html), figure(render([key], changes[i])));
    assert.equal(html.includes('data-control="degradeHp"'), i < 2);
    const controls = [...html.matchAll(/data-control="(.*?)"/g)].map((m) => m[1]);
    assert.equal(new Set(controls).size, controls.length);
    assert.equal(controls.length, [60, 60, 6, 24, 25, 24, 25, 6][i]);
    assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  });
});

test('filter types expose only parameters that affect the selected band', () => {
  const html = render(['dynamicsEq1Enabled'], {
    dynamicsEq1LowType: 'highpass',
    dynamicsEq1HighType: 'shelf',
  });
  assert.match(html, /dynamicsEq1LowQ/);
  assert.doesNotMatch(html, /dynamicsEq1LowGain|dynamicsEq1LowSlope|dynamicsEq1HighQ/);
  assert.match(html, /dynamicsEq1HighSlope/);
});

test('either selection opens its exact pair in fixed left-to-right order', () => {
  for (const [a, b] of [
    ['driftEnabled', 'erosionEnabled'],
    ['dynamicsEq1Enabled', 'dynamicsEq2Enabled'],
    ['endCompEnabled', 'sidechainEnabled'],
    ['dynamicsSaturationEnabled', 'masterSaturationEnabled'],
  ] as const) {
    for (const selected of [a, b]) {
      const html = render([selected]);
      const names = [...html.matchAll(/<article [^>]*aria-label="([^"]+) editor"/g)].map((m) => m[1]);
      assert.deepEqual(names, [presets[a], presets[b]]);
      assert.ok(html.includes('data-focused="true" aria-label="' + presets[selected] + ' editor"'));
      assert.equal(html.match(/aria-checked="true"/g)?.length, 1);
    }
  }
});

test('compressor split controls only appear in the two-band mode', () => {
  assert.doesNotMatch(render(['endCompEnabled']), /endCompBandSplit/);
  assert.match(render(['endCompEnabled'], { endCompMode: 'twoBand' }), /endCompBandSplit/);
});

test('each engine print uses one to three cuts and is stable across power changes', () => {
  const prints = (html: string) => [...html.matchAll(/<span class="cp-print".*?<\/span>/gs)].map((m) => m[0]);
  const all = prints(render(engines));
  assert.deepEqual(prints(render([])), all);
  assert.deepEqual(all.map(print => print.match(/data-cut-icon="(.*?)"/)?.[1]),
    ['drift','erosion','eq1','eq2','compressor','sidechain','creativeSaturation','masterSat']);
  assert.deepEqual(all.map(print => print.match(/<path/g)?.length), [1,1,3,3,2,2,1,2]);
});

test('stereo renderer is explicit and preserves legacy choice; analog hides digital-only controls',()=>{
  const legacy=render(['driftEnabled']);
  assert.match(legacy,/Original · legacy/);
  const next=render(['driftEnabled','erosionEnabled'],{textureModel:'cassette',driftDepth:.64});
  assert.match(next,/Stereo delay · ms/); assert.match(next,/3 kHz media probe/);
  assert.match(next,/aria-label="Drift profile"/); assert.match(next,/aria-label="Texture renderer and medium"/);
  assert.doesNotMatch(next,/data-control="erosionAlias"|data-control="erosionDitherAmount"|data-control="driftDiffusion"/);
  const digital=render(['erosionEnabled'],{textureModel:'digital'});
  assert.match(digital,/data-control="erosionAlias"/);assert.match(digital,/data-control="erosionDitherAmount"/);
});

test('all 30 legacy Erosion cells are reachable only with the Original renderer',()=>{
 const original=render(['erosionEnabled'],{textureModel:'legacy'});
 assert.match(original,/Original Erosion modulation matrix/);
 assert.equal(EROSION_MOD_MATRIX_KEYS.length,30);
 for(const k of EROSION_MOD_MATRIX_KEYS) assert.equal(original.split('data-control="'+k+'"').length,2,k);
 for(const medium of ['reel','digital'] as const){
  const stereo=render(['erosionEnabled'],{textureModel:medium});
  assert.doesNotMatch(stereo,/Original Erosion modulation matrix/);
  for(const k of EROSION_MOD_MATRIX_KEYS) assert.ok(!stereo.includes('data-control="'+k+'"'));
 }
});
test('Dynamics parent reflects group power without altering individual editor roster',()=>{
 assert.match(render([],{dynamicsBusEnabled:false}),/aria-label="Dynamics Bus power" aria-pressed="false"/);
 assert.match(render(['dynamicsEq2Enabled'],{dynamicsBusEnabled:false}),/aria-label="Dynamics Bus power" aria-pressed="true"/);
 assert.match(render([],{dynamicsBusEnabled:true}),/aria-label="Dynamics Bus power" aria-pressed="true"/);
});


test('Studio keeps original compatibility secondary and only available while stopped',()=>{
 const renderCompatibility=(studioMode:boolean,legacy:boolean,running:boolean)=>renderToStaticMarkup(
  <TextureCompatibility {...{studioMode,legacy,running}} chooseOriginal={()=>{}} />);
 const stopped=renderCompatibility(true,false,false);
 assert.match(stopped,/<details[^>]*><summary>Compatibility<\/summary>/);
 assert.match(stopped,/<button type="button">Use Original Texture controls<\/button>/);
 assert.doesNotMatch(stopped,/<details[^>]*\bopen=/);
 const live=renderCompatibility(true,false,true);
 assert.match(live,/<button type="button" disabled="">Use Original Texture controls<\/button>/);
 assert.match(live,/Stop playback to change renderer/);
 assert.equal(renderCompatibility(true,true,false),'');
 assert.equal(renderCompatibility(false,false,false),'');
});


test('original Texture has a discoverable explicit stopped-only Studio setup', () => {
  const notice = (studioMode:boolean,legacy:boolean,running:boolean) => renderToStaticMarkup(
    <OriginalTextureAuthoringNotice {...{studioMode,legacy,running}} chooseStudio={()=>{}} />);
  assert.match(notice(true,true,false), /Original Texture compatibility/);
  assert.match(notice(true,true,false), /<button type="button">Set up Studio Texture<\/button>/);
  assert.match(notice(true,true,true), /<button type="button" disabled="">Set up Studio Texture<\/button>/);
  assert.match(notice(true,true,true), /Stop playback/);
  assert.equal(notice(true,false,false),'');
  assert.equal(notice(false,true,false),'');
});
