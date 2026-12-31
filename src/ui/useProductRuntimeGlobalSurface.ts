import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GlobalPageProps } from './global/GlobalPage';
import { useVisibleInterval } from './hooks/useVisibleInterval';
import type { ProductRuntimeAutoStopSurface } from './productRuntimeConstruction';

type ProductRuntimeGlobalProps = Pick<
  GlobalPageProps,
  | 'runtimeComparison'
  | 'isRecording'
  | 'recordFormats'
  | 'recordStems'
  | 'recordingAvailable'
  | 'recordingDuration'
  | 'stemRecordingAvailable'
  | 'formatRecordingTime'
  | 'onRecordFormatsChange'
  | 'onRecordStemsChange'
  | 'playbackTimerEnabled'
  | 'playbackTimerMinutes'
  | 'playbackTimerRemaining'
  | 'onTimerEnabledChange'
  | 'onTimerMinutesChange'
  | 'onTimerRemainingChange'
>;

type ProductRuntimeGlobalRecordingProps = Pick<
  ProductRuntimeGlobalProps,
  | 'isRecording'
  | 'recordFormats'
  | 'recordStems'
  | 'recordingAvailable'
  | 'recordingDuration'
  | 'stemRecordingAvailable'
  | 'formatRecordingTime'
  | 'onRecordFormatsChange'
  | 'onRecordStemsChange'
>;

type ProductRuntimeGlobalSurfaceOptions = {
  playbackIsRunning: boolean;
  productRuntimeAutoStop: ProductRuntimeAutoStopSurface;
  runtimeComparison: ProductRuntimeGlobalProps['runtimeComparison'];
  recordingProps: ProductRuntimeGlobalRecordingProps;
};

export function useProductRuntimeGlobalSurface({
  playbackIsRunning,
  productRuntimeAutoStop,
  runtimeComparison,
  recordingProps,
}: ProductRuntimeGlobalSurfaceOptions) {
  const [playbackTimerEnabled, setPlaybackTimerEnabled] = useState(false);
  const [playbackTimerMinutes, setPlaybackTimerMinutes] = useState(30);
  const [playbackTimerRemaining, setPlaybackTimerRemaining] = useState<number | null>(null);
  const playbackTimerTargetTimeRef = useRef<number | null>(null);
  const [resetRevision, setResetRevision] = useState(0);

  const resetPlaybackTimer = useCallback((): void => {
    playbackTimerTargetTimeRef.current = null;
    setPlaybackTimerRemaining(null);
  }, []);

  const updatePlaybackTimerProjection = useCallback(() => {
    if (!playbackIsRunning || !playbackTimerEnabled) return;

    const targetTime = playbackTimerTargetTimeRef.current;
    if (targetTime === null) return;

    const remainingMs = targetTime - Date.now();
    if (remainingMs <= 0) {
      playbackTimerTargetTimeRef.current = null;
      setPlaybackTimerRemaining(0);
      return;
    }

    const nextRemaining = Math.ceil(remainingMs / 1000);
    setPlaybackTimerRemaining(prev => (prev === nextRemaining ? prev : nextRemaining));
  }, [
    playbackIsRunning,
    playbackTimerEnabled,
    resetPlaybackTimer,
  ]);

  useEffect(() => {
    if (playbackIsRunning && playbackTimerEnabled) {
      const seconds = playbackTimerMinutes * 60;
      playbackTimerTargetTimeRef.current = Date.now() + seconds * 1000;
      setPlaybackTimerRemaining(seconds);
      if (productRuntimeAutoStop.available) productRuntimeAutoStop.setAutoStopSeconds(seconds);
    } else {
      resetPlaybackTimer();
      // The native STOP also cancels an active timer. Do not enqueue idle
      // cancellations that could execute against the next Play generation.
      if (playbackIsRunning && productRuntimeAutoStop.available) productRuntimeAutoStop.setAutoStopSeconds(null);
    }
  }, [playbackIsRunning, playbackTimerEnabled, playbackTimerMinutes, resetRevision,
    productRuntimeAutoStop, resetPlaybackTimer]);

  const requestTimerReset = useCallback((_seconds: number) => {
    setResetRevision(revision => revision + 1);
  }, []);

  useVisibleInterval(updatePlaybackTimerProjection, 1000, {
    enabled: playbackIsRunning && playbackTimerEnabled,
    immediate: false,
  });

  const globalRuntimeProps = useMemo((): ProductRuntimeGlobalProps => ({
    runtimeComparison,
    ...recordingProps,
    playbackTimerEnabled,
    playbackTimerMinutes,
    playbackTimerRemaining,
    onTimerEnabledChange: setPlaybackTimerEnabled,
    onTimerMinutesChange: setPlaybackTimerMinutes,
    onTimerRemainingChange: requestTimerReset,
  }), [
    playbackTimerEnabled,
    playbackTimerMinutes,
    playbackTimerRemaining,
    recordingProps,
    requestTimerReset,
    runtimeComparison,
  ]);

  return {
    globalRuntimeProps,
    resetPlaybackTimer,
  };
}
