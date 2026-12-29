import { earthTextureSeed, NATURE_SLICE_FADE_SECONDS } from '../../audio/coreProductSoundscapesSnapshot';
import { natureSampleDefinition } from '../../audio/natureSampleCatalog';
import type { NatureSlotStateKeys } from '../../audio/natureSlots';
import { scheduledProductTextureSlices } from '../../audio/product/host/CoreProductEarthTextureDebug';
import type { SliderState } from '../state';

// Preview a fresh start with the current controls. Existing queued voices keep
// their own timing and remain visible in the separate live Slice activity view.
export function naturePreview(state: SliderState, slot: NatureSlotStateKeys, seconds: number) {
  const sample = natureSampleDefinition(state[slot.sampleIdKey], slot.slot);
  return scheduledProductTextureSlices(
    0,
    state[slot.sliceDurationKey],
    NATURE_SLICE_FADE_SECONDS,
    state[slot.sliceDensityKey],
    sample.durationSeconds,
    earthTextureSeed('nature-' + slot.slot, state),
    0,
    seconds,
  );
}

type Props = {
  state: SliderState;
  slots: readonly NatureSlotStateKeys[];
  mini: boolean;
  clipId: string;
};

export function NatureTimeline({ state, slots, mini, clipId }: Props) {
  const visible = slots.filter((slot) => !mini || state[slot.enabledKey]);
  if (!visible.length) return null;
  // Both slots in the family strip share a time axis. Never rescale for density.
  const longest = Math.max(...visible.map((slot) => state[slot.sliceDurationKey]));
  // Keep the first transition visible even with full-length slices. A
  // continuous window avoids a jump in width as the duration knob moves.
  const seconds = 30 + 2 * longest;
  const step = [10, 15, 20, 30, 45, 60].find((value) => seconds <= 5 * value) ?? 90;
  const left = mini ? 0 : 23;
  const width = mini ? 300 : 250;
  const scale = width / seconds;
  const lanes = visible.map((slot) => ({ slot, slices: naturePreview(state, slot, seconds) }));
  const first = lanes[0]!.slices;
  const joint = first[0]!.endTime - first[1]!.startTime;
  return (
    <g>
      {!mini &&
        Array.from({ length: Math.floor(seconds / step) + 1 }, (_, tick) => {
          const x = left + scale * step * tick;
          return (
            <g key={tick}>
              <path d={'M' + x + ' 43V119'} stroke="var(--line)" strokeDasharray="2 4" />
              <text
                x={x}
                y={133}
                fill="var(--soft)"
                textAnchor={tick === 0 ? 'start' : x > left + width - 14 ? 'end' : 'middle'}
              >
                {step * tick} s
              </text>
            </g>
          );
        })}
      <g clipPath={'url(#' + clipId + ')'}>
        {lanes.map(({ slot, slices }) => (
          <g key={slot.slot} opacity={mini ? 0.35 + 0.65 * state[slot.levelKey] : 1}>
            {slices.map((slice, index) => {
              // The sloped edges mark the attack and release intervals. Use
              // playback time, since each slice has its own pitch and speed.
              const start = left + slice.startTime * scale;
              const end = left + slice.endTime * scale;
              const fade = Math.min(NATURE_SLICE_FADE_SECONDS, slice.outputDuration * 0.45) * scale;
              const y = mini ? 2 + (slot.slot - 1) * 24 + (index % 2) * 10 : 45 + (index % 3) * 25;
              const bottom = y + (mini ? 9 : 22);
              return (
                <path
                  key={slice.id}
                  d={`M${start} ${bottom} L${start + fade} ${y} H${end - fade} L${end} ${bottom} Z`}
                  fill={index % 2 ? 'var(--sprout)' : 'currentColor'}
                />
              );
            })}
          </g>
        ))}
      </g>
      {!mini && (
        <g fill="var(--soft)">
          <text x={left} y="160">
            Playback preview
          </text>
          <text x={left + width} y="160" textAnchor="end">
            {Math.abs(joint) < 0.005
              ? 'No gap'
              : (joint > 0 ? 'First overlap ' : 'First gap ') + Math.abs(joint).toFixed(2) + ' s'}
          </text>
        </g>
      )}
    </g>
  );
}
