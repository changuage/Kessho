import { studioNotice } from '../ui/shared/studioPrompt';
import { useCallback, useMemo } from 'react';

type ProductRuntimePlaybackAction = () => void | Promise<unknown>;

type ProductRuntimeJourneyPlaybackOptions = {
  activeJourneyPresetName: string;
  config: unknown;
  play: () => void;
  isStarting?: boolean;
  validation: {
    playable: boolean;
    issues: readonly string[];
  };
};

export type ProductRuntimePlaybackUiPropsOptions = {
  playbackIsRunning: boolean;
  isJourneyPlaying: boolean;
  startProductPlayback: ProductRuntimePlaybackAction;
  stopProductPlayback: () => void;
  journey: ProductRuntimeJourneyPlaybackOptions;
};

export function useProductRuntimePlaybackUiProps({
  playbackIsRunning,
  isJourneyPlaying,
  startProductPlayback,
  stopProductPlayback,
  journey,
}: ProductRuntimePlaybackUiPropsOptions) {
  const anyPlaybackIsRunning = playbackIsRunning || isJourneyPlaying || Boolean(journey.isStarting);
  const startProductPlaybackFromUi = useCallback((): void => {
    void startProductPlayback();
  }, [startProductPlayback]);
  const toggleSnowflakePlayback = useCallback((): void => {
    if (anyPlaybackIsRunning) {
      stopProductPlayback();
      return;
    }
    if (journey.activeJourneyPresetName && journey.config) {
      if (!journey.validation.playable) {
        studioNotice(`Journey cannot play yet:\n\n${journey.validation.issues.join('\n')}`);
        return;
      }
      journey.play();
      return;
    }
    void startProductPlayback();
  }, [anyPlaybackIsRunning, journey, startProductPlayback, stopProductPlayback]);

  return useMemo(() => ({
    advancedTransportButton: {
      isPlaying: anyPlaybackIsRunning,
      onStart: startProductPlaybackFromUi,
      onStop: stopProductPlayback,
    },
    journeyPlaybackProps: {
      isPlaying: playbackIsRunning,
      onStopAudio: stopProductPlayback,
    },
    snowflakePlaybackProps: {
      isPlaying: anyPlaybackIsRunning,
      onTogglePlay: toggleSnowflakePlayback,
    },
  }), [anyPlaybackIsRunning, playbackIsRunning, startProductPlaybackFromUi, stopProductPlayback, toggleSnowflakePlayback]);
}
