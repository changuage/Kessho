import { memo } from 'react';
import { CutIcon } from './cutPaper/CutIcon';
import { DEFAULT_STATE, type SavedPreset } from './state';
import { computeArmAssignments } from './snowflakeV2/engineGroups';
import { reach } from './snowflakeV2/fan';
import { projectFan } from './snowflakeV2/fanRouting';
import { computeArmMacros } from './snowflakeV2/macros';
import { PaperBranch, branchSends } from './snowflakeV2/PaperBranch';
import { PaperCentre } from './snowflakeV2/PaperCentre';

// The paper edge is fixed in local coordinates so its fibres stay still as it expands.
function outline(seed: number) {
  return (
    Array.from({ length: 240 }, (_, i) => {
      const t = (Math.PI * i) / 120;
      const r =
        100 +
        5 * Math.sin(3 * t + seed) +
        2.6 * Math.cos(5 * t - seed) +
        1.4 * Math.cos(17 * t) +
        Math.sin(93 * t + seed);
      return (i ? 'L' : 'M') + (r * Math.cos(t)).toFixed(2) + ' ' + (r * Math.sin(t)).toFixed(2);
    }).join('') + 'Z'
  );
}
const edges = [outline(1), outline(4), outline(8)];

export const JourneyPaperDefs = memo(function JourneyPaperDefs({ texture }: { texture: string }) {
  return (
    <>
      <pattern id="journey-fibres" width="180" height="180" patternUnits="userSpaceOnUse">
        <image href={texture} width="180" height="180" />
      </pattern>
      {edges.map((d, i) => (
        <path key={i} id={'journey-sheet-' + i} d={d} />
      ))}
      <radialGradient id="journey-light">
        <stop stopColor="#fff7d1" />
        <stop offset=".36" stopColor="#ffd289" stopOpacity=".78" />
        <stop offset="1" stopColor="#ffba66" stopOpacity="0" />
      </radialGradient>
    </>
  );
});

export function JourneyPaper({
  radius,
  color,
  breath,
  opacity,
  center = false,
}: {
  radius: number;
  color: string;
  breath: number;
  opacity: number;
  center?: boolean;
}) {
  if (opacity <= 0) return null;
  return (
    <g pointerEvents="none" opacity={opacity} data-journey-breath={breath}>
      {[1.01 + 0.46 * breath, 0.94 + 0.34 * breath, 0.89 + 0.22 * breath].map((scale, i) => {
        const href = '#journey-sheet-' + i;
        return (
          <g key={i} transform={`rotate(${i * 59 - 18}) scale(${(radius * scale) / 100})`}>
            <use href={href} fill={color} opacity={center ? 0.13 : [0.33, 0.6, 0.92][i]} />
            <use href={href} fill="#fff0d6" opacity={center ? 0.025 : i === 1 ? 0.6 : 0.22} />
            <use href={href} fill="url(#journey-fibres)" opacity={center ? 0.12 : 0.52} />
          </g>
        );
      })}
    </g>
  );
}

// Only use real preset data. Deferred catalogue entries keep their initials until resolved.
export const JourneySnowflake = memo(function JourneySnowflake({ preset }: { preset: SavedPreset }) {
  const { values } = projectFan({ ...DEFAULT_STATE, ...preset.state });
  const assignments = computeArmAssignments(values);
  return (
    <g pointerEvents="none" className="journey-print">
      {assignments.map((entry, slot) => {
        const arm = entry ? { ...entry, slot, macros: computeArmMacros(entry.engine, values) } : undefined;
        const real = arm && !arm.isMirror;
        return (
          <g key={slot} opacity={real ? 1 : 0.32}>
            <g stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
              <PaperBranch
                slot={slot}
                arm={arm}
                dark={false}
                paper="var(--journey-paper)"
                {...branchSends(arm?.engine, values)}
              />
            </g>
            {real && (
              <g
                transform={`rotate(${slot * 60}) translate(0 ${-reach(arm.normalizedLevel)}) rotate(${-slot * 60})`}
              >
                <CutIcon id={arm.engine.id} x={-28} y={-28} size={56} />
              </g>
            )}
          </g>
        );
      })}
      <g className="journey-core">
        <PaperCentre
          reverb={values.reverbLevel}
          delayA={values.delayAEnabled ? values.delayAMix : 0}
          delayB={values.granularDelayEnabled ? values.granularDelayMix : 0}
          dark={false}
          paper="var(--journey-paper)"
        />
      </g>
    </g>
  );
});

export function JourneyArrows({
  path,
  length,
  duration,
  color,
  progress,
}: {
  path: SVGPathElement;
  length: number;
  duration: number;
  color: string;
  progress?: number;
}) {
  const along = (fraction: number) => {
    const d = length * fraction;
    const pt = path.getPointAtLength(d);
    const before = path.getPointAtLength(Math.max(0, d - 1));
    const after = path.getPointAtLength(Math.min(length, d + 1));
    return `translate(${pt.x} ${pt.y}) rotate(${(Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI})`;
  };
  const n = Math.min(2 + Math.floor(duration / 10), Math.max(1, Math.floor((length * 0.38) / 11)), 6);
  return (
    <g pointerEvents="none">
      {Array.from({ length: n }, (_, i) => (
        <path
          key={i}
          d="M-5 -4 Q0 -4 5 0 Q0 4 -5 4 L-2 0Z"
          fill={color}
          opacity=".82"
          transform={along(0.5 + (i - (n - 1) / 2) * Math.min(0.12, 13 / length))}
        />
      ))}
      {progress !== undefined && (
        <g transform={along(progress)} data-journey-light="">
          <circle r="19" fill="url(#journey-light)" />
          <path d="M-13 0 Q5 -11 8 0 Q5 9 -13 0Z" fill="#e69f56" stroke="#845734" strokeWidth=".55" />
          <path d="M-6 0 Q2 -6 6 0 Q3 5 -6 0Z" fill="#fff9db" />
        </g>
      )}
    </g>
  );
}
