import { memo, useMemo, useState, type CSSProperties } from 'react';
import type { FluxCell } from './flux';

type FlowerProps = Pick<FluxCell, 'expression' | 'pitch' | 'morph' | 'distance' | 'nudge' | 'ratchet'> & {
  probability: number;
  pitchHeight: boolean;
  compact: boolean;
  skipped: boolean;
};

const percent = (v: number) => Math.round(v * 100) + '%';

// The prototype's 44 × 70 drawing. Each ratchet is a separate, equally spaced
// attack in the drum engine, sharing the parent's expression and timbre.
export const FluxFlower = memo(function FluxFlower({
  expression,
  pitch,
  morph,
  distance,
  nudge,
  ratchet,
  probability,
  pitchHeight,
  compact,
  skipped,
}: FlowerProps) {
  if (skipped || probability <= 0) {
    return (
      <svg viewBox="0 0 44 70" aria-hidden="true">
        <circle cx="22" cy="33" r="5" stroke="var(--cp-dim)" strokeWidth="1.6" fill="none" />
      </svg>
    );
  }
  const y = pitchHeight ? Math.min(57, Math.max(10, 34 - pitch)) : 54 - expression * 44;
  const size = ((compact ? 4.7 : 5.8) * (0.65 + 0.4 * expression)) / Math.max(1, Math.sqrt(ratchet) * 0.65);
  const colour = 'rgb(' + [191 - 80 * morph, 108 - 32 * morph, 31 + 123 * morph].map(Math.round).join(' ') + ')';
  // A positive nudge moves the tip to the right. Keep the whole bloom inside its cell.
  const shift = nudge * (ratchet === 1 ? 24 : 10);
  return (
    <svg
      viewBox="0 0 44 70"
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="currentColor"
      style={{ '--bud': colour } as CSSProperties}
    >
      <g opacity={1 - distance * 0.68}>
        {Array.from({ length: ratchet }, (_, i) => {
          const x = ((i + 0.5) * 44) / ratchet;
          const tip = Math.min(39, Math.max(5, x + shift));
          const bend = tip - x;
          return (
            <g key={i}>
              <path
                d={'M' + x + ' 64q' + -bend * 0.55 + ' -16 ' + bend + ' ' + (y - 64)}
                stroke="currentColor"
                fill="none"
                strokeWidth={ratchet > 2 ? 1.15 : 1.55}
              />
              {expression > 0.49 && ratchet === 1 && (
                <path
                  transform={'translate(' + x + ' 58) scale(1 ' + Math.min(1, (60 - y) / 22) + ')'}
                  d="M0 0q-7 -4-8 -17 7 8 8 17m0-7q1-8 7-13l-7 16Z"
                />
              )}
              {i === 0 && probability < 1 && (
                <circle
                  cx={tip}
                  cy={y}
                  r={Math.min(9, tip - 1)}
                  fill="none"
                  stroke="var(--cp-sage)"
                  strokeWidth="1.7"
                  pathLength="100"
                  strokeDasharray={probability * 100 + ' 100'}
                  transform={'rotate(-90 ' + tip + ' ' + y + ')'}
                />
              )}
              <ellipse
                className="flux-bud"
                cx={tip}
                cy={y}
                rx={size * 0.8}
                ry={size * 1.32}
                transform={'rotate(' + (i % 2 ? -26 : 28) + ' ' + tip + ' ' + y + ')'}
                fill="var(--bud)"
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
});

interface StripProps {
  cells: FluxCell[];
  index: number;
  playhead: number;
  selected: boolean;
  pitchHeight: boolean;
  probability: number;
  voiceMorph: number;
  voiceDistance: number;
  timbre: boolean;
  select: (index: number) => void;
}

export const FluxStrip = memo(function FluxStrip({
  cells,
  index,
  playhead,
  selected,
  pitchHeight,
  probability,
  voiceMorph,
  voiceDistance,
  timbre,
  select,
}: StripProps) {
  const [detail, setDetail] = useState<number | null>(null);
  const compact = !selected;
  // Keep the drawings and accessible descriptions stable while the playhead advances.
  const steps = useMemo(
    () =>
      cells.map((cell) => {
        const { active, skipped, expression, nudge, ratchet } = cell;
        const morph = timbre ? cell.morph : voiceMorph;
        const distance = timbre ? cell.distance : voiceDistance;
        const pitch = timbre ? cell.pitch : 0;
        const fields = !active
          ? [skipped ? 'Skipped by Flux' : 'Rest']
          : [
              ratchet + (ratchet === 1 ? ' attack' : ' attacks'),
              'Expression ' + percent(expression),
              'Pitch ' + pitch + ' st',
              'Morph ' + percent(morph),
              'Distance ' + percent(distance),
              'Nudge ' + nudge.toFixed(2) + ' steps',
              'Chance ' + percent(probability),
            ];
        const flower = (active || skipped) && (
          <FluxFlower
            {...{ expression, pitch, morph, distance, nudge, ratchet, probability, compact, skipped }}
            pitchHeight={!compact && pitchHeight}
          />
        );
        return { active, ratchet, fields, label: fields.join(' · '), flower };
      }),
    [cells, timbre, voiceMorph, voiceDistance, probability, compact, pitchHeight],
  );
  const inspected = selected && detail != null && steps[detail] ? detail : null;
  const note = inspected == null ? undefined : steps[inspected];
  return (
    <>
      <div className="flower-strip" data-player="flux" data-expanded={selected}>
        {steps.map(({ active, ratchet, label, flower }, j) => {
          return (
            <button
              type="button"
              className="flower"
              key={j}
              aria-label={'Seq ' + (index + 1) + ' step ' + (j + 1)}
              aria-description={label}
              title={label}
              aria-pressed={active}
              aria-current={playhead === j ? 'step' : undefined}
              data-inspected={inspected === j}
              onClick={() => {
                select(index);
                setDetail(inspected === j ? null : j);
              }}
            >
              {selected && <span className="flux-number">{j + 1}</span>}
              <span className="flux-staff">{flower}</span>
              {selected && <span className="flux-trigger">{active && ratchet > 1 ? '×' + ratchet : ''}</span>}
            </button>
          );
        })}
      </div>
      {inspected != null && note && (
        <div className="flux-detail" role="status">
          <strong>Step {inspected + 1}</strong>
          {note.fields.map((field) => (
            <span key={field}>{field}</span>
          ))}
          <button type="button" aria-label="Close step details" onClick={() => setDetail(null)}>
            ×
          </button>
        </div>
      )}
    </>
  );
});
