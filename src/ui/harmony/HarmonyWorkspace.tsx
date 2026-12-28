import { HARMONY_SCALE_INTERVALS } from '../../audio/harmony/harmonyScaleIntervals';
import { PerformanceSwitch } from '../performanceSession';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { HarmonyState } from '../../audio/harmony';
import { type HarmonyLiveLayerChangeHandler, type HarmonyProjection } from '../../audio/harmony/harmonyProjection';
import type { ProductManualSynthNote } from '../../audio/product/ProductEngineTypes';
import type { ProductLiveNoteEvent } from '../../audio/product/liveNoteEvents';
import type { SliderState } from '../state';
import type { CircleOfFifthsProps } from '../CircleOfFifths';
import { HarmonyEnginePanel } from './HarmonyEnginePanel';
import { HarmonyWorkspaceHeader } from './HarmonyWorkspaceHeader';
import { deriveHarmonyWorkspaceTonalContext, type HarmonyWorkspaceController } from './useHarmonyWorkspaceController';
import { captureHarmonyAuthoredSnapshot } from './useHarmonyWorkspaceController';
import { crossedHarmonyProgressionBoundary, createHarmonyAdoptionController, type HarmonyAdoptionController, type HarmonyBoundaryPosition } from './harmonyAdoptionController';
import type { TonalContextDisplay } from '../../audio/harmony/tonalContextAnalysis';
import { useFrameChordName } from './useFrameChordName';
import './HarmonyWorkspace.css';

export interface HarmonyWorkspaceProps {
  state: SliderState;
  harmonyState?: HarmonyState | null;
  harmonyProjection: HarmonyProjection;
  /** App-owned controller persists across Global/Synth tab unmounts. */
  controller: HarmonyWorkspaceController;
  onStateChange?: React.Dispatch<React.SetStateAction<SliderState>>;
  onAuditionNote?: (note: ProductManualSynthNote) => void;
  onAuditionNotes?: (notes: readonly ProductManualSynthNote[]) => Promise<void>;
  onLiveNoteStart?: (event: ProductLiveNoteEvent) => Promise<void>;
  onLiveNoteStop?: (event: ProductLiveNoteEvent) => void;
  CircleOfFifthsComponent?: React.ComponentType<CircleOfFifthsProps>;
  cofCurrentStep?: number;
  morphCoFViz?: { cofStep: number; startRoot: number; targetRoot: number } | null;
  morphPosition?: number;
  renderSlider: (key: 'cofDriftRate' | 'cofDriftRange' | 'tension', label: string) => React.ReactNode;
  onHarmonyLiveLayerChange?: HarmonyLiveLayerChangeHandler;
  isRunning?: boolean;
  /** Advisory context only; Engine state remains the sole mutation authority. */
  tonalContext?: TonalContextDisplay | null;
}

const HARMONY_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export function HarmonyWorkspace({ state, harmonyState, harmonyProjection, controller, onStateChange, onAuditionNote, onAuditionNotes, onLiveNoteStart, onLiveNoteStop, CircleOfFifthsComponent, cofCurrentStep = 0, morphCoFViz = null, morphPosition = 0, renderSlider, onHarmonyLiveLayerChange, isRunning = false, tonalContext = null }: HarmonyWorkspaceProps) {
  const projection = harmonyProjection;
  const actionsLocked = !projection.authoringAvailable;
  const liveRoot = ((Math.round(projection.activeFrame.rootMidi) % 12) + 12) % 12;
  const destination = projection.liveLayer?.destination;
  const centerChord = useFrameChordName(projection.activeFrame);
  const selectRoot = (root: number) => onHarmonyLiveLayerChange?.({
    kind: 'harmony-live', rootOffset: ((root - Math.round(projection.underlyingFrame.rootMidi) % 12 + 18) % 12) - 6,
    latched: true, destination: destination ?? null,
  });
  const workspaceTonalContext = useMemo(() => tonalContext ?? deriveHarmonyWorkspaceTonalContext(projection, Date.now(), isRunning), [projection, tonalContext, isRunning]);
  const adoptionControllerRef = useRef<HarmonyAdoptionController | null>(null);
  if (!adoptionControllerRef.current) adoptionControllerRef.current = createHarmonyAdoptionController({ rootNote: state.rootNote, manualScale: state.manualScale, cofCurrentStep: state.cofCurrentStep });
  const [adoptionView, setAdoptionView] = useState(() => adoptionControllerRef.current!.snapshot());
  const adoptionBeforeRef = useRef<ReturnType<typeof captureHarmonyAuthoredSnapshot> | null>(null);
  const adoptionModeRef = useRef<'playing' | 'preview' | null>(null);
  const boundaryPosition: HarmonyBoundaryPosition = { eventIndex: projection.position.eventIndex, absoluteBarIndex: projection.position.absoluteBarIndex };
  const boundaryRef = useRef<HarmonyBoundaryPosition>(boundaryPosition);
  const editableStateChange = actionsLocked ? undefined : controller.onStateChange;
  const historyLabel = controller.history.past.length > 0 ? controller.history.past[controller.history.past.length - 1]?.label : 'No authored edits';
  useEffect(() => {
    adoptionControllerRef.current?.syncAuthored({ rootNote: state.rootNote, manualScale: state.manualScale, cofCurrentStep: state.cofCurrentStep });
  }, [state.rootNote, state.manualScale, state.cofCurrentStep]);

  const advisoryTarget = workspaceTonalContext.preview?.top ?? workspaceTonalContext.playing.top;
  const advisoryMode = workspaceTonalContext.preview?.top ? 'preview' : workspaceTonalContext.playing.top ? 'playing' : null;
  const adoptionTarget = advisoryTarget ? { rootPitchClass: advisoryTarget.rootPitchClass, scaleId: advisoryTarget.scaleId, scaleName: advisoryTarget.scaleName } : null;
  const fixedTransitionTarget = adoptionView.isActive && adoptionView.transition ? { rootPitchClass: adoptionView.transition.targetRoot, scaleId: adoptionView.transition.targetScaleId, scaleName: adoptionView.transition.targetScaleName } : null;
  const visibleAdoptionTarget = fixedTransitionTarget ?? adoptionTarget;
  const adoptionTargetLabel = visibleAdoptionTarget ? `${HARMONY_NOTE_NAMES[((Math.round(visibleAdoptionTarget.rootPitchClass) % 12) + 12) % 12]} · ${visibleAdoptionTarget.scaleName ?? `Scale ${visibleAdoptionTarget.scaleId}`}` : null;
  const visibleAdoptionMode = adoptionView.isActive ? adoptionModeRef.current ?? advisoryMode : advisoryMode;

  const refreshAdoptionView = () => setAdoptionView(adoptionControllerRef.current!.snapshot());
  const handleAdopt = () => {
    if (!adoptionTarget || actionsLocked) return;
    adoptionBeforeRef.current = captureHarmonyAuthoredSnapshot(state);
    adoptionModeRef.current = advisoryMode;
    if (isRunning) {
      adoptionControllerRef.current!.startRunning({ effectiveRootMidi: projection.engine.rootMidi, effectiveScaleId: projection.engine.scaleId, target: adoptionTarget, preview: false, sourceNotePool: projection.underlyingFrame.currentNotePool });
      refreshAdoptionView();
      return;
    }
    const result = adoptionControllerRef.current!.adoptStopped(adoptionTarget, false);
    if (result.accepted && result.patch) controller.commitAuthoredStateChange((previous) => ({ ...previous, ...result.patch }), adoptionBeforeRef.current, 'Adopt harmony');
    refreshAdoptionView();
  };

  const handleCancelAdopt = () => {
    if (actionsLocked) return;
    const result = adoptionControllerRef.current!.cancel(true);
    if (result.accepted && result.patch) onStateChange?.((previous) => ({ ...previous, ...result.patch }));
    if (result.accepted) adoptionModeRef.current = null;
    refreshAdoptionView();
  };

  useEffect(() => {
    const crossed = crossedHarmonyProgressionBoundary(boundaryRef.current, boundaryPosition, projection.canonicalProgression, state.transportBarsPerPhrase);
    boundaryRef.current = boundaryPosition;
    if (!crossed || !adoptionControllerRef.current?.snapshot().isActive || actionsLocked) return;
    const result = adoptionControllerRef.current.advance(true);
    if (!result.patch) { refreshAdoptionView(); return; }
    if (result.complete) controller.commitAuthoredStateChange((previous) => ({ ...previous, ...result.patch }), adoptionBeforeRef.current ?? undefined, 'Adopt harmony');
    else onStateChange?.((previous) => ({ ...previous, ...result.patch }));
    refreshAdoptionView();
  }, [actionsLocked, boundaryPosition.absoluteBarIndex, boundaryPosition.eventIndex, controller, onStateChange, projection.canonicalProgression, state.transportBarsPerPhrase]);

  return (
    <section className="harmony-workspace harmony-card" aria-label="Harmony">
      <PerformanceSwitch page="global" chord={centerChord} />
      <div className="harmony-workspace-toolbar">
      <HarmonyWorkspaceHeader chord={centerChord} projection={projection} tonalContext={workspaceTonalContext} adoption={{ targetLabel: adoptionTargetLabel, mode: visibleAdoptionMode, active: adoptionView.isActive, onAdopt: handleAdopt, onCancel: handleCancelAdopt, disabled: actionsLocked || (!adoptionView.isActive && !adoptionTarget) }} />
        <div className="harmony-workspace-history" aria-label="Harmony history">
          {projection.liveLayer && <>
            <button type="button" title="Return to Engine on the next beat" onClick={() => onHarmonyLiveLayerChange?.(null, { explicitStop: true })}>Return</button>
            <button type="button" disabled={actionsLocked} title={actionsLocked ? 'Keep is available at a preset endpoint' : 'Set this key as Home'}
              onClick={() => {
                editableStateChange?.(previous => ({ ...previous, rootNote: liveRoot, cofCurrentStep: 0 }));
                onHarmonyLiveLayerChange?.(null, { explicitStop: true, immediate: true });
              }}>Keep</button>
          </>}
          {controller.canUndo && <button type="button" onClick={controller.undo} disabled={actionsLocked} title={historyLabel}>Undo</button>}
          {controller.canRedo && <button type="button" onClick={controller.redo} disabled={actionsLocked}>Redo</button>}
        </div>
      </div>
      <div className="harmony-workspace-body">
        <HarmonyEnginePanel
          state={state}
          harmonyState={harmonyState}
          harmonyProjection={projection}
          onStateChange={editableStateChange}
          onAuditionNote={actionsLocked ? undefined : onAuditionNote}
          onAuditionNotes={actionsLocked ? undefined : onAuditionNotes}
          onLiveNoteStart={!projection.liveAvailable ? undefined : onLiveNoteStart}
          onLiveNoteStop={!projection.liveAvailable ? undefined : onLiveNoteStop}
          onHarmonyLiveLayerChange={onHarmonyLiveLayerChange}
          isRunning={isRunning}
          tensionSlider={renderSlider('tension', 'Tension')}
          circle={CircleOfFifthsComponent && <CircleOfFifthsComponent
            homeRoot={state.rootNote}
            currentStep={morphCoFViz?.cofStep ?? cofCurrentStep}
            liveRoot={projection.liveLayer ? liveRoot : undefined}
            onSelectRoot={projection.liveAvailable ? selectRoot : undefined}
            chordLabel={centerChord}
            scaleName={projection.engine.scaleName}
            scalePitchClasses={HARMONY_SCALE_INTERVALS[projection.activeFrame.scaleId]?.map(interval=>((projection.activeFrame.rootMidi+interval)%12+12)%12)}
            effectiveRoot={projection.engine.effectiveRootNote}
            driftRange={state.cofDriftRange}
            driftDirection={state.cofDriftDirection}
            enabled={state.cofDriftEnabled}
            size={216}
            isMorphing={Boolean(morphCoFViz)}
            morphStartRoot={morphCoFViz?.startRoot}
            morphTargetRoot={morphCoFViz?.targetRoot}
            morphProgress={morphPosition}
          />}
          keyMotion={<div className="harmony-key-motion">
            <div className="harmony-key-toggle" role="group" aria-label="Key motion">
              {(['Held', 'Drift'] as const).map((label, index) => (
                <button type="button" key={label} aria-pressed={state.cofDriftEnabled === Boolean(index)}
                  disabled={!editableStateChange}
                  onClick={() => editableStateChange?.(previous => ({ ...previous, cofDriftEnabled: index === 1 }))}>{label}</button>
              ))}
            </div>
            <details>
              <summary aria-label="Drift settings" title="Drift settings">Settings</summary>
              {projection.owner === 'journey' && state.cofDriftEnabled && <small>Key drift paused</small>}
              <fieldset disabled={!editableStateChange}>
                {renderSlider('cofDriftRate', 'Every (phrases)')}
                {renderSlider('cofDriftRange', 'Range (fifths)')}
                <label>Direction <select value={state.cofDriftDirection} onChange={event => {
                  const direction = event.target.value as SliderState['cofDriftDirection'];
                  editableStateChange?.(previous => ({ ...previous, cofDriftDirection: direction }));
                }}><option value="cw">Clockwise</option><option value="ccw">Counterclockwise</option><option value="random">Random</option></select></label>
              </fieldset>
            </details>
          </div>}
        />
      </div>
    </section>
  );
}

export default HarmonyWorkspace;
