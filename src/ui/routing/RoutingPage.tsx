import { needsStudio, studioReturns, type StudioSetup } from '../creativeFx/studioSession';
import React from 'react';
import RoutingMatrix from '../global/RoutingMatrix';
import type { DualSliderRange } from '../DualSlider';
import type { SliderMode, SliderState } from '../state';
import MidiPage from '../midi/MidiPage';
import type { DawOutputDeviceSelection, DawOutputRoutingConfig } from '../../audio/dawOutputRouting';
import DawOutputPanel from './DawOutputPanel';
import RoutingMuteGroupsPanel from './RoutingMuteGroupsPanel';
import FxRoutingGraphView from './FxRoutingGraphView';
import { FX_ROUTING_NODE_ENABLE_KEYS, FX_ROUTING_NODE_IDS, FX_ROUTING_NODE_LABELS,isFxRoutingNodeActive,type FxRoutingGraphState, type FxRoutingNodeId } from './fxRoutingGraph';
import { ROUTING_SOURCE_REGISTRY } from './routingSourceRegistry';
import type { RoutingMuteGroupsController, RoutingMuteGroupsState } from './routingMuteGroups';
import './routing.css';
import '../cutPaper/earthPatchExact.css';

export interface RoutingPageProps {
  studioSetup?: StudioSetup;
  state: SliderState;
  isMobile: boolean;
  routingMuteGroups: RoutingMuteGroupsState;
  muteGroupsController: RoutingMuteGroupsController;
  onParamChange: (key: keyof SliderState, value: number) => void;
  onColumnParamChange: (key: keyof SliderState, value: number) => void;
  onBooleanParamChange: (key: keyof SliderState, value: boolean) => void;
  onToggleSource: (sourceId: string, enabled: boolean) => void;
  dawOutputRouting: DawOutputRoutingConfig;
  dawOutputDeviceSelection: DawOutputDeviceSelection;
  onDawOutputRoutingChange: (config: DawOutputRoutingConfig) => void;
  onDawOutputDeviceSelectionChange: (selection: DawOutputDeviceSelection) => void;
  sliderProps: (paramKey: keyof SliderState) => {
    mode: SliderMode;
    dualRange?: DualSliderRange;
    walkPosition?: number;
    isFlashing?: boolean;
    onCycleMode?: (key: keyof SliderState) => void;
    onDualRangeChange?: (key: keyof SliderState, min: number, max: number) => void;
  };
  onFxRoutingGraphChange: (graph: FxRoutingGraphState) => void;
  onOpenSynthPresetPool: (source: 'pad1' | 'pad2' | 'lead1' | 'lead2') => void;
}

export default function RoutingPage({
  studioSetup,
  state,
  isMobile,
  routingMuteGroups,
  muteGroupsController,
  onParamChange,
  onColumnParamChange,
  onBooleanParamChange,
  onToggleSource,
  dawOutputRouting,
  dawOutputDeviceSelection,
  onDawOutputRoutingChange,
  onDawOutputDeviceSelectionChange,
  sliderProps,
  onFxRoutingGraphChange,
  onOpenSynthPresetPool,
}: RoutingPageProps) {
  const [routingView, setRoutingView] = React.useState<'matrix' | 'nodes'>(() => {
    if (typeof window === 'undefined') return 'nodes';
    try {
      return window.sessionStorage.getItem('patch:view:v1') === 'matrix' ? 'matrix' : 'nodes';
    } catch {
      return 'nodes';
    }
  });
  React.useEffect(() => {
    try { window.sessionStorage.setItem('patch:view:v1', routingView); } catch { /* in-memory fallback */ }
  }, [routingView]);
  const toggleFxNode = React.useCallback((node: FxRoutingNodeId, enabled: boolean) => {
    for (const key of FX_ROUTING_NODE_ENABLE_KEYS[node][enabled ? 'enable' : 'disable']) {
      onBooleanParamChange(key as keyof SliderState, enabled);
    }
  }, [onBooleanParamChange]);
  return (
    <div className={`routing-root${isMobile ? ' mobile' : ''}`}>
      <div className="routing-container">
        <section
          className="routing-card"
          style={{ '--sc': '#a5c4d4' } as React.CSSProperties}
        >
          <div className="routing-card-header">
            <span className="routing-card-title">Patch <small className="cp-patch-fx-sub">FX routing</small></span>
            <div className="routing-view-tabs" role="tablist" aria-label="Patch view">
              {([['nodes', 'Nodes'], ['matrix', 'Matrix']] as const).map(([view, label]) => (
                <button key={view} type="button" role="tab" aria-selected={routingView === view}
                  className={routingView === view ? 'active' : ''} onClick={() => setRoutingView(view)}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {studioSetup && routingView === 'nodes' && studioReturns.filter(node => needsStudio(state,node)).map(node =>
            <div className="studio-setup" key={node}>
              <strong>{node === 'degrade' ? 'Degrade' : FX_ROUTING_NODE_LABELS[node]}</strong>
              <span>{studioSetup.running ? 'Stop playback to set up Studio.' : 'Studio settings missing'}</span>
              <button type="button" disabled={studioSetup.running || studioSetup.busy}
                onClick={() => studioSetup.prepare(node)} aria-label={'Set up Studio for ' + FX_ROUTING_NODE_LABELS[node]}>
                Set up Studio
              </button>
            </div>)}
          <div className="routing-card-body">
            {routingView === 'matrix' ? (
              <div className="cp-patch-matrix-workspace"><details className="cp-patch-matrix-activate">
                <summary>+ Activate</summary>
                <div className="cp-patch-activate-items"><small>Sound inputs</small>{ROUTING_SOURCE_REGISTRY.filter(source=>['pad1','pad2','lead1','lead2','sample1','sample2','drums','water','insects','nature'].includes(source.id)).map(source=><button type="button" key={source.id} aria-pressed={source.isEnabled(state)} onClick={()=>onToggleSource(source.id,!source.isEnabled(state))}>{source.label}</button>)}</div>
                <div className="cp-patch-activate-items"><small>FX returns</small>{FX_ROUTING_NODE_IDS.map(node=><button type="button" key={node} aria-pressed={isFxRoutingNodeActive(state,node)} onClick={()=>toggleFxNode(node,!isFxRoutingNodeActive(state,node))}>{FX_ROUTING_NODE_LABELS[node]}</button>)}
                  <button type="button" aria-pressed={Boolean(state.masterSaturationEnabled)} onClick={()=>onBooleanParamChange('masterSaturationEnabled',!state.masterSaturationEnabled)}>Master Saturation</button>
                  <button type="button" aria-pressed={Boolean(state.endCompEnabled)} onClick={()=>onBooleanParamChange('endCompEnabled',!state.endCompEnabled)}>Master Compression</button></div>
              </details><RoutingMatrix studioSetup={studioSetup}
                state={state}
                isMobile={isMobile}
                onParamChange={onParamChange}
                onColumnParamChange={onColumnParamChange}
                onToggleSource={onToggleSource}
                sliderProps={sliderProps}
                helpPage="routing"
                fxRoutingGraph={state.fxRoutingGraph}
                onFxRoutingGraphChange={onFxRoutingGraphChange}
              /></div>
            ) : (
              <FxRoutingGraphView studioSetup={studioSetup} state={state} graph={state.fxRoutingGraph} mobile={isMobile} onChange={onFxRoutingGraphChange}
                onParamChange={onParamChange} onBooleanParamChange={onBooleanParamChange}
                onToggleSource={onToggleSource} onToggleFxNode={toggleFxNode} sliderProps={sliderProps}
                onOpenSynthPresetPool={onOpenSynthPresetPool} />
            )}
            <details className="cp-patch-secondary"><summary>Mute groups &amp; random</summary><RoutingMuteGroupsPanel
              muteGroups={routingMuteGroups}
              activeSlotIndex={muteGroupsController.activeSlotIndex}
              selectedSlotIndex={muteGroupsController.selectedSlotIndex}
              onSelectSlot={muteGroupsController.selectSlot}
              onPressSlot={muteGroupsController.pressSlot}
              onSaveSlot={muteGroupsController.saveSlot}
              onSaveSelectedSlot={muteGroupsController.saveSelectedSlot}
              onClearSlot={muteGroupsController.clearSlot}
              onClearSelectedSlot={muteGroupsController.clearSelectedSlot}
              runtimeSnapshot={muteGroupsController.runtimeSnapshot}
              onUpdateSlotPhraseRange={muteGroupsController.updateSlotPhraseRange}
              onUpdateRandomSettings={muteGroupsController.updateRandomSettings}
            /></details>
          </div>
        </section>

        <details className="cp-patch-secondary"><summary>DAW outputs</summary><DawOutputPanel
          state={state}
          config={dawOutputRouting}
          deviceSelection={dawOutputDeviceSelection}
          onChange={onDawOutputRoutingChange}
          onDeviceSelectionChange={onDawOutputDeviceSelectionChange}
        /></details>

        <details className="cp-patch-secondary"><summary>MIDI routing</summary><MidiPage /></details>
      </div>
    </div>
  );
}
