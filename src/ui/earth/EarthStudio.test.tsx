import { strict as assert } from 'node:assert';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_STATE, QUANTIZATION, type SliderState } from '../state';
import { NATURE_SAMPLE_CATALOG } from '../../audio/natureSampleCatalog';
import { INSECT_ENGINES } from '../../audio/waterPresets';
import { EarthStudio } from './EarthStudio';
import { source, families, groups, filters, earthKit } from './earthStudioModel';

const noop = () => {};
const bank = { read: async () => DEFAULT_STATE, value: '0', options: [], load: noop, select: noop, save: noop, rate: noop };
function render(changes: Partial<SliderState> = {}) {
  const state = {
    ...DEFAULT_STATE,
    ...Object.fromEntries(groups.flat().map((i) => [source(DEFAULT_STATE, i).enabled, false])),
    ...changes,
  };
  return renderToStaticMarkup(
    <EarthStudio
      state={state}
      ds={(key, _label, _color, opt) => <span data-control={key} data-limit={opt?.max} />}
      kit={null}
      water={bank}
      insects={[bank, bank]}
      sliderProps={() => ({ mode: 'single' })}
      isRunning={false}
      onParamChange={noop}
      onSelectChange={noop}
      getEarthTextureDebugState={() => {
        throw Error('No polling during render');
      }}
    />,
  );
}
test('Off rows retain choices and all family sends without displaying inactive sliders', () => {
  const html = render();
  assert.equal(html.match(/class="source off/g)?.length, 10);
  assert.ok(!html.includes('param mini'));
  for (const family of families)
    for (const key of family.mix) assert.ok(html.includes('data-control="' + key + '"'), key);
  for (const slot of ['A', 'B']) assert.ok(html.includes('Water preset ' + slot));
  assert.ok(html.includes('data-control="waterMorph"'));
});
test('Both independent slots offer the whole catalogue and can share one sample', () => {
  for (const sample of NATURE_SAMPLE_CATALOG) {
    const html = render({
      natureMasterEnabled: true,
      nature1Enabled: true,
      nature2Enabled: true,
      nature3Enabled: true,
      nature4Enabled: true,
      nature1SampleId: sample.id,
      nature2SampleId: sample.id,
    });
    const board = html.slice(html.indexOf('class="board"'));
    assert.equal(board.match(/aria-label="Nature \d+ sample"/g)?.length, 2);
    assert.equal(board.split('value="' + sample.id + '" selected=""').length - 1, 2);
    for (const item of NATURE_SAMPLE_CATALOG)
      assert.equal(board.split('value="' + item.id + '"').length - 1, 2);
    assert.ok(!/nature[34]|Nature 0[34]/.test(html));
    for (const n of [1, 2])
      for (const field of ['Level', 'SliceDensity']) assert.ok(board.includes('nature' + n + field));
    assert.ok(html.includes('data-limit="' + sample.durationSeconds + '"'));
    for (const f of filters) assert.ok(html.includes('value="' + f + '"'));
  }
});
test('Every water layer, sample and insect voice opens its full set of real slider keys', () => {
  for (const i of groups.flat()) {
    const r = source(DEFAULT_STATE, i);
    const html = render({ [families[r.g].master]: true, [r.enabled]: true });
    assert.ok(html.includes('<h1>' + r.name + '</h1>'), r.name);
    assert.ok(!/NaN|undefined|Infinity/.test(html), r.name);
    for (const { key } of r.fields) {
      assert.ok(QUANTIZATION[key], key);
      assert.ok(html.includes('data-control="' + key + '"'), key);
    }
  }
  for (const i of [8, 9])
    for (const [id, name] of INSECT_ENGINES.entries()) {
      assert.equal(source({ ...DEFAULT_STATE, insectsEngine: id, insects2Engine: id }, i).name, name);
    }
});
test('Earth kits round-trip slots, routing and editor state without replacing unrelated settings', () => {
  const s = {
    ...DEFAULT_STATE,
    nature1FilterCutoff: 283,
    nature2SliceDensity: 0.71,
    nature3Enabled: true,
    nature4Level: 0.39,
    natureDelayBSend: 0.6,
    waterSurfFoam: 0.42,
    insects2Level: 0.33,
  };
  const data = earthKit.customExtract(s);
  const restored = earthKit.customApply(DEFAULT_STATE, { ...data, masterVolume: 0 });
  assert.deepEqual(restored, s);
  assert.deepEqual(earthKit.customApply(s, { waterEnabled: true }), { ...s, waterEnabled: true });
});
test('Factory kits still set audible slot and insect gates, including legacy ocean filters', () => {
  const s = earthKit.customApply(DEFAULT_STATE, {
    oceanSampleEnabled: true,
    oceanFilterCutoff: 830,
    insects2Enabled: true,
  });
  assert.ok(s.natureMasterEnabled && s.nature1Enabled && s.nature1Level > 0);
  assert.equal(s.nature1FilterCutoff, 830);
  assert.ok(s.insectsMasterEnabled && s.insects2Enabled);
  assert.ok(
    !earthKit.customApply(s, { oceanSampleEnabled: false, insects2Enabled: false }).natureMasterEnabled,
  );
});
