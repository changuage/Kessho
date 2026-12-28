import React from 'react';
import type { SliderState } from '../state';
import type { SliderRendererProps, SliderRuntimeRendererProps } from '../sliderSystem';
import type { DrumVoiceType } from '../../audio/drumSynth';
import type { DrumVoiceConfig } from '../../audio/drumVoiceConfig';
import { QUANTIZATION } from '../state';
import EnvelopeVisualizer from './EnvelopeVisualizer';

interface VoiceCardAdvancedProps {
  voice: DrumVoiceType;
  config: DrumVoiceConfig;
  state: SliderState;
  onParamChange: (key: keyof SliderState, value: SliderState[keyof SliderState]) => void;
  sliderProps: (paramKey: keyof SliderState) => SliderRuntimeRendererProps<keyof SliderState>;
  SliderComponent: React.ComponentType<SliderRendererProps<keyof SliderState>>;
  isTriggered?: boolean;
  analyserNode?: AnalyserNode;
  liveCaptureEnabled?: boolean;
}

function formatAdvancedValue(value: number, unit?: string): string {
  if (unit === 'Hz' || unit === 'ms') return String(Math.round(value));
  if (unit === '%') return String(Math.round(value * 100));
  return value.toFixed(2);
}

function isEnvelopeTimeSlider(sectionName: string, def: DrumVoiceConfig['sections'][string][number]): boolean {
  if (def.type !== 'range') return false;
  if (def.key === 'drumBeepHiModEnvDecay' || def.key === 'drumBeepHiNoiseDecay') return true;
  if (def.unit !== 'ms') return false;
  return sectionName === 'Envelope' || sectionName === 'Pitch Env' || def.key.toLowerCase().includes('envdecay');
}

const VoiceCardAdvanced: React.FC<VoiceCardAdvancedProps> = ({
  voice,
  config,
  state,
  onParamChange,
  sliderProps,
  SliderComponent,
  isTriggered = false,
  analyserNode,
  liveCaptureEnabled = true,
}) => {
  const Slider = SliderComponent;
  const prefix = 'drum' + voice.charAt(0).toUpperCase() + voice.slice(1);
  const attack = (prefix + 'Attack') as keyof SliderState;
  const decay = (prefix + 'Decay') as keyof SliderState;
  const position = (key: keyof SliderState) => Math.log1p(Number(state[key])) / Math.log1p(QUANTIZATION[key]!.max);
  const ax = 10 + 125 * position(attack),
    dx = ax + 18 + (294 - ax) * position(decay);
  return (
    <div>
      <svg className="paper-envelope" viewBox="0 0 320 74" aria-label="Amplitude envelope">
        <path d="M8 62H312" stroke="currentColor" opacity=".3" />
        <path
          d={`M8 62 L${ax} 10 Q${ax + 12} 61 ${dx} 62 Z`}
          fill="currentColor"
          fillOpacity=".08"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        {([attack, decay] as const).map((key, i) => (
          <circle
            key={key}
            cx={i ? dx : ax}
            cy={i ? 62 : 10}
            r="7"
            fill="currentColor"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
              const x = ((e.clientX - rect.left) * 320) / rect.width;
              const fraction = Math.min(1, Math.max(0, i ? (x - ax - 18) / (294 - ax) : (x - 10) / 125));
              const range = QUANTIZATION[key]!;
              onParamChange(key, Math.max(range.min, Math.round(Math.expm1(fraction * Math.log1p(range.max)))));
            }}
          >
            <title>
              {i ? 'Decay' : 'Attack'} · {String(state[key])} ms
            </title>
          </circle>
        ))}
      </svg>
      {liveCaptureEnabled && (
        <EnvelopeVisualizer
          voice={voice}
          state={state}
          analyserNode={analyserNode}
          isTriggered={isTriggered}
          liveCaptureEnabled={liveCaptureEnabled}
        />
      )}
      {Object.entries(config.sections)
        .sort(([a], [b]) => Number(b === 'Envelope') - Number(a === 'Envelope'))
        .map(([sectionName, defs]) => {
          if (sectionName === 'Variation') return null;
          return (
            <div key={sectionName} className="param-section">
              <div className="section-header">{sectionName}</div>
              <div className="section-body">
                {defs.map((def) => {
                  const paramKey = def.key as keyof SliderState;
                  if (def.type === 'select') {
                    return (
                      <div key={def.key} className="param-row">
                        <label>{def.label}</label>
                        <select
                          value={String(state[paramKey])}
                          data-key={def.key}
                          onChange={(e) =>
                            onParamChange(paramKey, e.target.value as SliderState[keyof SliderState])
                          }
                        >
                          {(def.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <span className="val">{String(state[paramKey])}</span>
                      </div>
                    );
                  }

                  const numVal = state[paramKey] as number;

                  return (
                    <div key={def.key} className="param-row param-row--slider">
                      <Slider
                        label={def.label}
                        value={numVal}
                        paramKey={paramKey}
                        onChange={onParamChange as (key: keyof SliderState, value: number) => void}
                        format={(value: number) => formatAdvancedValue(value, def.unit)}
                        unit={def.unit === '%' ? '%' : undefined}
                        logarithmic={isEnvelopeTimeSlider(sectionName, def)}
                        {...sliderProps(paramKey)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
    </div>
  );
};

export default VoiceCardAdvanced;
