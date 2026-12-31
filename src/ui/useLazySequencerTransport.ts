import { useCallback, type MutableRefObject } from 'react';
import type { SliderState } from './state';
import { useKeyboardScope } from './keyboard/useKeyboardScope';
import {
  applySequencerTransportPlan,
  planDrumSequencerTransportToggle,
  planSynthSequencerTransportToggle,
} from './sequencer/sequencerTransportPolicy';

type SelectStateChange = <K extends keyof SliderState>(key: K, value: SliderState[K]) => void;
type UseLazySequencerTransportOptions = {
  activeTab: string;
  uiMode: string;
  playbackIsRunning: boolean;
  isJourneyPlaying: boolean;
  stateRef: MutableRefObject<SliderState>;
  hasUserInteractedRef: MutableRefObject<boolean>;
  handleSelectChange: SelectStateChange;
  startPlayback: (state?: SliderState) => Promise<boolean>;
  isEditableShortcutTarget: (target: EventTarget | null) => boolean;
  drumLaneEnableTouchedRef: MutableRefObject<boolean>;
};

type LazySequencerTransportControls = {
  requestSequencerPlaybackStart: (statePatch?: Partial<SliderState>) => Promise<boolean>;
};

export function useLazySequencerTransport({
  activeTab,
  uiMode,
  playbackIsRunning,
  isJourneyPlaying,
  stateRef,
  hasUserInteractedRef,
  handleSelectChange,
  startPlayback,
  isEditableShortcutTarget,
  drumLaneEnableTouchedRef,
}: UseLazySequencerTransportOptions): LazySequencerTransportControls {
  const requestSequencerPlaybackStart = useCallback(async (statePatch?: Partial<SliderState>): Promise<boolean> => {
    if (isJourneyPlaying) return false;
    if (playbackIsRunning) return true;
    // An explicit sequencer start owns its current pattern and any armed take.
    // The global first-play preset would replace both during audio startup.
    hasUserInteractedRef.current = true;
    const patchedState = statePatch && Object.keys(statePatch).length > 0
      ? { ...stateRef.current, ...statePatch }
      : undefined;
    return startPlayback(patchedState);
  }, [hasUserInteractedRef, isJourneyPlaying, playbackIsRunning, startPlayback, stateRef]);

  const toggleLazySequencerTransport = useCallback((target: 'synth' | 'drums'): void => {
    const currentState = stateRef.current;
    const plan = target === 'synth'
      ? planSynthSequencerTransportToggle(currentState, 0, playbackIsRunning)
      : planDrumSequencerTransportToggle(currentState, 0, drumLaneEnableTouchedRef.current, playbackIsRunning);
    applySequencerTransportPlan(
      plan,
      handleSelectChange,
      !playbackIsRunning ? requestSequencerPlaybackStart : undefined,
    );
  }, [drumLaneEnableTouchedRef, handleSelectChange, playbackIsRunning, requestSequencerPlaybackStart, stateRef]);

  useKeyboardScope({
    priority: -100,
    onKeyDown: (event): void => {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code !== 'Space') return;
      if (event.target instanceof Element && event.target.closest('dialog,button,[role="button"]')) return;
      if (uiMode !== 'advanced' || (activeTab !== 'synth' && activeTab !== 'drums')) return;
      if (isEditableShortcutTarget(event.target)) return;
      event.preventDefault();
      toggleLazySequencerTransport(activeTab);
    },
  });

  return {
    requestSequencerPlaybackStart,
  };
}
