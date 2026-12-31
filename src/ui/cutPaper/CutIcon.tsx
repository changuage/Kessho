import cuts from './cuts.json';

type Cut = keyof typeof cuts;
const aliases: Record<string, Cut> = {
  delayAOut: 'delayA',
  delayBOut: 'delayB',
  waves: 'nature',
  masterDrift: 'drift',
  masterErosion: 'erosion',
  masterSaturation: 'masterSat',
  masterEnd: 'compressor',
  driftEnabled: 'drift',
  erosionEnabled: 'erosion',
  dynamicsEq1Enabled: 'eq1',
  dynamicsEq2Enabled: 'eq2',
  sidechainEnabled: 'sidechain',
  dynamicsSaturationEnabled: 'creativeSaturation',
  masterSaturationEnabled: 'masterSat',
  endCompEnabled: 'compressor',
};
function key(id: string): Cut {
  const name = id.split('-child-')[0]!;
  return aliases[name] ?? (name as Cut);
}
export function pigment(id: string, dark: boolean) {
  return cuts[key(id)]?.[0]?.[dark ? 'night' : 'day'];
}
type Props = {
  id: string;
  size?: number | string;
  x?: number;
  y?: number;
  className?: string;
  dark?: boolean;
  neutral?: boolean;
};
export function CutIcon({ id, size = 20, x, y, className = '', dark, neutral }: Props) {
  const name = key(id);
  const parts = cuts[name];
  if (!Array.isArray(parts)) return null;
  return (
    <svg
      viewBox="0 0 100 100"
      x={x}
      y={y}
      width={size}
      height={size}
      aria-hidden="true"
      data-cut-icon={name}
      className={className}
      style={{ pointerEvents: 'none', verticalAlign: 'middle', flexShrink: 0 }}
    >
      {parts.map(({ d, transform, day, night }, i) => (
        <path
          key={i}
          d={d}
          transform={transform || undefined}
          fillRule="evenodd"
          style={{
            fill: neutral
              ? '#898984'
              : dark === undefined
                ? 'var(--cut-override, light-dark(' + day + ', ' + night + '))'
                : dark
                  ? night
                  : day,
          }}
        />
      ))}
    </svg>
  );
}
