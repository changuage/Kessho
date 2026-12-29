import React from 'react';
import type { SliderMode, SliderState } from '../state';
import type { SliderRendererProps, SliderRuntimeRendererProps } from '../sliderSystem';
import { DRUM_VOICES, DRUM_VOICE_SCOPES } from '../../audio/drumVoiceConfig';
import type { DrumVoiceType } from '../../audio/drumSynth';
import VoiceCard from './VoiceCard';

interface DrumPanelProps {
  state: SliderState;
  isMobile: boolean;
  expandedPanels: Set<string>;
  togglePanel: (id: string) => void;
  onParamChange: (key: keyof SliderState, value: SliderState[keyof SliderState]) => void;
  sliderProps: (paramKey: keyof SliderState) => SliderRuntimeRendererProps<keyof SliderState>;
  getPresetNames: (voice: DrumVoiceType) => string[];
  triggerVoice: (voice: DrumVoiceType) => void;
  onAuditionPresetPreview?: (voice: DrumVoiceType, externalState: SliderState) => void | Promise<void>;
  onStateChange?: React.Dispatch<React.SetStateAction<SliderState>>;
  SliderComponent: React.ComponentType<SliderRendererProps<keyof SliderState>>;
  editingVoice: DrumVoiceType;
  setTriggerCallback: (callback: ((voice: string, velocity: number) => void) | null) => void;
  getAnalyserNode?: (voice: DrumVoiceType) => AnalyserNode | undefined;
  preloadAudioEngine?: () => Promise<unknown>;
  liveCaptureEnabled?: boolean;
  sliderModes?: Record<string, SliderMode>;
  dualSliderRanges?: Record<string, { min: number; max: number }>;
  onDualStateChange?: (
    relevantKeys: string[],
    dualRanges?: Record<string, { min: number; max: number }>,
    sliderModes?: Record<string, SliderMode>,
  ) => void;
}

const DrumPanel: React.FC<DrumPanelProps> = ({
  state,
  isMobile,
  expandedPanels,
  togglePanel,
  onParamChange,
  sliderProps,
  getPresetNames,
  triggerVoice,
  onAuditionPresetPreview,
  onStateChange,
  SliderComponent,
  editingVoice: voice,
  setTriggerCallback,
  getAnalyserNode,
  preloadAudioEngine,
  liveCaptureEnabled = true,
  sliderModes,
  dualSliderRanges,
  onDualStateChange,
}) => {
  const [triggered, setTriggered] = React.useState(false);
  React.useEffect(() => {
    let timer: number | undefined;
    setTriggered(false);
    setTriggerCallback((hit) => {
      if (hit !== voice || timer !== undefined || document.visibilityState !== 'visible') return;
      setTriggered(true);
      timer = window.setTimeout(() => {
        setTriggered(false);
        timer = undefined;
      }, 90);
    });
    return () => {
      setTriggerCallback(null);
      window.clearTimeout(timer);
    };
  }, [setTriggerCallback, voice]);

  return (
    <VoiceCard
      key={voice}
      voice={voice}
      config={DRUM_VOICES[voice]}
      panelId={DRUM_VOICE_SCOPES[voice]}
      state={state}
      isMobile={isMobile}
      isExpanded={expandedPanels.has(DRUM_VOICE_SCOPES[voice])}
      togglePanel={togglePanel}
      onParamChange={onParamChange}
      sliderProps={sliderProps}
      getPresetNames={getPresetNames}
      triggerVoice={triggerVoice}
      onAuditionPresetPreview={onAuditionPresetPreview}
      onStateChange={onStateChange}
      SliderComponent={SliderComponent}
      editingVoice={voice}
      isTriggered={triggered}
      getAnalyserNode={getAnalyserNode}
      preloadAudioEngine={preloadAudioEngine}
      liveCaptureEnabled={liveCaptureEnabled}
      sliderModes={sliderModes}
      dualSliderRanges={dualSliderRanges}
      onDualStateChange={onDualStateChange}
    />
  );
};

export default React.memo(DrumPanel);
