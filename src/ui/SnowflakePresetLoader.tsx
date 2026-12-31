import {privateStudioCloudRequested} from '../cloud/config';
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
  const exact=privateStudioCloudRequested();
  const stateKey=(p:SavedPreset)=>exact?(p.id??p.name):p.name;
  const journeyKey=(p:PresetSummary)=>exact?(p.remoteId??p.id??p.name):p.name;
  const stateByKey=(key:string)=>{const matches=presets.filter(p=>stateKey(p)===key);if(matches.length!==1)throw new Error('Choose an exact composition identity.');return matches[0]!;};
  const journeyByKey=(key:string)=>{const matches=journeyPresets.filter(p=>journeyKey(p)===key);if(matches.length!==1)throw new Error('Choose an exact Journey identity.');const p=matches[0]!;return exact&&(p.remoteId??p.id)?'@id:'+journeyKey(p):p.name;};
  return <PresetPicker style={buttonStyle} label="Presets" current={buttonLabel}
    tab={{
      label:'State',scope:'global',
      items:presets.map(p=>({...p, id:stateKey(p), library:p.source, updatedAt:Date.parse(p.timestamp)})),
      read:async key=>compositionState(stateByKey(key)),
      load:key=>onLoadPreset(stateByKey(key)),
    }}
    journey={onLoadJourneyPreset ? {
      label:'Journey',scope:'journey',
      items:journeyPresets.map(p=>({...p,id:journeyKey(p),
        icon:<JourneyPresetGlyph preview={p.journeyPreview} color="currentColor" mutedColor="var(--cp-dim)" />})),
      read:key=>journeyStart(journeyByKey(key),presets),
      load:key=>onLoadJourneyPreset(journeyByKey(key)),
    }:undefined} />;
}
