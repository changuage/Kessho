import { collect, score } from './rhythm.js';
// Capture at scheduling time. UI redraws and look-ahead previews cannot write takes.
export function performanceClock(state, onCommit) {
  let bars = [],
    cache,
    heads = [],
    last = -1,
    armed = null;
  const reset = () => {
    bars = [];
    cache = null;
    heads = [];
    last = -1;
    armed = null;
  };
  function project(bar) {
    if (cache?.bar !== bar) cache = { bar, rows: score(state(), bar, heads) };
    return cache.rows;
  }
  function render(bar, j) {
    const s = state();
    if (j === 0) {
      if (last >= 0) heads = bars.at(-1)?.end || [];
      if (armed && armed.cells.length === armed.size) {
        const t = armed;
        armed = null;
        onCommit(t, bar);
      }
      cache = null;
      bars.push({
        bar,
        parts: s.parts.map(() => []),
        origins: s.parts.map((p) => (p.mode === 'Flux' ? p.voice : -1)),
        end: [],
      });
      if (bars.length > 9) bars.shift();
    }
    last = bar * 16 + j;
    const rows = project(bar),
      b = bars.at(-1);
    rows.forEach((row, i) => {
      if (s.parts[i].mode !== 'Flux' || b.origins[i] !== s.parts[i].voice) b.origins[i] = -1;
      collect(row, j, b.parts[i]);
      b.end[i] = row.end;
    });
    if (armed && last >= armed.first) collect(rows[armed.id], j, armed.cells);
    return rows;
  }
  function freeze(id, bar) {
    const s = state(),
      p = s.parts[id];
    if (p.freeze) {
      p.freeze = null;
      cache = null;
      return;
    }
    const rate = p.flux.rate,
      history = bars.filter((b) => b.origins[id] === p.voice && b.parts[id].length === rate).slice(-p.bars);
    let cells = [];
    if (history.length === p.bars) cells = history.flatMap((b) => b.parts[id]);
    else {
      let advance = heads;
      for (let j = 0; j < p.bars; j++) {
        const rows = score(s, bar + j, advance);
        cells.push(...rows[id]);
        advance = rows.map((row) => row.end);
      }
    }
    p.freeze = { start: bar, cells };
    cache = null;
  }
  function arm(id, slot, bar) {
    const p = state().parts[id];
    if (p.freeze) {
      onCommit({ id, slot, cells: p.freeze.cells }, p.freeze.start);
      return;
    }
    armed = { id, slot, first: Math.ceil((last + 1) / 16) * 16, cells: [], size: p.bars * p.flux.rate };
  }
  return {
    get armed() {
      return armed;
    },
    reset,
    project,
    render,
    arm,
    freeze,
    cancel() {
      armed = null;
    },
    invalidate() {
      cache = null;
    },
  };
}
