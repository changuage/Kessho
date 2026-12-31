import { CutIcon } from '../cutPaper/CutIcon';
import {createPortal} from 'react-dom';
import { getEffectiveSequencerBpm } from '../../audio/transport';
import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { applyDelay, fromState, readDelay } from '../../audio/delayStudio.js';
import { PresetDropdown } from '../../presets/PresetDropdown';
import { getPresetStore } from '../../presets/PresetStore';
import { getVersionData } from '../../presets/codec';
import type { SliderState } from '../state';
import { mountDelay } from './studio/studio.js';
import DelayPage, { type DelayPageProps } from './DelayPage';
import { changeDelayRenderer, creativeDelayPresetOptions } from './delayRendererParity';

type Props = {
  state: SliderState;
  theme: 'dark' | 'light';
  onStateChange: Dispatch<SetStateAction<SliderState>>;
  beforeEdit: () => void;
  isRunning: boolean;
};
function DelayStudio({ state, theme, onStateChange, beforeEdit, isRunning }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const surface = useRef<ReturnType<typeof mountDelay>>();
  const current = useRef({ state, onStateChange, beforeEdit });
  const showNames = useCallback((names: string[]) => {
    surface.current?.library(names, async name => {
      const entry = await getPresetStore().load('source', name, 'delay');
      const data = entry && getVersionData(entry);
      if (!data) return null;
      // A Studio slot requires an actual Studio document; do not silently
      // reinterpret a legacy standalone Delay as new engine settings.
      return readDelay(data.delayStudioV1);
    });
  }, []);
  const [buttons,setButtons]=useState<Element[]>([]);
  const [error,setError] = useState('');
  useLayoutEffect(() => { current.current = { state, onStateChange, beforeEdit }; });
  useLayoutEffect(() => {
    if (!element.current) return;
    const initial = current.current.state;
    const editor = mountDelay(element.current, fromState(initial), Math.min(400, getEffectiveSequencerBpm(initial)), doc => {
      current.current.beforeEdit();
      current.current.onStateChange(prev => readDelay(prev.delayStudioV1) ? applyDelay(prev, doc) : prev);
    });
    setButtons(Array.from(element.current.shadowRoot?.querySelectorAll('#focusA, #focusB') ?? []));
    surface.current = editor;
    return () => { surface.current = undefined; editor.dispose(); };
  }, []);
  useLayoutEffect(() => {
    surface.current?.sync(fromState(state), Math.min(400, getEffectiveSequencerBpm(state)), !state.delayStudioV1);
  }, [state]);
  return <section className="creative-fx-page" aria-label="Delay Studio">
    {buttons.map(b=>createPortal(<CutIcon id={b.id==='focusA'?'delayA':'delayB'} size={21} dark={theme==='dark'}/>,b,b.id))}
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
        <PresetDropdown className="delay-library" level="source" scope="delay" state={state} presetOptions={creativeDelayPresetOptions} onPresetNames={showNames}
          saveButtonLabel="Save" saveDialogTitle="Save delay preset" defaultSaveName="My delay"
          onStateChange={onStateChange} onLoad={(_entry,data) => {
            if (data.delayStudioV1 != null && !readDelay(data.delayStudioV1)) {
              setError('This delay preset has invalid controls. Your sound is unchanged.');
              return false;
            }
            if (isRunning && !readDelay(data.delayStudioV1)) {
              setError('Stop playback before recalling an Original Delay preset.');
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

export function CreativeDelayPage(props: Props & DelayPageProps) {
  const { state, isRunning, beforeEdit, onStateChange } = props;
  const activeMode = readDelay(state.delayStudioV1) ? 'studio' : 'original';
  const [pending, setPending] = useState<'original' | 'studio' | null>(null);
  const [notice, setNotice] = useState('');
  useLayoutEffect(() => { setPending(null); setNotice(''); }, [activeMode, isRunning]);
  return <>
    <div className="studio-delay-compatibility" style={{padding:'4px 12px 8px',color:'var(--cp-soft)',fontSize:12}}>
      {activeMode==='original' ?
        <div role="group" aria-label="Delay compatibility">
          <span>Original Delay · playback preserved. Set up Studio to save this effect.</span>{' '}
          <button type="button" disabled={isRunning} onClick={()=>setPending('studio')}>Set up Studio</button>
          {isRunning && <small> Stop playback to change renderer.</small>}
        </div> :
        <details>
          <summary>Compatibility</summary>
          <p>Recall and edit older Delay settings without converting them automatically.</p>
          <button type="button" disabled={isRunning} onClick={()=>setPending('original')}>Use Original Delay controls</button>
          {isRunning && <small> Stop playback to change renderer.</small>}
        </details>}
      {pending && !isRunning && <div role="group" aria-label="Confirm Delay renderer change" style={{flexBasis:'100%'}}>
        <p>{pending==='studio' ? 'Studio uses independent stereo Delay A and four-head Delay B. This changes the sound; the stored Original preset is not changed. Choose Studio settings, then save a new copy.' : 'Original uses the previous Delay controls and remains playable. Save your Studio preset first to keep both endpoints and Studio-only settings; Original Delay cannot be saved as a new effect preset.'}</p>
        <button type="button" onClick={()=>{ beforeEdit(); onStateChange(prev=>changeDelayRenderer(prev,pending)); setPending(null); }}>Activate {pending==='studio'?'Studio':'Original'}</button>{' '}
        <button type="button" onClick={()=>setPending(null)}>Cancel</button>
      </div>}
      {notice && <small role="alert">{notice}</small>}
    </div>
    {activeMode==='studio' ? <DelayStudio {...props} /> : <DelayPage {...props} beforeSourcePresetLoad={(data)=>{
      if (data.delayStudioV1 != null && !readDelay(data.delayStudioV1)) { setNotice('This Delay preset has invalid controls. Your sound is unchanged.'); return false; }
      if (isRunning && readDelay(data.delayStudioV1)) { setNotice('Stop playback before recalling a Studio Delay preset.'); return false; }
      setNotice(''); if (readDelay(data.delayStudioV1)) beforeEdit(); return true;
    }} />}
  </>;
}
