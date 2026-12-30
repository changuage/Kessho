import { type CSSProperties } from 'react';
import type { PresetSummary } from '../presets/types';
import { PresetPicker } from '../presets/PresetPicker';
import { compositionState, journeyStart } from '../presets/previewAudio';
import { JourneyPresetGlyph } from './JourneyPresetGlyph';
import type { SavedPreset } from './state';


type SnowflakePresetLoaderProps = {
  presets: SavedPreset[];
  journeyPresets?: PresetSummary[];
  onLoadPreset: (preset: SavedPreset) => boolean | void | Promise<boolean | void>;
  onLoadJourneyPreset?: (name: string) => void | Promise<void>;
  buttonStyle?: CSSProperties;
  buttonLabel?: string;
  popupTop?: CSSProperties['top'];
  disableBlur?: boolean;
};

export function SnowflakePresetLoader({
  presets, journeyPresets = [], onLoadPreset, onLoadJourneyPreset, buttonStyle, buttonLabel,
}: SnowflakePresetLoaderProps) {
  return <PresetPicker style={buttonStyle} label="Presets" current={buttonLabel}
    tab={{
      label:'State',scope:'global',
      items:presets.map(p=>({...p, id:p.name, library:p.source, updatedAt:Date.parse(p.timestamp)})),
      read:async name=>compositionState(presets.find(p=>p.name===name)!),
      load:name=>onLoadPreset(presets.find(p=>p.name===name)!),
    }}
    journey={onLoadJourneyPreset ? {
      label:'Journey',scope:'journey',
      items:journeyPresets.map(p=>({...p,id:p.name,
        icon:<JourneyPresetGlyph preview={p.journeyPreview} color="currentColor" mutedColor="var(--cp-dim)" />})),
      read:name=>journeyStart(name,presets),
      load:onLoadJourneyPreset,
    }:undefined} />;
}
