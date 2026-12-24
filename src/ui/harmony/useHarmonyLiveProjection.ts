import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProductEngineState } from '../../audio/product/ProductEngineTypes';
import { createCoreProductHarmonyLiveChordGestureEvents, createJourneyMovementEvent } from '../../audio/coreProductEvents';
import { productEngine } from '../../audio/product/ProductEngineProxy';
import {
  resolveHarmonyLiveLayerChange,
  resolveHarmonyProjection,
  type HarmonyLiveLayer,
  type HarmonyLiveLayerChangeHandler,
  type HarmonyProjection,
} from '../../audio/harmony/harmonyProjection';
import type { SliderState } from '../state';

export function useHarmonyLiveProjection(state: SliderState, engineState: ProductEngineState, journeyTransitioning: boolean, morphPercent?: number, scheduled = false): {
  harmonyProjection: HarmonyProjection;
  handleHarmonyLiveLayerChange: HarmonyLiveLayerChangeHandler;
} {
  const [harmonyLiveLayer, setHarmonyLiveLayer] = useState<HarmonyLiveLayer | null>(null);
  const harmonyLiveLayerRef = useRef<HarmonyLiveLayer | null>(null);
  const revision = useRef(0);
  const slots = state.synthSequencerFaces.slots;
  const previousSlots = useRef(slots);
  const foregroundMoving = journeyTransitioning && !scheduled;
  useEffect(() => {
    if (!foregroundMoving) return;
    productEngine.enqueueEvents([createJourneyMovementEvent('foreground', true)]);
    return () => { productEngine.enqueueEvents([createJourneyMovementEvent('foreground', false)]); };
  }, [foregroundMoving]);
  const publish = useCallback((next: HarmonyLiveLayer | null, immediate = false) => {
    const mask = slots.reduce((bits, slot, i) => slot.respondToBrain === false ? bits : bits | (1 << i), 0);
    revision.current = (revision.current + 1) >>> 0 || 1;
    productEngine.enqueueEvents(createCoreProductHarmonyLiveChordGestureEvents(next, revision.current, mask, immediate));
  }, [slots]);
  const handleHarmonyLiveLayerChange = useCallback<HarmonyLiveLayerChangeHandler>((layer, options) => {
    if (journeyTransitioning && layer) return;
    const next = resolveHarmonyLiveLayerChange(harmonyLiveLayerRef.current, layer, options);
    if (next === harmonyLiveLayerRef.current) return;
    harmonyLiveLayerRef.current = next;
    setHarmonyLiveLayer(next);
    publish(next, options?.immediate);
  }, [journeyTransitioning, publish]);
  useEffect(() => {
    if (journeyTransitioning) handleHarmonyLiveLayerChange(null, { explicitStop: true, immediate: true });
  }, [handleHarmonyLiveLayerChange, journeyTransitioning]);
  useEffect(() => {
    const previous = previousSlots.current;
    previousSlots.current = slots;
    const layer = harmonyLiveLayerRef.current;
    if (!layer || previous === slots) return;
    // A native part move already carries its own participation bit.
    if (slots.some(slot => {
      const prior = previous.find(candidate => candidate.partId === slot.partId);
      return !prior || (prior.respondToBrain === false) !== (slot.respondToBrain === false);
    })) publish(layer);
  }, [slots, publish]);
  // The host publishes a fresh position object on telemetry updates.
  // Resolve the score only when its musical position or inputs change.
  const barIndex = engineState.harmonyPosition?.absoluteBarIndex ?? undefined;
  const phraseIndex = engineState.harmonyPosition?.phraseIndex ?? undefined;
  const harmonyProjection = useMemo(() => resolveHarmonyProjection(state, {
    harmonyState: engineState.harmonyState,
    liveLayer: harmonyLiveLayer,
    journeyTransitioning, morphPercent,
    barIndex, phraseIndex,
  }), [barIndex, phraseIndex, engineState.harmonyState, harmonyLiveLayer, journeyTransitioning, morphPercent, state]);
  return { harmonyProjection, handleHarmonyLiveLayerChange };
}
