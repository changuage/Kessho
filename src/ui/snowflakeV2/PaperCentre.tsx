import { memo } from 'react';

// Repeat the same shallow curve eight times. The returns share one outline
// so their spacing stays constant as the global reverb level changes.
function point(x: number, y: number, sector: number) {
  const a = (sector * Math.PI) / 4;
  return [x * Math.cos(a) - y * Math.sin(a), y * Math.cos(a) + x * Math.sin(a)]
    .map((v) => v.toFixed(3))
    .join(' ');
}
const tide =
  'M0 -49' +
  Array.from(
    { length: 8 },
    (_, i) =>
      ` C${point(9, -49, i)} ${point(10, -44.5, i)} ${point(17.2, -41.524, i)} C${point(-10, -44.5, i + 1)} ${point(-9, -49, i + 1)} ${point(0, -49, i + 1)}`,
  ).join('') +
  'Z';

export const reverbRadius = (level: number) => 9 + 35 * level;
interface CentreProps {
  reverb: number;
  delayA: number;
  delayB: number;
  paper: string;
  dark: boolean;
}
export const PaperCentre = memo(function PaperCentre({ reverb, delayA, delayB, paper, dark }: CentreProps) {
  const radius = reverbRadius(reverb);
  const ink = dark ? '#c1bdb1' : '#515e68';
  return (
    <g pointerEvents="none">
      {[delayA, delayB].map((wet, i) => {
        if (wet <= 0) return null;
        const scale = (radius + 10 * (i + 1)) / 50;
        return (
          <path
            key={i}
            data-return={i ? 'delayB' : 'delayA'}
            d={tide}
            transform={`scale(${scale})`}
            fill="none"
            stroke={ink}
            opacity={wet ** 0.43}
            strokeWidth={(1.55 + 1.35 * wet) / scale}
          />
        );
      })}
      <g transform={`scale(${radius / 50})`} data-reverb-base={radius}>
        {reverb > 0 ? (
          <path d={tide} fill={ink} />
        ) : (
          <circle r="41" fill={paper} stroke={ink} strokeWidth="7" />
        )}
      </g>
    </g>
  );
});
