import { SCALES, type ScaleName } from '../../audio/drumSeqTypes';
import { lanePlayhead } from '../sequencer/lanes/lanePlayhead';
import { trackStepPointer } from '../sequencer/lanes/stepGestures';
import type { UseEuclideanSequencerResult, PitchSettings } from '../sequencer/useEuclideanSequencer';
import { useRafCoalescedEmitter } from '../sliderSystem/useRafCoalescedEmitter';
import NumberStepper from '../sliderSystem/NumberStepper';
import { drumPitchBounds } from '../sequencer/drumPitchSequencer';

const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const note = (n: number) => names[n % 12] + String(Math.floor(n / 12) - 1);
const signed = (n: number) => (n > 0 ? '+' + n : String(n));
const scales = Object.keys(SCALES).filter((s) => s !== 'Harmony');

export function DrumPitchEditor({
  seq,
  base,
  onMode,
  select,
}: {
  seq: UseEuclideanSequencerResult;
  base: number;
  onMode: (mode: PitchSettings['mode'], scale?: ScaleName) => void;
  select: (step: number) => void;
}) {
  const tab = seq.activeTab;
  const { offsets, steps, root, scale, direction, mode } = seq.activeSeq.pitch;
  const notes = mode === 'notes';
  const zero = notes ? base : 0;
  const { low, high } = drumPitchBounds(seq.activeSeq.pitch, base);
  const clamp = (n: number) => Math.min(high, Math.max(low, Math.round(n)));
  const playing = lanePlayhead(
    steps,
    direction,
    seq.subLaneStates[tab]?.pitch.followTriggerHits === false ? 'step' : 'hit',
    seq.playheads[tab] ?? -1,
    seq.hitCounts[tab] ?? 0,
  );
  const changes = useRafCoalescedEmitter<{ step: number; value: number }>(({ step, value }) =>
    seq.changeStepValue(tab, 'pitch', step, value),
  );
  const span = Math.max(12, ...offsets.slice(0, steps).map((v) => Math.abs(clamp(v) - zero)));
  return (
    <div className="drum-pitch">
      <div className="drum-pitch-tools">
        <select
          aria-label="Pitch mode"
          value={notes ? 'notes' : scale}
          onChange={(e) => {
            const next = e.target.value;
            if (next === 'notes') {
              onMode('notes');
              return;
            }
            onMode('semitones', next as ScaleName);
          }}
        >
          <option value="Chromatic">Semitones</option>
          <option value="notes">Notes</option>
          <optgroup label="Scale degrees">
            {scales
              .filter((s) => s !== 'Chromatic')
              .map((s) => (
                <option key={s}>{s}</option>
              ))}
          </optgroup>
        </select>
        {!notes && (
          <NumberStepper
            label="Root"
            value={root}
            displayValue={note(root)}
            min={base - 24}
            max={base + 24}
            onChange={(v) => seq.setPitchRoot(tab, v)}
          />
        )}
      </div>
      <div className="drum-pitch-cells">
        {Array.from({ length: steps }, (_, step) => {
          const value = clamp(offsets[step] ?? zero);
          const label = notes ? note(value) : signed(value);
          const position = ((value - zero) * 50) / span;
          return (
            <div
              key={step}
              className="drum-pitch-cell"
              role="slider"
              tabIndex={0}
              aria-label={'Pitch step ' + (step + 1)}
              aria-valuemin={low}
              aria-valuemax={high}
              aria-valuenow={value}
              aria-valuetext={label}
              aria-orientation="vertical"
              aria-current={playing === step ? 'step' : undefined}
              title={'Step ' + (step + 1) + ' · Drag up or down · Double-click to reset'}
              onKeyDown={(e) => {
                const delta =
                  e.key === 'ArrowUp' || e.key === 'ArrowRight'
                    ? 1
                    : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
                      ? -1
                      : 0;
                if (!delta && !['Home', 'End', 'Backspace', 'Delete'].includes(e.key)) return;
                e.preventDefault();
                e.stopPropagation();
                changes.flush({
                  step,
                  value: clamp(
                    delta
                      ? value + delta * (e.shiftKey ? 12 : 1)
                      : e.key === 'Home'
                        ? low
                        : e.key === 'End'
                          ? high
                          : zero,
                  ),
                });
              }}
              onDoubleClick={() => changes.flush({ step, value: clamp(zero) })}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                e.preventDefault();
                e.currentTarget.focus({ preventScroll: true });
                select(step);
                const rect = e.currentTarget.getBoundingClientRect();
                const start = e.clientY;
                let moved = false,
                  previous = value;
                trackStepPointer(
                  e,
                  (next) => {
                    const dy = start - next.clientY;
                    if (!moved && Math.abs(dy) < 3) return;
                    moved = true;
                    const nextValue = clamp(value + dy / (next.shiftKey ? 12 : 4));
                    if (nextValue !== previous) changes.schedule({ step, value: nextValue });
                    previous = nextValue;
                  },
                  (released) => {
                    if (!released) changes.cancel();
                    else if (moved) changes.flush();
                    else
                      changes.flush({
                        step,
                        value: clamp(zero + span * (1 - (2 * (start - rect.top)) / rect.height)),
                      });
                  },
                );
              }}
            >
              <i
                style={{
                  bottom: 50 + Math.min(position, 0) + '%',
                  height: Math.max(2, Math.abs(position)) + '%',
                }}
              />
              <b>{label}</b>
            </div>
          );
        })}
      </div>
    </div>
  );
}
