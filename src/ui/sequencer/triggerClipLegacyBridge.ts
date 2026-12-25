import type { SliderState } from '../state';
import type { StepOverrides } from './useEuclideanSequencer';
import { resolveDrumEuclidPatternParams } from '../../audio/drumSequencer';
import type { TriggerClip } from './triggerClip';
import {
  resolveTriggerClip,
  deserializeTriggerClip,
  serializeTriggerClip,
  setTriggerClipStep,
} from './triggerClip';
import { createEuclideanTriggerClip } from './euclideanTriggerGenerator';

function cloneToggleMap(map: Map<number, boolean> | undefined, steps: number): Map<number, boolean> {
  const next = new Map<number, boolean>();
  if (!map) return next;
  for (const [step, value] of map) {
    if (Number.isInteger(step) && step >= 0 && step < steps) {
      next.set(step, Boolean(value));
    }
  }
  return next;
}

export function triggerClipToLegacyEuclideanParams(clip: TriggerClip): {
  steps: number;
  hits: number;
  rotation: number;
  triggerToggles: Map<number, boolean>;
} {
  if (clip.generator?.kind === 'euclidean' && clip.origin === 'euclidean') {
    return {
      steps: clip.generator.steps,
      hits: clip.generator.hits,
      rotation: clip.generator.rotation,
      triggerToggles: cloneToggleMap(clip.edits, clip.steps),
    };
  }

  const pattern = resolveTriggerClip(clip);
  const triggerToggles = new Map<number, boolean>();
  pattern.forEach((enabled, step) => {
    triggerToggles.set(step, enabled);
  });

  return {
    steps: clip.steps,
    hits: 0,
    rotation: 0,
    triggerToggles,
  };
}

export function legacyEuclideanParamsToTriggerClip(args: {
  preset: string;
  steps: number;
  hits: number;
  rotation: number;
  triggerToggles?: Map<number, boolean>;
}): TriggerClip {
  let clip = createEuclideanTriggerClip({
    preset: args.preset,
    steps: args.steps,
    hits: args.hits,
    rotation: args.rotation,
  });
  for (const [step, value] of cloneToggleMap(args.triggerToggles, clip.steps)) {
    if ((clip.basePattern[step] ?? false) !== value) {
      clip = setTriggerClipStep(clip, step, value);
    }
  }
  return clip;
}

export function cloneTriggerClip(clip: TriggerClip | null | undefined): TriggerClip | null {
  return deserializeTriggerClip(serializeTriggerClip(clip ?? null));
}

function legacyTriggerClipForLane(
  sliderState: SliderState,
  prefix: string,
  laneIdx: number,
  toggleMap?: Map<number, boolean>,
): TriggerClip {
  const laneNum = laneIdx + 1;
  const preset = sliderState[`${prefix}Euclid${laneNum}Preset` as keyof SliderState] as string;
  const steps = sliderState[`${prefix}Euclid${laneNum}Steps` as keyof SliderState] as number;
  const hits = sliderState[`${prefix}Euclid${laneNum}Hits` as keyof SliderState] as number;
  const rotation = sliderState[`${prefix}Euclid${laneNum}Rotation` as keyof SliderState] as number;
  const resolved = resolveDrumEuclidPatternParams(preset, steps, hits, rotation);
  return legacyEuclideanParamsToTriggerClip({
    preset,
    steps: resolved.steps,
    hits: resolved.hits,
    rotation: resolved.rotation,
    triggerToggles: toggleMap,
  });
}

export function triggerClipForLane(
  sliderState: SliderState,
  prefix: string,
  laneIdx: number,
  overrides: StepOverrides,
): TriggerClip {
  return cloneTriggerClip(overrides.triggerClips?.[laneIdx])
    ?? legacyTriggerClipForLane(sliderState, prefix, laneIdx, overrides.triggerToggles?.[laneIdx]);
}

export function triggerPatternForLane(
  sliderState: SliderState,
  prefix: string,
  laneIdx: number,
  overrides: StepOverrides,
): boolean[] {
  return resolveTriggerClip(triggerClipForLane(sliderState, prefix, laneIdx, overrides));
}

