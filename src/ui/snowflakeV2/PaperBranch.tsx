import { memo } from 'react';
import type { ArmSnowflake } from './useSnowflakeV2';
import { levelGrowth, reach } from './fan';
import { getSendValue, type EngineGroupDef } from './engineGroups';
import type { SliderState } from '../state';

const blade = 'M-1 1 Q-4 -21 -2.6 -39 L-.3 -58 Q2.1 -45 1.8 -29 Q2 -11 1 1Z';

const secondTierStart = 0.3;

// Remap the remaining level range onto the same curve as the stem.
export function tierGrowth(level: number) {
  return levelGrowth((level - secondTierStart) / (1 - secondTierStart));
}

// Read the projected row's sends even when the corresponding return is silent.
export function branchSends(engine: EngineGroupDef | undefined, state: SliderState) {
  const send = (key: 'delayA' | 'delayB' | 'freeze') =>
    engine ? Math.min(1, Math.max(0, getSendValue(engine, key, state))) : 0;
  return { delayASend: send('delayA'), delayBSend: send('delayB'), freeze: send('freeze') };
}

interface TierProps {
  length: number;
  angle: number;
  grain: number;
  damage: number;
  delayASend: number;
  delayBSend: number;
  paper: string;
}

function Tier({ length, angle, grain, damage, delayASend, delayBSend, paper }: TierProps) {
  const radians = (angle * Math.PI) / 180;
  const dx = Math.sin(radians) * length;
  const dy = -Math.cos(radians) * length;
  return (
    <g className="ks-sprig">
      {[-1, 1].map((side) => {
        const delay = side < 0 ? delayASend : delayBSend;
        const echo = 0.36 + 0.64 * delay;
        return (
          <g key={side} transform={`scale(${side} 1)`}>
            {delay > 0 && (
              <path
                data-echo={side < 0 ? 'delayA' : 'delayB'}
                d={`M0 10 q${dx * 0.42} ${dy * 0.39} ${dx * echo} ${dy * echo}`}
                fill="none"
                stroke="currentColor"
                opacity={delay ** 0.42}
                strokeWidth={1.35 + 0.85 * delay}
              />
            )}
            <g transform={`rotate(${angle})`}>
              <g transform={`scale(1 ${length / 58})`}>
                <path d={blade} />
                {damage > 0 &&
                  [0, 1, 2, 3].map((j) => {
                    const depth = Math.min(1, damage * 4 - j);
                    return depth > 0 ? (
                      <path
                        key={j}
                        d={`M-5 ${-13 - 8 * j} l9 ${-5 * depth} v${6 * depth} l-9 2Z`}
                        fill={paper}
                        opacity={Math.min(1, depth * 2)}
                      />
                    ) : null;
                  })}
              </g>
              {grain > 0 &&
                [0, 1].map((j) => {
                  const size = Math.min(1, grain * 2 - j);
                  return size > 0 ? (
                    <path
                      key={j}
                      transform={`translate(0 ${-length * (0.35 + 0.28 * j)}) rotate(${-Math.min(angle + 6, 47)}) scale(0.72 ${0.5 * size * (1 - 0.18 * j)})`}
                      d={blade}
                    />
                  ) : null;
                })}
            </g>
          </g>
        );
      })}
    </g>
  );
}

interface BranchProps {
  slot: number;
  arm?: ArmSnowflake;
  dark: boolean;
  paper: string;
  delayASend: number;
  delayBSend: number;
  freeze: number;
}

export const PaperBranch = memo(function PaperBranch({
  slot,
  arm,
  dark,
  paper,
  delayASend,
  delayBSend,
  freeze,
}: BranchProps) {
  // Mirrors and empty slots are guides, with no pigment or inherited effects.
  const real = arm && !arm.isMirror && arm.normalizedLevel > 0 ? arm : undefined;
  const level = real?.normalizedLevel ?? (arm && !arm.isMirror ? 0 : 0.1);
  const radius = reach(level);
  const growth = tierGrowth(level);
  const width = 0.73 + 0.52 * levelGrowth(level);
  const color = real ? (dark ? '#c2bfb5' : '#465260') : dark ? '#53606b' : '#b7b2aa';
  const tier = {
    length: radius * 0.246,
    angle: 21 + (real?.macros.aura ?? 0) * 43,
    grain: Math.abs(real?.macros.fractal ?? 0),
    damage: real?.macros.erosion ?? 0,
    delayASend: real ? delayASend : 0,
    delayBSend: real ? delayBSend : 0,
    paper,
  };
  return (
    <g
      transform={`rotate(${slot * 60})`}
      data-engine={real?.engine.id}
      data-paper-arm={slot}
      pointerEvents="none"
      color={color}
      fill="currentColor"
    >
      <path
        transform={`scale(${width} 1)`}
        d={`M-1.95 0 Q-1.95 ${-radius * 0.36} -.71 ${-radius + 5} L.82 ${-radius + 5} Q1.29 ${-radius * 0.51} 2 0Z`}
      />
      <g data-tier="1" transform={`translate(0 ${-radius * (0.53 - 0.075 * growth)})`}>
        <Tier {...tier} />
      </g>
      {growth > 0 && (
        <g data-tier="2" transform={`translate(0 ${-radius * 0.71}) scale(${0.78 * growth})`}>
          <Tier {...tier} />
        </g>
      )}
      {real &&
        freeze > 0 &&
        [1, growth].map(
          (size, i) =>
            size > 0 && (
              <path
                key={i}
                transform={`translate(0 ${-radius * (i ? 0.61 : 0.823 + 0.043 * growth)}) scale(${i ? 0.76 * size : 1})`}
                d={`M0 -13L${2 + freeze * 8} 0L0 13L-${2 + freeze * 8} 0Z`}
                fill={paper}
                stroke="currentColor"
                strokeWidth={1.6}
                opacity={Math.sqrt(freeze)}
              />
            ),
        )}
    </g>
  );
});
