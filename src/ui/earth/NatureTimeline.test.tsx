import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_STATE } from '../state';
import { NATURE_SLOT_KEYS } from '../../audio/natureSlots';
import { natureSampleDefinition } from '../../audio/natureSampleCatalog';
import { naturePreview, NatureTimeline } from './NatureTimeline';

const slot = NATURE_SLOT_KEYS[0]!;
const state = { ...DEFAULT_STATE, nature1SliceDuration: 22, nature1SliceDensity: 0.38 };

test('Density changes the spacing of the same slices on a common time axis', () => {
  const preview = (density: number) => naturePreview({ ...state, nature1SliceDensity: density }, slot, 120);
  const sparse = preview(0),
    handoff = preview(0.25),
    normal = preview(0.38),
    dense = preview(1);
  assert.equal(sparse[0]!.startTime, 0);
  assert.ok(sparse[1]!.startTime > sparse[0]!.endTime);
  assert.equal(handoff[0]!.endTime - handoff[1]!.startTime, 5);
  assert.ok(handoff[1]!.startTime > normal[1]!.startTime);
  assert.ok(normal[1]!.startTime > dense[1]!.startTime);
  assert.equal(dense[0]!.outputDuration, sparse[0]!.outputDuration);
  assert.equal(dense[1]!.offset, sparse[1]!.offset);
  assert.ok(dense.length > sparse.length);
});
test('Both slots respect playback rate, recording length and the renderer overlap cap', () => {
  for (const keys of NATURE_SLOT_KEYS.slice(0, 2)) {
    const short = naturePreview(
      { ...state, [keys.sliceDurationKey]: 3, [keys.sliceDensityKey]: 1 },
      keys,
      30,
    );
    const duration = short[0]!.outputDuration;
    assert.ok(Math.abs(short[1]!.startTime - duration * 0.58) < 1e-8);
    assert.ok(Math.abs(duration * short[0]!.totalRate - 3) < 1e-8);
    const sample = natureSampleDefinition(state[keys.sampleIdKey], keys.slot);
    const long = naturePreview({ ...state, [keys.sliceDurationKey]: sample.durationSeconds }, keys, 360);
    assert.equal(long[0]!.bufferDuration, sample.durationSeconds - 0.05);
    assert.ok(long[0]!.outputDuration > duration);
  }
});
test('The preview shows actual gaps and overlaps and does not drift during playback', () => {
  function draw(density: number) {
    return renderToStaticMarkup(
      <svg>
        <NatureTimeline
          state={{ ...state, nature1SliceDensity: density }}
          slots={[slot]}
          mini={false}
          clipId="test"
        />
      </svg>,
    );
  }
  assert.match(draw(0), /First gap 1.25 s/);
  assert.match(draw(0.25), /First overlap 5.00 s/);
  assert.doesNotMatch(draw(1), /fragment|NaN|Infinity/);
  assert.equal(draw(0.38), draw(0.38));
});
