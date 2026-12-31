import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoreProductTelemetrySnapshot } from '../../audio/coreProductTelemetry';

export type LiveOverdubStatus = 'idle' | 'starting' | 'count-in' | 'recording';

/** One coherent native render receipt, not a pattern revision or UI playhead. */
export type LiveOverdubReceipt = { frame: number; beat: number; step: number };

export function nativeLiveOverdubReceipt(telemetry: CoreProductTelemetrySnapshot | null, running: boolean, lane: number): LiveOverdubReceipt | null {
  const frame = telemetry?.absoluteSampleTime;
  const beat = telemetry?.beatPosition;
  const step = telemetry?.drumSequencerCurrentSteps?.[lane];
  if (!running || !telemetry?.transportRunning
      || typeof frame !== 'number' || !Number.isSafeInteger(frame) || frame < 0
      || typeof beat !== 'number' || !Number.isFinite(beat) || beat < 0
      || typeof step !== 'number' || !Number.isInteger(step) || step < 0) return null;
  return { frame, beat, step };
}

type LiveOverdubOptions = {
  owner: string;
  transportActive: boolean;
  getReceipt: () => LiveOverdubReceipt | null;
  confirmTransportRunning?: () => boolean;
  requestStart: () => Promise<boolean>;
  countInBeats?: number;
};

type LiveOverdubRecorder = {
  status: LiveOverdubStatus;
  isRecording: boolean;
  isArmed: boolean;
  countInRemaining: number;
  metronomeEnabled: boolean;
  start: () => void;
  stop: () => void;
  toggleMetronome: () => void;
  recordingStep: () => number | null;
  error: string | null;
};

const START_TIMEOUT_MS = 8000;

export function liveOverdubTargetStep(
  playheadStep: number | undefined, fallbackStep: number, stepCount: number,
): number {
  const count = Math.max(1, Math.round(stepCount));
  const source = typeof playheadStep === 'number' && Number.isFinite(playheadStep) && playheadStep >= 0
    ? playheadStep : fallbackStep;
  return ((Math.round(source) % count) + count) % count;
}

type CountInState = { firstBeat: number; finalBeat: number; lastBeat: number };
export function beginNativeCountIn(receipt: LiveOverdubReceipt, beats: number): CountInState {
  const firstBeat = Math.floor(receipt.beat) + 1;
  return { firstBeat, finalBeat: firstBeat + Math.max(1, Math.round(beats)), lastBeat: Math.floor(receipt.beat) };
}
export function advanceNativeCountIn(state: CountInState, receipt: LiveOverdubReceipt) {
  const beat = Math.floor(receipt.beat);
  const advanced = beat > state.lastBeat;
  return {
    state: { ...state, lastBeat: Math.max(state.lastBeat, beat) },
    ready: beat >= state.finalBeat,
    remaining: Math.max(0, state.finalBeat - Math.max(state.firstBeat, beat)),
    click: advanced && beat >= state.firstBeat,
    accent: beat === state.firstBeat || (beat - state.firstBeat) % 4 === 0,
  };
}

export function useLiveOverdubRecorder(options: LiveOverdubOptions): LiveOverdubRecorder {
  const [status, setStatus] = useState<LiveOverdubStatus>('idle');
  const [countInRemaining, setCountInRemaining] = useState(0);
  const [metronomeEnabled, setMetronomeEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const phase = useRef<LiveOverdubStatus>('idle');
  const latest = useRef(options);
  latest.current = options;
  const metro = useRef(metronomeEnabled);
  const context = useRef<AudioContext | null>(null);
  const generation = useRef(0);
  const animation = useRef<number | null>(null);
  const activeOwner = useRef<string | null>(null);
  const lastReceipt = useRef<LiveOverdubReceipt | null>(null);

  const closeMetronome = useCallback(() => {
    const current = context.current;
    context.current = null;
    if (current && current.state !== 'closed') void current.close().catch(() => undefined);
  }, []);

  const setPhase = useCallback((next: LiveOverdubStatus) => {
    phase.current = next;
    setStatus(next);
  }, []);

  const stop = useCallback(() => {
    generation.current++;
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    animation.current = null;
    activeOwner.current = null;
    lastReceipt.current = null;
    closeMetronome();
    setPhase('idle');
    setCountInRemaining(0);
  }, [closeMetronome, setPhase]);

  const prepareMetronome = useCallback(() => {
    if (!metro.current || context.current) return;
    const ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!ctor) return;
    try {
      const current = new ctor();
      context.current = current;
      if (current.state === 'suspended') void current.resume().catch(() => undefined);
    } catch { /* An unavailable optional click must not stop recording. */ }
  }, []);

  const click = useCallback((accent: boolean) => {
    const current = context.current;
    if (!metro.current || !current || current.state !== 'running') return;
    const now = current.currentTime;
    const oscillator = current.createOscillator();
    const gain = current.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(accent ? 1320 : 880, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.12 : 0.075, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);
    oscillator.connect(gain);
    gain.connect(current.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.06);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }, []);

  const start = useCallback(() => {
    if (phase.current !== 'idle') { stop(); return; }
    const token = ++generation.current;
    const owner = latest.current.owner;
    activeOwner.current = owner;
    const baseline = latest.current.getReceipt();
    const startedAt = performance.now();
    const count = Math.max(1, Math.round(latest.current.countInBeats ?? 4));
    setError(null);
    setPhase('starting');
    setCountInRemaining(count);
    prepareMetronome();
    let accepted = false;
    let countIn: CountInState | null = null;
    let lastChangedAt = startedAt;
    const fail = (message: string) => {
      if (generation.current !== token) return;
      stop();
      setError(message);
    };
    void latest.current.requestStart().then(ok => {
      if (generation.current !== token) return;
      if (!ok) { fail('Playback did not start. Tap REC to retry.'); return; }
      accepted = true;
    }).catch(() => fail('Playback did not start. Tap REC to retry.'));

    const poll = (now: number) => {
      if (generation.current !== token) return;
      if (latest.current.owner !== owner) { stop(); return; }
      const receipt = latest.current.transportActive ? latest.current.getReceipt() : null;
      if (!accepted || !countIn) {
        if (now - startedAt > START_TIMEOUT_MS) { fail('No live drum clock. Tap REC to retry.'); return; }
        if (accepted && receipt && receipt.frame !== baseline?.frame) {
          countIn = beginNativeCountIn(receipt, count);
          lastReceipt.current = receipt;
          lastChangedAt = now;
          setPhase('count-in');
        }
      } else {
        if (!receipt || !latest.current.transportActive) { stop(); return; }
        const previous = lastReceipt.current;
        if (previous && (receipt.frame < previous.frame || receipt.beat < previous.beat)) { stop(); return; }
        if (receipt.frame !== previous?.frame) {
          lastChangedAt = now;
          lastReceipt.current = receipt;
          const advanced = advanceNativeCountIn(countIn, receipt);
          countIn = advanced.state;
          if (advanced.click) click(advanced.accent);
          if (phase.current === 'count-in' && advanced.click) setCountInRemaining(advanced.remaining);
          if (advanced.ready && phase.current === 'count-in') setPhase('recording');
        } else if (now - lastChangedAt > START_TIMEOUT_MS) {
          fail('The drum clock stopped responding.');
          return;
        }
      }
      animation.current = requestAnimationFrame(poll);
    };
    animation.current = requestAnimationFrame(poll);
  }, [click, prepareMetronome, setPhase, stop]);

  const recordingStep = useCallback(() => {
    if (phase.current !== 'recording' || activeOwner.current !== latest.current.owner || !latest.current.transportActive) return null;
    // Read the current native lane step at the input, without a UI cursor fallback.
    if (latest.current.confirmTransportRunning?.() === false) return null;
    return latest.current.getReceipt()?.step ?? null;
  }, []);

  const toggleMetronome = useCallback(() => {
    metro.current = !metro.current;
    setMetronomeEnabled(metro.current);
    if (!metro.current) closeMetronome();
    else if (phase.current !== 'idle') prepareMetronome();
  }, [closeMetronome, prepareMetronome]);

  useEffect(() => {
    if (phase.current !== 'idle' && activeOwner.current !== options.owner) stop();
    else if (phase.current !== 'idle' && phase.current !== 'starting' && !options.transportActive) stop();
  }, [options.owner, options.transportActive, stop]);
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState !== 'visible') stop(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      generation.current++;
      if (animation.current !== null) cancelAnimationFrame(animation.current);
      closeMetronome();
    };
  }, [closeMetronome, stop]);

  return { status, isRecording: status === 'recording', isArmed: status !== 'idle',
    countInRemaining, metronomeEnabled, start, stop, toggleMetronome, recordingStep, error };
}
