import React, { useRef, useEffect } from 'react';
import { defaults, type Flux } from './flux';
import type { DrumKits } from './drumKits';
const paths = {
  Euclid: [0, 0, 50, 0],
  Drift: [19, 37, 48, 25],
  Circuit: [59, 8, 47, 51],
  Fracture: [75, 65, 57, 79],
  Rupture: [100, 100, 66, 100],
};
export function FluxPanel({
  assigned,
  kits,
  index,
  select,
  update,
  print,
  children,
}: {
  assigned: number;
  kits: DrumKits;
  index: number;
  select: (index: number) => void;
  update: (patch: Partial<Flux>) => void;
  print: () => void;
  children: React.ReactNode;
}) {
  const f = kits[index]?.flux ?? defaults;
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function drag(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = (v: number) => Math.max(0, Math.min(100, Math.round(v * 100)));
    const x = scale((e.clientX - rect.left) / rect.width),
      y = scale((rect.bottom - e.clientY) / rect.height);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => update({ x, y }));
  }
  return (
    <section className="flux-panel" aria-label="Flux controls">
      <div>
        <div className="flux-axis">
          <span>Mutation ↑ {f.y}</span>
          <span>Fracture → {f.x}</span>
        </div>
        <div
          className="flux-map"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag(e);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e);
          }}
        >
          {kits.map(
            (k, i) =>
              Boolean(assigned & (1 << i)) && k.mode === 'flux' &&
              k.flux && (
                <button
                  type="button"
                  key={i}
                  aria-label={'Select Flux ' + (i + 1)}
                  aria-pressed={i === index}
                  style={{ left: k.flux.x + '%', top: 100 - k.flux.y + '%' }}
                  onPointerDown={(e) => {
                    if (i !== index) {
                      e.stopPropagation();
                      select(i);
                    } else {
                      e.stopPropagation();
                      e.currentTarget.parentElement?.setPointerCapture(e.pointerId);
                    }
                  }}
                  onClick={() => select(i)}
                  onKeyDown={(e) => {
                    if (i !== index || !e.key.startsWith('Arrow')) return;
                    e.preventDefault();
                    const axis = e.key === 'ArrowRight' || e.key === 'ArrowLeft' ? 'x' : 'y';
                    update({
                      [axis]: Math.min(
                        100,
                        Math.max(0, f[axis] + (['ArrowUp', 'ArrowRight'].includes(e.key) ? 1 : -1)),
                      ),
                    });
                  }}
                >
                  0{i + 1}
                </button>
              ),
          )}
        </div>
      </div>
      <div className="flux-macros">
        <div className="flux-tools">
          <select
            aria-label="Flux presets"
            value=""
            onChange={(e) => {
              const [x, y, density, tone] = paths[e.target.value as keyof typeof paths];
              update({ x, y, density, tone, burst: x, complexity: Math.max(35, x!) });
            }}
          >
            <option disabled value="">
              Presets
            </option>
            {Object.keys(paths).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <button onClick={() => update({ seed: (f.seed + 1) >>> 0 })}>Reroll</button>
          <button aria-pressed={f.frozen} onClick={() => update({ frozen: !f.frozen })}>
            Freeze
          </button>
        </div>
        <div className="flux-sliders">
          {(
            [
              ['density', 'Density'],
              ['tone', 'Timbre'],
              ['burst', 'Bursts'],
              ['complexity', 'Complexity'],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {label}
              <output>{f[k]}</output>
              <input
                type="range"
                min="0"
                max="100"
                value={f[k]}
                aria-label={label}
                onChange={(e) => update({ [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <div className="flux-tools">
          {children}
          <button className="flux-print" onClick={print} title="Review current projected cycle and choose a destination">
            Print to Steps
          </button>
        </div>
      </div>
    </section>
  );
}
