import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_STATE, type SliderState } from '../state';
import { ENGINE_GROUPS } from './engineGroups';
import { reach } from './fan';
import { projectFan } from './fanRouting';
import { computeArmMacros } from './macros';
import { branchSends, PaperBranch, tierGrowth } from './PaperBranch';

const pad = ENGINE_GROUPS.find((engine) => engine.id === 'pad1')!;
function renderPad(changes: Partial<SliderState>, isMirror = false) {
  const { values } = projectFan({
    ...DEFAULT_STATE,
    synthLevel: 0.8,
    pad1DelayASend: 0.4,
    pad1DelayBSend: 0.7,
    ...changes,
  });
  const arm = {
    engine: pad,
    slot: 0,
    isMirror,
    normalizedLevel: values.synthLevel,
    macros: computeArmMacros(pad, values),
  };
  return renderToStaticMarkup(
    <PaperBranch slot={0} arm={arm} dark paper="#111c2a" {...branchSends(pad, values)} />,
  );
}

test('the second tier follows the stem curve over the remaining 30–100% range', () => {
  for (const level of [0, 0.29, 0.3, 0.3001, 0.31, 0.475, 0.65, 1]) {
    const svg = renderPad({ synthLevel: level });
    assert.equal(svg.includes('data-tier="2"'), level > 0.3);
    const t = Math.max(0, (level - 0.3) / 0.7);
    const expected = (reach(t) - reach(0)) / (reach(1) - reach(0));
    assert.ok(Math.abs(tierGrowth(level) - expected) < 1e-12);
  }
  assert.equal(tierGrowth(1), 1);
  assert.doesNotMatch(renderPad({}, true), /data-tier="2"|data-echo/);
});

test('return mixes, bypass and another engine’s sends leave both pad tiers unchanged', () => {
  const reference = renderPad({});
  for (const delayAMix of [0, 0.5, 1])
    for (const granularDelayMix of [0, 0.5, 1]) {
      assert.equal(
        renderPad({ delayAMix, granularDelayMix, delayAEnabled: true, granularDelayEnabled: true }),
        reference,
      );
    }
  assert.equal(
    renderPad({ delayAEnabled: false, granularDelayEnabled: false, pad2DelayASend: 1, pad2DelayBSend: 1 }),
    reference,
  );
});

test('each send drives its own echo on both tiers with the returns at zero', () => {
  const echoes = (a: number, b: number, key: 'delayA' | 'delayB') => {
    const svg = renderPad({ delayAMix: 0, granularDelayMix: 0, pad1DelayASend: a, pad1DelayBSend: b });
    return svg.match(new RegExp(`<path data-echo="${key}"[^>]+>`, 'g')) ?? [];
  };
  for (const key of ['delayA', 'delayB'] as const) {
    const solo = (send: number) => (key === 'delayA' ? echoes(send, 0, key) : echoes(0, send, key));
    assert.equal(solo(0).length, 0);
    assert.equal(solo(1).length, 2);
    assert.deepEqual(solo(1), echoes(1, 1, key));
    assert.notEqual(solo(0.25)[0], solo(1)[0]);
    assert.notEqual(solo(0.25)[1], solo(1)[1]);
  }
});
