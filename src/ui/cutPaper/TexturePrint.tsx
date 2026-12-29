import { memo, type CSSProperties } from 'react';
import type { ToggleableDynamicsModule } from '../dynamics/DynamicsPage';

type Engine = Exclude<ToggleableDynamicsModule, 'dynamicsBusEnabled'>;
type Shape = 'wave' | 'leaf' | 'boat' | 'drop' | 'ribbon';
type Cut = {
  shape: Shape;
  ink: string;
  // Centres and dimensions in a 108 × 78 composition.
  x: number;
  y: number;
  w: number;
  h: number;
  angle?: number;
  half?: 'left' | 'right';
};
type Print = [Cut] | [Cut, Cut] | [Cut, Cut, Cut];

const blue = '#46778f',
  indigo = '#34566e',
  ochre = '#cb882c',
  rust = '#bf5738',
  plum = '#82526d',
  sage = '#587860';

// Each pair starts from the same Collage Maker silhouette. Power and editor
// selection are independent of the arrangement of the paper.
const prints: Record<Engine, Print> = {
  driftEnabled: [{ shape: 'wave', ink: blue, x: 54, y: 39, w: 99, h: 88, angle: -5 }],
  erosionEnabled: [
    { shape: 'wave', ink: blue, x: 50, y: 45, w: 98, h: 85, angle: -4, half: 'left' },
    { shape: 'wave', ink: indigo, x: 58, y: 33, w: 98, h: 85, angle: -4, half: 'right' },
  ],
  dynamicsEq1Enabled: [
    { shape: 'leaf', ink: ochre, x: 29, y: 47, w: 79, h: 57, angle: -15 },
    { shape: 'leaf', ink: ochre, x: 54, y: 37, w: 83, h: 82 },
    { shape: 'leaf', ink: ochre, x: 79, y: 42, w: 80, h: 69, angle: 12 },
  ],
  dynamicsEq2Enabled: [
    { shape: 'leaf', ink: blue, x: 29, y: 36, w: 80, h: 69, angle: 192 },
    { shape: 'leaf', ink: blue, x: 54, y: 41, w: 83, h: 82, angle: 180 },
    { shape: 'leaf', ink: blue, x: 79, y: 31, w: 79, h: 57, angle: 165 },
  ],
  // A flattened drop under pressure, then the same drop above a ducking wave.
  endCompEnabled: [
    { shape: 'boat', ink: plum, x: 54, y: 17, w: 95, h: 46 },
    { shape: 'drop', ink: sage, x: 54, y: 39, w: 24, h: 75, angle: 90 },
    { shape: 'boat', ink: plum, x: 54, y: 61, w: 95, h: 46, angle: 180 },
  ],
  sidechainEnabled: [
    { shape: 'drop', ink: plum, x: 52, y: 19, w: 46, h: 36 },
    { shape: 'wave', ink: sage, x: 54, y: 53, w: 98, h: 72 },
  ],
  dynamicsSaturationEnabled: [{ shape: 'ribbon', ink: rust, x: 54, y: 39, w: 111, h: 94, angle: 68 }],
  masterSaturationEnabled: [
    { shape: 'ribbon', ink: ochre, x: 45, y: 29, w: 87, h: 73, angle: 68 },
    { shape: 'ribbon', ink: rust, x: 63, y: 49, w: 87, h: 73, angle: 68 },
  ],
};

export const TexturePrint = memo(function TexturePrint({ engine }: { engine: Engine }) {
  return (
    <span className="cp-print" aria-hidden="true">
      {prints[engine].map((cut, index) => {
        const { shape, ink, x, y, w, h, angle = 0, half } = cut;
        const style: CSSProperties = {
          backgroundColor: ink,
          // Keep SVG masks square, scaling the finished cut about its centre.
          width: (w / 108) * 100 + '%',
          height: (w / 78) * 100 + '%',
          left: ((x - w / 2) / 108) * 100 + '%',
          top: ((y - w / 2) / 78) * 100 + '%',
          transform: 'rotate(' + angle + 'deg) scaleY(' + h / w + ')',
          backgroundPosition: index * 35 + 15 + '% ' + (index * 40 + 10) + '%',
        };
        return <i key={index} data-cut={shape} data-half={half} style={style} />;
      })}
    </span>
  );
});
