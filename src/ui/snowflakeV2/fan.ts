import type { StarDirection } from './useSnowflakeV2';
import type { EngineGroupDef } from './engineGroups';

export const destinations: { key: StarDirection; label: string; short: string }[] = [
  { key: 'delayA', label: 'Delay A', short: 'Dly A' },
  { key: 'granular', label: 'Granular', short: 'Grain' },
  { key: 'reverb', label: 'Reverb', short: 'Rev' },
  { key: 'freeze', label: 'Freeze', short: 'Freeze' },
  { key: 'degrade', label: 'Degrade', short: 'Dgrd' },
  { key: 'delayB', label: 'Delay B', short: 'Dly B' },
];
export const bearing = (slot: number) => (slot * Math.PI) / 3 - Math.PI / 2;
export const levelGrowth = (level: number) => Math.sqrt(Math.min(1, Math.max(0, level)));
export const reach = (level: number) => 159 + 91 * levelGrowth(level);

// Keep every send in the outward half-plane. Fit the instrument behind
// the fan, rather than clipping or flipping the controls near an edge.
export function fanLayout(size: number, slot: number, level: number, sends: EngineGroupDef['sends']) {
  const available = destinations.filter((d) => sends[d.key]);
  const a = bearing(slot),
    radius = Math.min(138, Math.max(98, size * 0.215));
  const points = available.map((d, i) => {
    const angle = a + (i - (available.length - 1) / 2) * (available.length === 6 ? Math.PI / 6 : Math.PI / 4);
    return { ...d, dx: Math.cos(angle) * radius, dy: Math.sin(angle) * radius };
  });
  const half = size / 2;
  const bounds = (s: number) => {
    const x = Math.cos(a) * reach(level) * s,
      y = Math.sin(a) * reach(level) * s;
    const edge = 250 * s + Math.max(14, 22 * s);
    return {
      left: Math.min(-edge, ...points.map((p) => x + p.dx - 24)),
      right: Math.max(edge, ...points.map((p) => x + p.dx + 24)),
      top: Math.min(-edge, ...points.map((p) => y + p.dy - 25)),
      bottom: Math.max(edge, ...points.map((p) => y + p.dy + 33)),
    };
  };
  let s = size / 600,
    b = bounds(s);
  while (s > 0.15 && (b.right - b.left > size || b.bottom - b.top > size)) {
    s -= 0.005;
    b = bounds(s);
  }
  return {
    s,
    x: Math.min(size - b.right, Math.max(half, -b.left)),
    y: Math.min(size - b.bottom, Math.max(half, -b.top)),
    points,
  };
}
