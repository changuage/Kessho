import assert from 'node:assert/strict';
import test from 'node:test';
import { ENGINE_GROUPS } from './engineGroups';
import { bearing, reach, fanLayout, destinations } from './fan';
import { DEFAULT_STATE } from '../state';
import { projectFan, editReturn, applyPatchGraph, isReturnSend } from './fanRouting';
import { updateFxRoutingGraphFromLegacyParam, type FxRoutingGraphState } from '../../audio/fxRoutingGraph';

test('every destination opens outward, fits at every bearing and leaves separate touch targets', () => {
  for (const size of [250, 304, 370, 475, 550, 650])
    for (const level of [0, 0.5, 1])
      for (let slot = 0; slot < 6; slot++)
        for (const engine of ENGINE_GROUPS) {
          const { s, x, y, points } = fanLayout(size, slot, level, engine.sends);
          const a = bearing(slot),
            u = Math.cos(a),
            v = Math.sin(a);
          assert.equal(points.length, Object.values(engine.sends).filter(Boolean).length);
          for (const p of points) {
            const px = x + u * reach(level) * s + p.dx,
              py = y + v * reach(level) * s + p.dy;
            assert.ok(p.dx * u + p.dy * v > 0);
            assert.ok(
              px >= 22 && py >= 22 && px <= size - 22 && py <= size - 32,
              JSON.stringify({ size, level, slot, px, py }),
            );
            for (const q of points) if (p !== q) assert.ok(Math.hypot(p.dx - q.dx, p.dy - q.dy) >= 44);
          }
        }
});
test('all twelve return sends use the same source and destination as the audio graph', () => {
  const graph: FxRoutingGraphState = { version: 1, edges: [] };
  let count = 0;
  for (const engine of ENGINE_GROUPS)
    for (const destination of destinations) {
      const key = engine.sends[destination.key];
      if (!key || !isReturnSend(key)) continue;
      const edited = editReturn(graph, key, 0.63);
      assert.deepEqual(edited, updateFxRoutingGraphFromLegacyParam(graph, key, 0.63));
      const result = projectFan({ ...DEFAULT_STATE, [key]: 0.1, fxRoutingGraph: edited });
      assert.equal(result.values[key], 0.63);
      count++;
    }
  assert.equal(count, 12);
});
test('feedback, mute, modulation and bilateral migration follow Patch rules', () => {
  const graph: FxRoutingGraphState = {
    version: 1,
    edges: [
      { from: 'delayA', to: 'delayB', amount: 0.3, mode: 'walk', min: 0.1, max: 0.5 },
      { from: 'delayB', to: 'reverb', amount: 0.2, muted: true },
    ],
  };
  const state = { ...DEFAULT_STATE, fxRoutingGraph: graph };
  const projected = projectFan(state);
  for (const key of ['delayBToASend', 'granularDelayReverbSend'] as const) {
    assert.ok(projected.locked.has(key));
    assert.equal(editReturn(graph, key, 0.7), graph);
  }
  assert.equal(projected.sliderModes.delayAToBSend, 'walk');
  assert.deepEqual(projected.dualSliderRanges.delayAToBSend, { min: 0.1, max: 0.5 });
  const next = applyPatchGraph(state, editReturn(graph, 'delayAToBSend', 0.4, { min: 0.2, max: 0.6 }));
  assert.deepEqual(next.fxRoutingGraph.edges[0], { ...graph.edges[0], amount: 0.4, min: 0.2, max: 0.6 });
  assert.equal(next.delayAToBSend, 0);
  assert.equal(next.delayBToASend, 0);
});
