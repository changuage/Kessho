import { useCallback, type Dispatch, type SetStateAction } from 'react';

export type ProductRuntimeStopActionOptions = {
  stopProductPlayback: () => void;
  isJourneyPlaying: boolean;
  stopJourney: () => void;
  stopJourneyMorphPlayback: (resetPosition: boolean) => void;
  setIsJourneyPlaying: Dispatch<SetStateAction<boolean>>;
  resetPlaybackTimer: () => void;
};

export function useProductRuntimeStopAction({
  stopProductPlayback,
  isJourneyPlaying,
  stopJourney,
  stopJourneyMorphPlayback,
  setIsJourneyPlaying,
  resetPlaybackTimer,
}: ProductRuntimeStopActionOptions) {
  return useCallback(() => {
    stopProductPlayback();
    // Global transport controls the clock, never the authored group or lane switches.
    // Keeping those switches restores the same arrangement on the next global Play.
    stopJourney();
    stopJourneyMorphPlayback(isJourneyPlaying);
    setIsJourneyPlaying(false);
    resetPlaybackTimer();
  }, [
    isJourneyPlaying,
    resetPlaybackTimer,
    setIsJourneyPlaying,
    stopJourney,
    stopJourneyMorphPlayback,
    stopProductPlayback,
  ]);
}
