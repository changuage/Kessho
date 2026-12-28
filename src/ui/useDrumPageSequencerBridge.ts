import type { SequencerHomeCaptureRequest } from './sequencer/evolvedLaneInbox';
import { useCallback, useMemo, useRef, type MutableRefObject } from 'react';

import type { ClockDivision, DrumStepOverrides } from '../audio/drumSeqTypes';
import type { StepOverrides, SubLaneKind, SubLaneState, PitchSettings, EvolveConfig } from './sequencer/useEuclideanSequencer';
import { sanitizeSequencerSubLaneStates } from './usePresetSequencerRestore';

type DrumPageSequencerBridgeOptions = {
  captureProductDrumEuclidLaneHome: (
    laneIdx: number,
    pitchSettings?: PitchSettings,
    pitchState?: SubLaneState | null,
    options?: { stepOverrides?: DrumStepOverrides; subLaneStates?: Record<SubLaneKind, SubLaneState>[]; homeCaptureRequest?: SequencerHomeCaptureRequest },
  ) => void;
  diceProductDrumEuclidLane: (laneIdx: number, intensity: number) => void;
  drumClockDivsRef: MutableRefObject<ClockDivision[] | undefined>;
  drumEvolveConfigsRef: MutableRefObject<EvolveConfig[] | undefined>;
  drumLinkedRef: MutableRefObject<boolean[] | undefined>;
  drumPitchSettingsRef: MutableRefObject<PitchSettings[] | undefined>;
  drumStepOverridesRef: MutableRefObject<StepOverrides | undefined>;
  drumSubLaneStatesRef: MutableRefObject<Record<SubLaneKind, SubLaneState>[] | undefined>;
  drumSwingsRef: MutableRefObject<number[] | undefined>;
  resetProductDrumEuclidLaneHome: (laneIdx: number) => void;
  setProductDrumEuclidClockDivs: (divs: ClockDivision[]) => void;
  setProductDrumEuclidEvolveConfigs: (configs: EvolveConfig[]) => void;
  setProductDrumEuclidSwings: (swings: number[]) => void;
  setProductDrumPitchSettings: (settings: PitchSettings[]) => void;
  setProductDrumStepOverrides: (overrides: DrumStepOverrides, subLaneStates?: Record<SubLaneKind, SubLaneState>[], laneIndices?: readonly number[]) => void;
  setProductDrumSubLaneEnabled: (enabled: Record<string, boolean>[]) => void;
};

function subLaneEnabledFlags(states: Record<SubLaneKind, SubLaneState>[]): Record<string, boolean>[] {
  return states.map((state) => {
    const out: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(state)) {
      out[key] = value.enabled;
    }
    return out;
  });
}

export function useDrumPageSequencerBridge({
  captureProductDrumEuclidLaneHome,
  diceProductDrumEuclidLane,
  drumClockDivsRef,
  drumEvolveConfigsRef,
  drumLinkedRef,
  drumPitchSettingsRef,
  drumStepOverridesRef,
  drumSubLaneStatesRef,
  drumSwingsRef,
  resetProductDrumEuclidLaneHome,
  setProductDrumEuclidClockDivs,
  setProductDrumEuclidEvolveConfigs,
  setProductDrumEuclidSwings,
  setProductDrumPitchSettings,
  setProductDrumStepOverrides,
  setProductDrumSubLaneEnabled,
}: DrumPageSequencerBridgeOptions) {
  const engineStepOverridesRef = useRef<DrumStepOverrides | undefined>(undefined);

  const onEvolveConfigsChange = useCallback((configs: EvolveConfig[]) => {
    drumEvolveConfigsRef.current = configs;
    setProductDrumEuclidEvolveConfigs(configs);
  }, [drumEvolveConfigsRef, setProductDrumEuclidEvolveConfigs]);

  const onRawStepOverridesChange = useCallback((raw: StepOverrides) => {
    drumStepOverridesRef.current = raw;
  }, [drumStepOverridesRef]);

  const onStepOverridesChange = useCallback((
    overrides: DrumStepOverrides,
    subLaneStates?: Record<SubLaneKind, SubLaneState>[],
    laneIndices?: readonly number[],
  ) => {
    engineStepOverridesRef.current = overrides;
    setProductDrumStepOverrides(overrides, subLaneStates ?? drumSubLaneStatesRef.current, laneIndices);
  }, [drumSubLaneStatesRef, setProductDrumStepOverrides]);

  const onPitchSettingsChange = useCallback((settings: PitchSettings[], live = settings) => {
    drumPitchSettingsRef.current = settings;
    setProductDrumPitchSettings(live);
  }, [drumPitchSettingsRef, setProductDrumPitchSettings]);

  const onSubLaneStatesChange = useCallback((states: Record<SubLaneKind, SubLaneState>[], live = states) => {
    const sanitized = sanitizeSequencerSubLaneStates(states) ?? states;
    drumSubLaneStatesRef.current = sanitized;
    setProductDrumSubLaneEnabled(subLaneEnabledFlags(live === states ? sanitized : live));
  }, [drumSubLaneStatesRef, setProductDrumSubLaneEnabled]);

  const onClockDivsChange = useCallback((divs: ClockDivision[]) => {
    drumClockDivsRef.current = divs;
    setProductDrumEuclidClockDivs(divs);
  }, [drumClockDivsRef, setProductDrumEuclidClockDivs]);

  const onSwingsChange = useCallback((swings: number[]) => {
    drumSwingsRef.current = swings;
    setProductDrumEuclidSwings(swings);
  }, [drumSwingsRef, setProductDrumEuclidSwings]);

  const onLinkedChange = useCallback((linked: boolean[]) => {
    drumLinkedRef.current = linked;
  }, [drumLinkedRef]);

  const captureEvolveHome = useCallback((laneIdx: number, pitchState?: SubLaneState | null, request?: SequencerHomeCaptureRequest) => {
    captureProductDrumEuclidLaneHome(
      laneIdx,
      drumPitchSettingsRef.current?.[laneIdx],
      pitchState ?? drumSubLaneStatesRef.current?.[laneIdx]?.pitch,
      {
        stepOverrides: engineStepOverridesRef.current,
        homeCaptureRequest: request,
        subLaneStates: drumSubLaneStatesRef.current,
      },
    );
  }, [captureProductDrumEuclidLaneHome, drumPitchSettingsRef, drumSubLaneStatesRef]);

  return useMemo(() => ({
    captureEvolveHome,
    diceLane: diceProductDrumEuclidLane,
    onClockDivsChange,
    onEvolveConfigsChange,
    onLinkedChange,
    onPitchSettingsChange,
    onRawStepOverridesChange,
    onStepOverridesChange,
    onSubLaneStatesChange,
    onSwingsChange,
    resetEvolveHome: resetProductDrumEuclidLaneHome,
  }), [
    captureEvolveHome,
    diceProductDrumEuclidLane,
    onClockDivsChange,
    onEvolveConfigsChange,
    onLinkedChange,
    onPitchSettingsChange,
    onRawStepOverridesChange,
    onStepOverridesChange,
    onSubLaneStatesChange,
    onSwingsChange,
    resetProductDrumEuclidLaneHome,
  ]);
}
