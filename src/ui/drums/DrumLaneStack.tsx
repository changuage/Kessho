import { SEQUENCER_STACK_LANES, type SequencerLaneStackProps } from '../sequencer/lanes/SequencerLaneStack';
import NumberStepper from '../sliderSystem/NumberStepper';
import { lanePlayhead } from '../sequencer/lanes/lanePlayhead';

const directions = { forward: '→', reverse: '←', pingpong: '↔' } as const;

/** A selected row becomes its own editor, keeping every other lane in place. */
export function DrumLaneStack({
  children,
  lanes,
  openLane,
  onOpenLane,
  onSetEnabled,
  onLength,
  onDirection,
  onAdvance,
  renderEditor,
}: SequencerLaneStackProps) {
  const active = lanes.filter((lane) => lane.enabled);
  const inactive = SEQUENCER_STACK_LANES.filter(({ kind }) => !active.some((lane) => lane.kind === kind));
  return (
    <div className="drum-lanes">
      {children}
      {active.map(({ kind, length, maxLength, sparkline, advance, direction }) => {
        const label = SEQUENCER_STACK_LANES.find((item) => item.kind === kind)!.label;
        const editing = openLane === kind;
        const playing = lanePlayhead(
          length,
          direction,
          sparkline.playheadMode ?? 'hit',
          sparkline.playhead ?? -1,
          sparkline.hitCount ?? 0,
        );
        return (
          <section key={kind} aria-label={label + ' lane'} data-lane={kind} className="drum-lane">
            <div className="drum-lane-head">
              <button
                type="button"
                className="drum-lane-name"
                aria-label={label}
                aria-expanded={editing}
                onClick={() => onOpenLane(editing ? null : kind)}
              >
                {label}
              </button>
              {editing ? (
                <>
                  <NumberStepper
                    label="Length"
                    min={1}
                    max={maxLength}
                    value={length}
                    onChange={(v) => onLength(kind, v)}
                  />
                  <button
                    type="button"
                    aria-label={label + ' direction'}
                    title={'Direction · ' + direction}
                    onClick={() =>
                      onDirection(
                        kind,
                        direction === 'forward'
                          ? 'reverse'
                          : direction === 'reverse'
                            ? 'pingpong'
                            : 'forward',
                      )
                    }
                  >
                    {directions[direction]}
                  </button>
                  <button
                    type="button"
                    aria-label={label + ' advance'}
                    title="Advance on every hit or every step"
                    onClick={() => onAdvance(kind, advance === 'hits' ? 'steps' : 'hits')}
                  >
                    {advance === 'hits' ? 'On hits' : 'On steps'}
                  </button>
                  <button
                    type="button"
                    className="drum-lane-off"
                    aria-label={'Disable ' + label}
                    title="Disable lane and keep values"
                    onClick={() => {
                      onSetEnabled(kind, false);
                      onOpenLane(null);
                    }}
                  >
                    Disable
                  </button>
                </>
              ) : (
                <>
                  <small>
                    {length} {directions[direction]}
                  </small>
                  <button
                    type="button"
                    aria-label={'Edit ' + label}
                    className="drum-lane-preview"
                    onClick={() => onOpenLane(kind)}
                  >
                    {Array.from({ length }, (_, step) => {
                      const value = sparkline.values[step] ?? 0;
                      const proportion = kind === 'nudge' ? (value + 1) / 2 : value;
                      return (
                        <span key={step} aria-current={step === playing ? 'step' : undefined}>
                          <i style={{ height: Math.min(100, Math.max(5, proportion * 100)) + '%' }} />
                        </span>
                      );
                    })}
                  </button>
                </>
              )}
            </div>
            {editing && renderEditor(kind)}
          </section>
        );
      })}
      {!!inactive.length && (
        <div className="drum-add-lanes" role="group" aria-label="Enable subsequence">
          <span>{active.length ? '+' : 'Add lane'}</span>
          {inactive.map(({ kind, label }) => (
            <button
              type="button"
              key={kind}
              onClick={() => {
                onSetEnabled(kind, true);
                onOpenLane(kind);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
