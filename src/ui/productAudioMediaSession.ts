type ProductMediaSessionControls = {
  resumeProductRuntime: () => void | Promise<void>;
  suspendProductRuntime: () => void | Promise<void>;
  stopProductRuntime: () => void | Promise<void>;
};

let intent: 'playing' | 'paused' | 'stopped' = 'stopped';
let generation = 0;
let pauseAfterStartup: (() => void | Promise<void>) | null = null;
const intentListeners = new Set<(value: typeof intent) => void>();
function setIntent(value: typeof intent): void {
  if (intent === value) return;
  intent = value;
  for (const listener of intentListeners) listener(value);
}
export function productMediaSessionAllowsBackgroundResume(): boolean { return intent === 'playing'; }
export function productMediaSessionIsActive(): boolean { return intent !== 'stopped'; }
export function subscribeProductMediaSessionIntent(listener: (value: typeof intent) => void): () => void {
  intentListeners.add(listener);
  listener(intent);
  return () => { intentListeners.delete(listener); };
}

function setHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null): void {
  try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* browser unsupported action */ }
}

export function setupProductIOSMediaSession({
  resumeProductRuntime,
  suspendProductRuntime,
  stopProductRuntime,
}: ProductMediaSessionControls): void {
  setIntent('playing');
  pauseAfterStartup = suspendProductRuntime;
  const current = ++generation;
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

  if (typeof MediaMetadata !== 'undefined') {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'Kesshō',
      artist: 'Kessho',
      album: 'Ambient Dreams',
    });
  }

  navigator.mediaSession.playbackState = 'playing';
  setHandler('play', () => {
    if (current !== generation || intent !== 'paused') return;
    setIntent('playing');
    void Promise.resolve(resumeProductRuntime()).then(() => {
      if (current === generation && intent === 'playing') navigator.mediaSession.playbackState = 'playing';
    }).catch(() => { if (current === generation && intent === 'playing') { setIntent('paused'); navigator.mediaSession.playbackState = 'paused'; } });
  });
  setHandler('pause', () => {
    if (current !== generation || intent !== 'playing') return;
    // Record intent synchronously, before a visibility event or async suspend.
    setIntent('paused');
    navigator.mediaSession.playbackState = 'paused';
    void Promise.resolve(suspendProductRuntime()).catch(() => undefined);
  });
  setHandler('stop', () => {
    if (current !== generation) return;
    stopProductIOSMediaSession();
    if (typeof window === 'undefined' || window.dispatchEvent(new Event('kessho:terminal-playback-stop', { cancelable: true }))) {
      void Promise.resolve(stopProductRuntime()).catch(() => undefined);
    }
  });
}

export function connectProductMediaSessionToAudio(): void {
  // The synchronous setup hook precedes asynchronous asset/worklet startup.
  // An OS Pause during that interval must still suspend the accepted start.
  if (intent === 'paused' && pauseAfterStartup) void Promise.resolve(pauseAfterStartup()).catch(() => undefined);
}

export function stopProductIOSMediaSession(): void {
  setIntent('stopped');
  pauseAfterStartup = null;
  ++generation;
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.metadata = null;
    setHandler('play', null);
    setHandler('pause', null);
    setHandler('stop', null);
  }
}
