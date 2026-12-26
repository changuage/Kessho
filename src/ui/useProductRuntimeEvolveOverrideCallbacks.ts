import type { MutableRefObject } from 'react';

import { useRuntimeEvolveOverrideCallbacks } from './useRuntimeEvolveOverrideCallbacks';
import type { PitchSettings, StepOverrides, SubLaneKind, SubLaneState } from './sequencer/useEuclideanSequencer';

import type { EvolvedOverrideDelivery, SequencerHomeCaptureRequest } from './sequencer/evolvedLaneInbox';

type ProductRuntimeEvolveOverrideCallback = (laneIndex: number, overrides: unknown) => void;
type ProductRuntimeSynthNoteRangeCallback = (laneIndex: number, noteMin: number, noteMax: number) => void;

export type ProductRuntimeEvolveOverrideCallbacksOptions = {
  activeTab: string;
  createDefaultPitchSettings: (laneCount?: number) => PitchSettings[];
  drumStepOverridesRef: MutableRefObject<StepOverrides | undefined>;
  drumSubLaneStatesRef: MutableRefObject<Record<SubLaneKind, SubLaneState>[] | undefined>;
  drumSwingsRef: MutableRefObject<number[] | undefined>;
  drumPitchSettingsRef: MutableRefObject<PitchSettings[] | undefined>;
  synthStepOverridesRef: MutableRefObject<StepOverrides | undefined>;
  synthSubLaneStatesRef: MutableRefObject<Record<SubLaneKind, SubLaneState>[] | undefined>;
  synthSwingsRef: MutableRefObject<number[] | undefined>;
  synthPitchSettingsRef: MutableRefObject<PitchSettings[] | undefined>;
  setProductDrumEvolveOverridesChangedCallback: (callback: ProductRuntimeEvolveOverrideCallback | null) => void;
  setProductSynthEvolveOverridesChangedCallback: (callback: ProductRuntimeEvolveOverrideCallback | null) => void;
  setProductSynthNoteRangeEvolvedCallback: (callback: ProductRuntimeSynthNoteRangeCallback | null) => void;
};

export function useProductRuntimeEvolveOverrideCallbacks({
  setProductDrumEvolveOverridesChangedCallback,
  setProductSynthEvolveOverridesChangedCallback,
  setProductSynthNoteRangeEvolvedCallback,
  ...options
}: ProductRuntimeEvolveOverrideCallbacksOptions): {
  drumEvolvedOverrides: EvolvedOverrideDelivery | undefined;
  synthEvolvedOverrides: EvolvedOverrideDelivery | undefined;
  beginDrumHomeCapture: (laneIndex: number) => SequencerHomeCaptureRequest;
  beginSynthHomeCapture: (laneIndex: number) => SequencerHomeCaptureRequest;
} {
  return useRuntimeEvolveOverrideCallbacks({
    ...options,
    setDrumEvolveOverridesChangedCallback: setProductDrumEvolveOverridesChangedCallback,
    setSynthEvolveOverridesChangedCallback: setProductSynthEvolveOverridesChangedCallback,
    setSynthNoteRangeEvolvedCallback: setProductSynthNoteRangeEvolvedCallback,
  });
}
