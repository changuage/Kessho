import type { SliderState } from '../state';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { type BarCount, type DrumPrint, patternPrint, encodeGroove } from '../../audio/groove';
import { subscribeGrooveCapture } from '../../audio/grooveCapture';
import { KESSHO_PRODUCT_EVENT_IDS as Events } from '../../audio/generated/kesshoProductEvents';
import { productEngine } from '../../audio/product/ProductEngineProxy';
import { TakeDestinationSelect } from '../sequencer/TakeDestinationSelect';
import { TAKE_DESTINATIONS, nextTakeDestination } from '../sequencer/takeDestination';
import { commitDrumPrint, type DrumKit, type DrumKits, kitAt, updateKit } from './drumKits';
import type { EditKit } from './DrumKitRows';

type Destination = DrumKit['selected'];
type Take = { lane: number; before: DrumKit; target: Destination; print: DrumPrint };
type Pending = Omit<Take, 'print'> & { action: number; request: number };
let serial = 0;

export type GrooveTakeController = ReturnType<typeof useTakeController>;

// The audio transport outlives the Drums tab. Hold the take and its subscription
// at the same lifetime, outside preset state and independent of page visibility.
export function GrooveTakeSession({ kits, onChange, children, presetVersion }: {
  presetVersion?: number; kits: DrumKits; onChange: Dispatch<SetStateAction<SliderState>>; children: (controller: GrooveTakeController) => ReactNode;
}) {
  const edit = useCallback<EditKit>((index, change) => {
    onChange(previous => {
      const current = kitAt(previous.drumKits, index);
      const next = change(current);
      if (next === current) return previous;
      return { ...previous, drumKits: updateKit(previous.drumKits, index, () => next) };
    });
  }, [onChange]);
  const controller = useTakeController(kits, edit, presetVersion);
  return children(controller);
}

function useTakeController(kits: DrumKits, edit: EditKit, presetVersion?: number) {
  const [loops, setLoops] = useState<Record<number, DrumPrint | undefined>>({});
  const [pending, setPending] = useState<Pending>();
  const control = useRef<object>();
  const currentPreset = useRef(presetVersion);
  currentPreset.current = presetVersion;
  const ownsControl = (command: object) => control.current === command && currentPreset.current === presetVersion;
  const [writing, setWriting] = useState(false);
  const committing = useRef<Take>();
  const [review, setReview] = useState<Take>();
  const [undo, setUndo] = useState<(Take & { after: DrumKit })>();
  const [error, setError] = useState('');
  const [bars, setBars] = useState<BarCount>(2);
  const [loopBars, setLoopBars] = useState<BarCount>(1);
  const [pattern, setPattern] = useState(false);
  const [targets, setTargets] = useState<Record<number, Destination>>({});
  const latest = useRef(kits);
  latest.current = kits;
  const destination = (lane: number) => {
    const kit = kitAt(kits, lane);
    return targets[lane] ?? nextTakeDestination(kit.variations, kit.selected);
  };
  const previousPreset = useRef(presetVersion);
  useEffect(() => {
    if (previousPreset.current === presetVersion) return;
    previousPreset.current = presetVersion;
    committing.current = undefined;
    control.current = undefined;
    setWriting(false);
    setPending(undefined); setReview(undefined); setLoops({}); setUndo(undefined); setError(''); setTargets({});
  }, [presetVersion]);
  useLayoutEffect(() => {
    if (!pending) return;
    const unsubscribe = subscribeGrooveCapture(({ lane, action, take, request }) => {
      if (request !== pending.request || lane !== pending.lane || !ownsControl(pending)) return;
      const { before } = pending;
      control.current = undefined;
      setPending(undefined);
      if (!take || kitAt(latest.current, lane).mode !== 'groove' || action !== pending.action) {
        setError('The kit changed before capture finished.');
      } else if (action < 2) {
        setLoops(current => ({ ...current, [lane]: action ? take : undefined }));
      } else setReview({ lane, before, print: take, target: pending.target });
    });
    // Normal telemetry can sleep when visualizers are off. Wake only while armed.
    const timer = window.setInterval(() => productEngine.requestTelemetryOnce(), 250);
    return () => { unsubscribe(); window.clearInterval(timer); };
  }, [pending, presetVersion]);

  function send(lane: number, action: number, count: number) {
    const request = serial = (serial + 1) & 0xffffff;
    setError('');
    const command = { lane, action, request, before: kitAt(kits, lane), target: destination(lane) };
    control.current = command;
    setPending(command);
    void productEngine.enqueueRealtimeEvent({ eventKind: Events.GrooveControl,
      targetId: lane, index: action, value: count, paramId: request }).catch(() => {
      if (!ownsControl(command)) return;
      control.current = undefined;
      setPending(undefined); setError('The audio engine could not start this take.');
    });
  }
  const clearLoop = (lane: number) => setLoops(current => ({ ...current, [lane]: undefined }));
  const busy = !!(pending || review);
  const openReview = (lane: number, print: DrumPrint) => {
    setError('');
    setReview({ lane, before: kitAt(kits, lane), target: destination(lane), print });
  };
  async function keep(take: Take) {
    if (committing.current) return;
    const { lane, target, print } = take;
    const current = kitAt(kits, lane);
    if (current.mode !== 'groove' || current.variations[target] !== take.before.variations[target]
      || current.prints?.[target] !== take.before.prints?.[target]) {
      setError('The destination changed. Choose another variation or discard the take.');
      return;
    }
    const program = encodeGroove(lane, undefined, print);
    if (!program) return;
    committing.current = take;
    setWriting(true);
    setError('');
    try {
      const accepted = await productEngine.commitDrumPrint(lane, TAKE_DESTINATIONS.indexOf(target), program);
      if (committing.current !== take) return;
      const before = kitAt(latest.current, lane);
      if (!accepted || before.mode !== 'groove' || before.variations[target] !== current.variations[target]
          || before.prints?.[target] !== current.prints?.[target]) {
        setError('The kit changed. Check the destination and retry.');
        return;
      }
      const after = commitDrumPrint(before, target, print);
      edit(lane, previous => previous === before ? after : previous);
      setUndo({ ...take, before, after });
      clearLoop(lane);
      setReview(undefined);
      setTargets(previous => ({ ...previous, [lane]: nextTakeDestination(after.variations, target) }));
    } catch {
      if (committing.current === take) setError('Audio could not apply the print. Retry or discard the take.');
    } finally {
      if (committing.current === take) {
        committing.current = undefined;
        setWriting(false);
      }
    }
  }
  const notice = (lane: number) => <>
    {pending?.lane === lane && <div role="status" className="groove-row">
      {pending.action === 2 ? 'Capturing from the next bar' : pending.action === 1 ? 'Waiting for complete bars' : 'Releasing at the next bar'}
      {pending.action !== 0 && <button type="button" onClick={() => {
        if (pending.action === 1) send(lane, 0, 0);
        else {
          const command = {};
          control.current = command;
          setPending(undefined);
          void productEngine.enqueueRealtimeEvent({ eventKind: Events.GrooveControl, targetId: lane,
            index: 4, value: 0, paramId: pending.request }).catch(() => {
            if (ownsControl(command)) setError('Capture cancelled locally.');
          });
        }
      }}>Cancel</button>}
    </div>}
    {review?.lane === lane && <div className="live-overdub-controls recorded-note-capture">
      <div className="recorded-note-capture-toolbar" aria-busy={writing}>
        {writing ? <strong role="status">Applying take…</strong> : <>
        <strong>{review.print.cells.length} steps · {review.print.cells.reduce((count, cell) => count + cell.length, 0)} hits</strong>
        <TakeDestinationSelect target={review.target} variations={review.before.variations}
          onChange={target => { setReview({ ...review, target }); setError(''); }} />
        <button type="button" className="live-overdub-btn record active" onClick={() => keep(review)}>
          {review.before.variations[review.target] ? 'Replace ' + review.target : 'Keep take'}</button>
        <button type="button" className="live-overdub-btn" onClick={() => { setReview(undefined); setError(''); }}>Discard</button>
        </>}
      </div>
    </div>}
    {undo?.lane === lane && !busy && kits[lane] === undo.after &&
      <button type="button" className="live-overdub-btn" onClick={() => {
        edit(lane, current => current === undo.after ? undo.before : current);
        setUndo(undefined);
      }}>Undo print · {lane + 1}{undo.target}</button>}
    {error && <span role="alert">{error}</span>}
  </>;
  function controls(lane: number, playing: boolean) {
    const kit = kitAt(kits, lane);
    const loop = loops[lane];
    return {
      loop,
      rateLocked: !!loop || pending?.lane === lane || review?.lane === lane,
      performance: <>
        {!loop && <select aria-label="Loop length" value={loopBars} disabled={busy}
          onChange={e => setLoopBars(Number(e.target.value) as BarCount)}>
          {[1, 2, 4].map(n => <option key={n} value={n}>{n} bar{n > 1 ? 's' : ''}</option>)}
        </select>}
        <button type="button" aria-pressed={!!loop} disabled={busy || !playing} title="Repeat the most recent complete bars"
          onClick={() => send(lane, loop ? 0 : 1, loopBars)}>{loop ? 'Release' : 'Loop'}</button>
        {loop && <button type="button" disabled={busy} onClick={() => openReview(lane, loop)}>Print loop</button>}
      </>,
      print: !review && !pending && <div className="groove-row">
        <select aria-label="Print mode" value={pattern ? 'pattern' : 'performance'}
          onChange={e => setPattern(e.target.value === 'pattern')}>
          <option value="performance">Performance</option><option value="pattern">Pattern</option>
        </select>
        {!pattern && <select aria-label="Take length" value={bars} onChange={e => setBars(Number(e.target.value) as BarCount)}>
          {[1, 2, 4].map(n => <option key={n} value={n}>{n} bar{n > 1 ? 's' : ''}</option>)}
        </select>}
        <TakeDestinationSelect target={destination(lane)} variations={kit.variations}
          onChange={id => setTargets(prev => ({ ...prev, [lane]: id }))} />
        <button type="button" disabled={!pattern && !playing} onClick={() => pattern && kit.groove
          ? openReview(lane, patternPrint(kit.groove)) : send(lane, 2, bars)}>{pattern ? 'Write' : 'Capture'}</button>
      </div>,
    };
  }
  return { busy, clearLoop, notice, controls, editKit: edit };
}
