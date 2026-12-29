import { getEffectiveSequencerBpm } from '../../audio/transport';
import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { applyDelay, fromState, readDelay } from '../../audio/delayStudio.js';
import { PresetDropdown } from '../../presets/PresetDropdown';
import type { UsePresetsOptions } from '../../presets/usePresets';
import { getPresetStore } from '../../presets/PresetStore';
import { applyCascade, getVersionData } from '../../presets/codec';
import type { SliderState } from '../state';
import { mountDelay } from './studio/studio.js';

const options: UsePresetsOptions = {
  // A delay preset is deliberately independent of the Patch matrix, tempo
  // and all source sends. The full scene additionally stores those values.
  customExtract: state => ({ delayStudioV1: state.delayStudioV1 ?? JSON.stringify(fromState(state)) }),
  customApply: (state, data) => {
    if (data.delayStudioV1 != null) {
      const doc = readDelay(data.delayStudioV1);
      return doc ? applyDelay(state, doc) : state;
    }
    const previous = applyCascade(state, data, 3, 'delay');
    return applyDelay(state, fromState({ ...previous, delayStudioV1: undefined }));
  },
};

type Props = {
  state: SliderState;
  theme: 'dark' | 'light';
  onStateChange: Dispatch<SetStateAction<SliderState>>;
  beforeEdit: () => void;
};
export function CreativeDelayPage({ state, theme, onStateChange, beforeEdit }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const surface = useRef<ReturnType<typeof mountDelay>>();
  const current = useRef({ state, onStateChange, beforeEdit });
  const showNames = useCallback((names: string[]) => {
    surface.current?.library(names, async name => {
      const entry = await getPresetStore().load('source', name, 'delay');
      const data = entry && getVersionData(entry);
      if (!data) return null;
      if (data.delayStudioV1 != null) return readDelay(data.delayStudioV1);
      return fromState({ ...applyCascade(current.current.state, data, 3, 'delay'), delayStudioV1: undefined });
    });
  }, []);
  const [error,setError] = useState('');
  useLayoutEffect(() => { current.current = { state, onStateChange, beforeEdit }; });
  useLayoutEffect(() => {
    if (!element.current) return;
    const initial = current.current.state;
    const editor = mountDelay(element.current, fromState(initial), Math.min(400, getEffectiveSequencerBpm(initial)), doc => {
      current.current.beforeEdit();
      current.current.onStateChange(prev => applyDelay(prev, doc));
    }, bpm => {
      current.current.beforeEdit();
      current.current.onStateChange(prev => ({
        ...prev, sequencerMasterBPM: bpm,
        transportPrimaryClock: prev.transportPrimaryClock === 'seconds' ? 'bpm' : prev.transportPrimaryClock,
      }));
    });
    surface.current = editor;
    return () => { surface.current = undefined; editor.dispose(); };
  }, []);
  useLayoutEffect(() => {
    surface.current?.sync(fromState(state), Math.min(400, getEffectiveSequencerBpm(state)), !state.delayStudioV1);
  }, [state]);
  return <section className="creative-fx-page" aria-label="Delay Studio">
    <style>{`
      [aria-label="Delay Studio"], [aria-label="Delay Studio"] > div:last-child {
        min-width: 0;
        width: 100%;
        contain: inline-size;
      }
      .app-container .delay-library > button {
        min-width: 32px !important;
        min-height: 36px !important;
        color: inherit !important;
        font-size: 14px !important;
      }
      .app-container .delay-library > button[title="Save"] {
        border-bottom: 2px solid currentColor !important;
        font-size: 13px !important;
      }
      .app-container .delay-library select { font-size: 14px !important; min-height: 36px }
      @media(max-width: 540px) {
        .delay-library-title { display: none }
        .app-container .delay-library select { font-size: 16px !important }
      }
    `}</style>
    <div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',padding:'2px 12px 10px'}}>
      <strong className="delay-library-title">Delay</strong>
      <div style={{flex:'1 1 270px',maxWidth:510,minWidth:0}}>
        <PresetDropdown className="delay-library" level="source" scope="delay" state={state} presetOptions={options} onPresetNames={showNames}
          saveButtonLabel="Save" saveDialogTitle="Save delay preset" defaultSaveName="My delay"
          onStateChange={onStateChange} onLoad={(_entry,data) => {
            if (data.delayStudioV1 != null && !readDelay(data.delayStudioV1)) {
              setError('This delay preset has invalid controls. Your sound is unchanged.');
              return false;
            }
            setError('');
            beforeEdit();
            return true;
          }} />
      </div>
      {error && <small role="alert">{error}</small>}
    </div>
    <div ref={element} className={theme==='dark'?'night':''}/>
  </section>;
}
