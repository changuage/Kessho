import { formatMidiNoteName } from './synthNoteNames';
import { TakeDestinationSelect } from '../sequencer/TakeDestinationSelect';
import { createContext, useContext, useLayoutEffect, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { sequencerClockDivisionToNumericValue } from '../../audio/sequencerClockDivisions';
import { applyTake, canApplyTake, takeDestination, type TakeChange } from '../sequencer/synthPartEditing';
import { usePerformanceSession } from '../performanceSession';
import { planSynthTakePlayback, SYNTH_LANE_ENABLED_KEYS } from '../sequencer/sequencerTransportPolicy';
import { synthRandomKey } from '../sequencer/synthRandomSlot';
import {
  autoPrintSynthSequenceVariation, isCurrentSynthVariationCommit, settleSynthVariationCommit,
  type SynthSequenceVariationBank, type SynthSequenceVariationId,
} from '../sequencer/synthSequenceVariations';
import type { UseEuclideanSequencerResult } from '../sequencer/useEuclideanSequencer';
import { sourceForMode, useRecordedNoteCapture, type RecordedNoteCaptureView } from '../sequencer/useRecordedNoteCapture';
import type { RecordedNoteClip, RecordedNoteSource } from '../sequencer/recordedNoteSession';
import type { ProductRuntimeSynthPageEvents } from '../useProductRuntimeSynthPageEvents';
import type { SynthPageProps } from './SynthPage';

// The audio clock advances between note events. Only this small meter needs
// the intermediate previews, even when the editor switches between views.
function createTakeMeter() {
  let snapshot: RecordedNoteCaptureView | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish(next: RecordedNoteCaptureView | null) {
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

// Build one compact path per draft revision. The clock moves only the
// progress overlay, even for long, densely voiced generator takes.
function takePreview(clip: RecordedNoteClip | null) {
  if (!clip?.notes.length) return null;
  let low = 127, high = 0;
  for (const { pitch } of clip.notes) {
    low = Math.min(low, pitch);
    high = Math.max(high, pitch);
  }
  const pitchScale = 36 / Math.max(12, high - low);
  const mid = (low + high) / 2;
  const px = 320 / clip.durationBeats;
  let path = '';
  for (const note of clip.notes) {
    const x = Math.min(317, Math.round(note.onsetBeats * px));
    const y = Math.round(24 - (note.pitch - mid) * pitchScale);
    const length = Math.max(3, Math.round(note.durationBeats * px) - 1);
    path += 'M' + x + ' ' + y + 'h' + length;
  }
  const range = low === high ? formatMidiNoteName(low) : formatMidiNoteName(low) + '–' + formatMidiNoteName(high);
  return { path, range };
}

function TakeMeter({ meter }: { meter: ReturnType<typeof createTakeMeter> }) {
  const view = useSyncExternalStore(meter.subscribe, meter.read, meter.read);
  const draft = view?.recorder.draft ?? null;
  const preview = useMemo(() => takePreview(draft), [draft]);
  if (!view) return null;
  const { currentClockBeat, originBeat, passDurationBeats, recorder } = view;
  const beatsLeft = Math.ceil(originBeat - currentClockBeat);
  const count = recorder.retainedNoteCount;
  const ready = recorder.phase === 'ready';
  const progress = ready ? 1 : Math.min(1, Math.max(0, (currentClockBeat - originBeat) / passDurationBeats));
  const status = recorder.error?.message
    ?? (view.waitingForClock ? 'Arming…'
      : beatsLeft > 0 && recorder.phase === 'recording' ? 'In ' + beatsLeft + (beatsLeft === 1 ? ' beat' : ' beats')
      : ready && !count ? 'No notes'
      : count + (count === 1 ? ' note' : ' notes'));
  return <>
    <div className="take-timeline" role="progressbar" aria-label="Take progress"
      aria-valuenow={Math.round(100 * progress)}
      style={{ backgroundSize: (100 / Math.min(32, passDurationBeats)) + '% 100%' }}>
      <div className="take-elapsed" style={{ transform: 'scaleX(' + progress + ')' }} />
      {preview && <svg viewBox="0 0 320 48" preserveAspectRatio="none" aria-hidden="true">
        <path d={preview.path} fill="none" stroke="currentColor" strokeWidth="4" />
      </svg>}
    </div>
    <div className="take-readout">
      <span className="live-overdub-status" role="status">{status}</span>
      {preview && <span className="take-range">{preview.range}</span>}
    </div>
  </>;
}

type Arm = Omit<TakeChange, 'after'> & {
  source: RecordedNoteSource;
  base: SynthSequenceVariationBank;
  durationBeats: number;
  gridSteps: number;
};

type TakeRuntime = Pick<SynthPageProps, 'state' | 'presetVersion' | 'isRunning' | 'onRequestPlaybackStart' | 'onStateChange'>
  & Pick<ProductRuntimeSynthPageEvents, 'setRecordedNoteCapture' | 'subscribeRecordedNoteCapture' |
    'recordedNoteCaptureAvailable' | 'getRecordedNoteCaptureClockBeat' | 'commitSynthSequenceVariationBank'>;

type Options = {
  seq: UseEuclideanSequencerResult;
  selected: SynthSequenceVariationId[];
  snapshotLane: (index: number) => SynthSequenceVariationBank;
  onApplied: (index: number, id: SynthSequenceVariationId, bank: SynthSequenceVariationBank | null) => void;
};

const TakeContext = createContext<ReturnType<typeof useTakeController> | null>(null);

// The clock and take survive a page change. Only the visible editor supplies
// a lane snapshot and a selection callback, never a hidden Synth page.
export function SynthTakeSession({ children, ...props }: TakeRuntime & { children: ReactNode }) {
  const controller = useTakeController(props);
  return <TakeContext.Provider value={controller}>
    {children}
  </TakeContext.Provider>;
}

export function useSynthTake(editor: Options) {
  const controller = useContext(TakeContext);
  if (!controller) throw new Error('Synth requires a take session');
  const { applied, bind } = controller;
  useLayoutEffect(() => {
    applied.current = editor.onApplied;
    return () => { applied.current = null; };
  }, [applied, editor.onApplied]);
  return bind(editor);
}

function useTakeController(props: TakeRuntime) {
  const {
    state, presetVersion, isRunning, onRequestPlaybackStart, onStateChange, commitSynthSequenceVariationBank,
    recordedNoteCaptureAvailable, setRecordedNoteCapture, subscribeRecordedNoteCapture, getRecordedNoteCaptureClockBeat,
  } = props;
  const available = recordedNoteCaptureAvailable && Boolean(onStateChange);
  const [arm, setArm] = useState<Arm | null>(null);
  const started = useRef<Arm | null>(null);
  const startup = useRef(0);
  const [waiting, setWaiting] = useState(false);
  const [startupAccepted, setStartupAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const cursor = usePerformanceSession()?.synth;
  const applied = useRef<Options['onApplied'] | null>(null);
  const [undo, setUndo] = useState<TakeChange | null>(null);
  const [error, setError] = useState('');
  const request = useRef<TakeChange | null>(null);
  const serial = useRef(0);
  const latest = useRef(state);
  latest.current = state;
  const beatsPerBar = Math.max(1, Number(state.transportBeatsPerBar) || 4);
  const [meter] = useState(createTakeMeter);
  const capture = useRecordedNoteCapture({
    onPreview: meter.publish,
    activeLaneIndex: arm?.laneIndex ?? 0,
    activeSource: arm?.source ?? 'keyboard',
    beatsPerBar,
    setCaptureEnabled: available && isRunning ? setRecordedNoteCapture : undefined,
    subscribeCapture: available && arm ? subscribeRecordedNoteCapture : undefined,
    getCaptureClockBeat: available ? getRecordedNoteCaptureClockBeat : undefined,
  });
  const { cancel, start, view } = capture;
  // A stopped engine cannot send a final watermark. Leave the setup open
  // to retry, keeping completed drafts available for review.
  useEffect(() => {
    if (isRunning || !capture.isCapturing) return;
    cancel();
    started.current = null;
    setError('Playback stopped before the take finished.');
  }, [isRunning, capture.isCapturing, cancel]);
  const previousPreset = useRef(presetVersion);
  const owner = arm ?? (pending ? request.current : null);
  const slot = owner && state.synthSequencerFaces.slots[owner.laneIndex];
  const ownerChanged = Boolean(owner && (slot?.partId !== owner.partId
    || slot.mode !== (arm?.mode ?? 'euclid')
    || (arm && sourceForMode(slot.mode, state[synthRandomKey(arm.laneIndex + 1, 'Mode')]) !== arm.source)));
  useEffect(() => {
    const reloaded = previousPreset.current !== presetVersion;
    if (!reloaded && !ownerChanged) return;
    previousPreset.current = presetVersion;
    serial.current++;
    startup.current++;
    request.current = null;
    cancel();
    setWaiting(false);
    setPending(false);
    setUndo(null);
    setArm(null);
    setError(reloaded ? '' : 'Take cancelled because the part moved or changed player.');
  }, [presetVersion, ownerChanged, cancel]);
  useEffect(() => () => { request.current = null; startup.current++; }, []);

  const canStart = available && (isRunning || Boolean(onRequestPlaybackStart));
  const open = (laneIndex: number, { selected, snapshotLane, seq }: Options) => {
    if (!canStart || arm || request.current) return;
    const slot = state.synthSequencerFaces.slots[laneIndex];
    if (!slot) return;
    const before = state.synthSequenceVariationBanks?.[laneIndex] ?? null;
    const base = snapshotLane(laneIndex);
    const id = selected[laneIndex] ?? 'A';
    const source = sourceForMode(slot.mode, state[synthRandomKey(laneIndex + 1, 'Mode')] === 'notes' ? 'notes' : 'chords');
    const durationBeats = source === 'keyboard' ? before?.variations[id]?.spanBeats : undefined;
    seq.setActiveTab(laneIndex);
    setError('');
    setArm({
      laneIndex, partId: slot.partId, before, mode: slot.mode, source, base, selected: id,
      target: takeDestination(before, id, slot.mode),
      durationBeats: durationBeats ?? base.phraseBeats,
      gridSteps: before?.variations[id]?.steps ?? base.variations.A!.steps,
    });
  };

  useEffect(() => {
    if (!waiting || !startupAccepted || !arm || !isRunning || ownerChanged || !available || started.current === arm) return;
    started.current = arm;
    setWaiting(false);
    start({
      sourceLaneIndex: arm.laneIndex, targetLaneIndex: arm.laneIndex, source: arm.source,
      mode: 'replace', policy: 'fixed', durationBeats: arm.durationBeats, gridSteps: arm.gridSteps,
    });
  }, [waiting, startupAccepted, arm, ownerChanged, isRunning, available, start]);

  useEffect(() => {
    if (!waiting) return;
    const token = startup.current;
    const deadline = window.setTimeout(() => {
      if (startup.current !== token) return;
      startup.current++;
      setWaiting(false);
      setError('Playback did not reach a running state. Try again.');
    }, 8000);
    return () => window.clearTimeout(deadline);
  }, [waiting]);

  const discard = () => {
    if (request.current) return;
    startup.current++;
    cancel();
    setWaiting(false);
    setArm(null);
    setError('');
  };

  const publish = async (change: TakeChange, reverse: boolean) => {
    if (request.current || !available || !onStateChange) return;
    if (!canApplyTake(state, change, reverse)) {
      setError('This part changed. Restore its previous variation and player before trying again.');
      return;
    }
    const token = ++serial.current;
    request.current = change;
    setPending(true);
    setError('');
    const next = reverse ? change.before : change.after;
    try {
      if (!await commitSynthSequenceVariationBank(change.laneIndex, next)) {
        throw new Error('The audio engine did not accept the variation. Try again.');
      }
      const settlement = settleSynthVariationCommit(serial.current, token, request.current, change);
      if (!settlement.accepted) return;
      if (!canApplyTake(latest.current, change, reverse)) {
        throw new Error('This part changed during the handoff. Your newer edits have been kept.');
      }
      onStateChange(current => applyTake(current, change, reverse));
      const id = reverse ? change.selected : change.target;
      if (applied.current) applied.current(change.laneIndex, id, next);
      else if (cursor) {
        // The receipt can arrive on Harmony. Reopen at the acknowledged
        // variation without applying a stale cell selection or Undo stack.
        if (cursor.variations) cursor.variations[change.laneIndex] = id;
        if (cursor.selections) cursor.selections[change.laneIndex] = [];
        cursor.undo?.delete(change.partId + ':' + id);
        if (cursor.target?.partId === change.partId) cursor.target = undefined;
      }
      setUndo(reverse ? null : change);
      setArm(null);
      cancel();
    } catch (reason) {
      if (isCurrentSynthVariationCommit(serial.current, token, request.current, change)) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      if (request.current === change && token === serial.current) {
        request.current = null;
        setPending(false);
      }
    }
  };

  const active = arm && view?.targetLaneIndex === arm.laneIndex && view.recorder.phase !== 'cancelled' ? view : null;
  const bank = arm?.before ?? (arm?.source === 'keyboard' ? arm.base : null);
  const keep = () => {
    const draft = active?.recorder.draft;
    if (!arm || !draft?.notes.length || active?.recorder.phase !== 'ready' || active.overflowCount) return;
    const result = autoPrintSynthSequenceVariation({
      baseLane: arm.base.variations.A!.lane, bank, targetVariation: arm.target,
      phraseBeats: arm.durationBeats,
      notes: draft.notes.map(note => ({
        id: String(note.id), onsetBeats: note.onsetBeats, durationBeats: note.durationBeats,
        pitch: note.pitch, velocity: note.velocity, sourceId: note.sourceId, chordGroupId: note.chordGroupId,
      })),
    });
    if (!result.accepted || !result.bank) {
      setError(result.message ?? 'The take does not fit this grid.');
      return;
    }
    void publish({ laneIndex: arm.laneIndex, partId: arm.partId, mode: arm.mode, selected: arm.selected,
      target: arm.target, before: arm.before, after: result.bank }, false);
  };

  const begin = async () => {
    if (!arm || !canStart || pending) return;
    if (active) {
      cancel();
      setArm({ ...arm });
    }
    setError('');
    setWaiting(true);
    setStartupAccepted(isRunning);
    const token = ++startup.current;
    const patch = planSynthTakePlayback(state, arm.laneIndex, arm.mode);
    if (Object.keys(patch).length) onStateChange?.(current => ({ ...current, ...patch }));
    if (!isRunning) {
      try {
        const accepted = await onRequestPlaybackStart?.(patch);
        if (startup.current !== token) return;
        if (accepted !== true) throw new Error('Playback did not start. Try again.');
        setStartupAccepted(true);
      } catch (reason) {
        if (startup.current !== token) return;
        setWaiting(false);
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }
  };

  const phase = active?.recorder.phase;
  const setup = arm && !active && !waiting;
  const occupied = arm && Boolean(bank?.variations[arm.target]);
  const undoLane = undo ? state.synthSequencerFaces.slots.findIndex(part => part.partId === undo.partId) : -1;
  const undoChange = useMemo(() => {
    if (!undo || undoLane < 0 || arm) return null;
    const change = { ...undo, laneIndex: undoLane };
    return canApplyTake(state, change, true) ? change : null;
  }, [arm, undo, undoLane, state.synthSequencerFaces, state.synthSequenceVariationBanks]);
  const strip = arm ? (
    <div className="live-overdub-controls recorded-note-capture">
      <div className="recorded-note-capture-toolbar">
        <strong>Part {arm.laneIndex + 1} · {arm.source === 'keyboard' ? 'Record keys' : 'Print'}</strong>
        <TakeDestinationSelect target={arm.target} variations={bank?.variations}
          disabled={pending || waiting || capture.isCapturing}
          onChange={target => { setArm({ ...arm, target }); setError(''); }} />
        {setup ? <>
          <select aria-label="Take length" value={arm.durationBeats} onChange={event => {
            const durationBeats = Number(event.target.value);
            const div = sequencerClockDivisionToNumericValue(bank?.variations[arm.target]?.lane.state.clockDiv ?? bank?.clockDiv ?? arm.base.clockDiv, 16);
            setArm({ ...arm, durationBeats, gridSteps: Math.min(32, Math.max(2, Math.round(durationBeats * div / 4))) });
          }}>
            {[...new Set([arm.durationBeats, arm.base.phraseBeats, beatsPerBar, 2 * beatsPerBar, 4 * beatsPerBar])].sort((a,b) => a-b)
              .map(beats => <option key={beats} value={beats}>{Number(beats.toFixed(3))} beats</option>)}
          </select>
          <button type="button" className="live-overdub-btn record" disabled={!canStart} onClick={begin}>{isRunning ? 'Next bar' : 'Start'}</button>
        </> : pending ? <span role="status">Saving {arm.target} at the next boundary…</span> : waiting ? <span>Starting…</span> :
          capture.isCapturing ? <button type="button" className="live-overdub-btn" onClick={capture.stopNow}>Stop</button> :
          phase === 'ready' && <button type="button" className="live-overdub-btn record active" disabled={!active?.recorder.draft?.notes.length || !!active.overflowCount || !available}
            onClick={keep}>{occupied ? 'Replace ' + arm.target : 'Keep take'}</button>}
        {!pending && (phase === 'ready' || phase === 'error') && <button type="button" className="live-overdub-btn"
          disabled={!canStart} onClick={begin}>Again</button>}
        <button type="button" className="live-overdub-btn take-dismiss" onClick={discard} disabled={pending}>{setup ? 'Close' : 'Discard'}</button>
      </div>
      {active && <TakeMeter meter={meter} />}
    </div>
  ) : null;
  const idle = (laneIndex: number, editor: Options) => <button type="button" className="live-overdub-btn record" disabled={!canStart || pending}
    onClick={() => open(laneIndex, editor)}>{state.synthSequencerFaces.slots[laneIndex]?.mode === 'euclid' ? 'Record' : 'Print'}</button>;
  const playTake = () => {
    if (!undoChange) return;
    const patch = {
      ...planSynthTakePlayback(state, undoLane, 'euclid'),
      synthEuclideanMasterEnabled: true,
      [SYNTH_LANE_ENABLED_KEYS[undoLane]!]: true,
    };
    onStateChange?.(current => ({ ...current, ...patch }));
    if (!isRunning) onRequestPlaybackStart?.(patch);
  };
  const notice = pending && !arm ? (
    <span role="status" className="live-overdub-status">Undo queued · Part {undoLane + 1} · Next phrase</span>
  ) : <>
    {error && <span role="alert" className="live-overdub-status">{error}</span>}
    {undoChange && (!isRunning || !state.synthEuclideanMasterEnabled || !state[SYNTH_LANE_ENABLED_KEYS[undoLane]!])
      && <button type="button" className="live-overdub-btn" disabled={pending || !canStart}
        onClick={playTake}>Play {undoLane + 1}{undoChange.target}</button>}
    {undoChange && <button type="button" className="live-overdub-btn" disabled={pending || !available}
      onClick={() => void publish(undoChange, true)}>Undo {undoChange.mode === 'euclid' ? 'recording' : 'print'} · {undoLane + 1}{undoChange.target}</button>}
  </>;
  return {
    applied,
    bind: (editor: Options) => ({
      keyboardLane: arm?.source === 'keyboard' ? arm.laneIndex : null,
      capture, open: (lane: number) => open(lane, editor),
      busy: Boolean(arm) || pending, disabled: !canStart || Boolean(arm) || pending,
      row: arm?.laneIndex ?? undoChange?.laneIndex ?? null,
      controls: <>{strip ?? (!pending && editor.seq.viewMode === 'part' ? idle(editor.seq.activeTab, editor) : null)}{notice}</>,
    }),
  };
}
