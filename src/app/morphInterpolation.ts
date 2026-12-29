import { delayStudioActivation, morphDelay } from '../audio/delayStudio.js';
import { authoredCreativeRangeValue,creativeRangeSpec } from '../audio/creativeFxRangeTargets';
import { creativeFlags, creativeFxFromSliderState, morphCharacter, morphForm } from '../audio/coreProductCreativeFx';
import { canEnableFxRoute, applyFxTerminalBusMirrors, FX_ROUTING_NODE_IDS, isFxRoutingNodeActive, type FxRoutingNodeId, type FxRoutingConnection, type FxRoutingGraphState } from '../audio/fxRoutingGraph';
import { calculateDriftedRoot } from '../audio/harmony';
import { getEffectiveSequencerBpm } from '../audio/transport';
import { clampMorphPosition, isAtEndpoint0, isAtEndpoint1, selectDiscreteMorphEndpoint } from '../audio/morphUtils';
import { getMorphedRootNote } from '../ui/CircleOfFifths';
import {
  DEFAULT_STATE,
  getParamInfo,
  getSliderNumericValue,
  type SliderMode,
  type SliderState,
} from '../ui/state';
import { normalizeDegradeReverbCrossfeed, normalizeDegradeReverbCrossfeedRanges } from '../ui/routing';
import { alignSynthParts } from '../ui/sequencer/synthPartOrder';
import { normalizePresetForWeb } from '../presets/statePresetRuntime';
import { normalizeDualSliderConfig, type DualSliderConfig } from '../ui/sliderSystem/dualConfigReducer';
import { normalizeSliderMode } from '../ui/sliderSystem/sliderCapabilities';
import type { DualSliderState } from './nativeDualRanges';
import {
  BOOLEAN_MORPH_KEYS,
  DISCRETE_MORPH_KEYS,
  DYNAMICS_FADE_BY_MODULE,
  DYNAMICS_TOGGLE_KEYS,
  ENGINE_TOGGLE_KEYS,
  NUMERIC_MORPH_KEYS,
  PARENT_CHILD_MAP,
  ROUTER_MATRIX_BY_ENGINE,
} from './morphRoutingTables';

export type MorphInterpolationPreset = {
  state: SliderState;
  dualRanges?: Record<string, { min: number; max: number }>;
  sliderModes?: Record<string, SliderMode>;
  dualSliderConfigs?: Partial<Record<string, DualSliderConfig>>;
};

export type MorphInterpolationResult = {
  state: SliderState;
  endpointStateA: SliderState;
  endpointStateB: SliderState;
  dualRanges: DualSliderState;
  dualModes: Record<string, SliderMode>;
  dualConfigs: Record<string, DualSliderConfig>;
  morphCoFInfo?: {
    isMorphing: boolean;
    startRoot: number;
    effectiveRoot: number;
    targetRoot: number;
    cofStep: number;
    totalSteps: number;
  };
};

type PreparedDualMorphMetadata = {
  rangeA?: { min: number; max: number };
  rangeB?: { min: number; max: number };
  valueA: number;
  valueB: number;
  modeA?: SliderMode;
  modeB?: SliderMode;
  configA?: DualSliderConfig;
  configB?: DualSliderConfig;
};

type RouterOffSide = 'A' | 'B' | 'both';
type FxEndpointPower = Record<FxRoutingNodeId, { input: number; output: number }>;

export type PreparedMorphPair = {
  stateA: SliderState;
  stateB: SliderState;
  routerZeroSide: Map<keyof SliderState, RouterOffSide>;
  dynamicsZeroSide: Map<keyof SliderState, 'A' | 'B'>;
  allDualKeys: Set<string>;
  dualMetadata: Map<string, PreparedDualMorphMetadata>;
  keysToSnap: Set<keyof SliderState>;
  fxEdges: Array<{ a?: FxRoutingConnection; b?: FxRoutingConnection }>;
  fxUnionCompatible: boolean;
  fxPowerA: FxEndpointPower;
  fxPowerB: FxEndpointPower;
};

export function prepareMorphPair(
  presetA: MorphInterpolationPreset,
  presetB: MorphInterpolationPreset,
): PreparedMorphPair {
  const stateA = {
    ...DEFAULT_STATE,
    ...normalizePresetForWeb(presetA.state),
  };
  const alignedB = alignSynthParts(stateA, {
    ...presetB,
    state: { ...DEFAULT_STATE, ...normalizePresetForWeb(presetB.state) },
  });
  const stateB = alignedB.state;
  const creativeA=creativeFxFromSliderState(stateA as unknown as Record<string,unknown>);
  const creativeB=creativeFxFromSliderState(stateB as unknown as Record<string,unknown>);
  if (creativeFlags(creativeA)!==creativeFlags(creativeB)) {
    throw new Error('Legacy and creative FX renderer changes require a stopped handoff, not a Journey midpoint switch');
  }
  if(creativeA.reverb?.freeze!==creativeB.reverb?.freeze)throw new Error('Release Freeze before Journey between unlike Freeze states');

  const textureA = (stateA as unknown as Record<string, unknown>).textureModel ?? 'legacy';
  const textureB = (stateB as unknown as Record<string, unknown>).textureModel ?? 'legacy';
  if ((textureA === 'legacy') !== (textureB === 'legacy')) {
    throw new Error('Legacy and V2 Texture renderer changes require a stopped handoff, not a Journey midpoint switch');
  }
  if (legacyDelayBilateral(stateA.fxRoutingGraph) !== legacyDelayBilateral(stateB.fxRoutingGraph)) {
    throw new Error('Legacy bilateral delay feedback and canonical FX routing require a stopped handoff');
  }

  const routerZeroSide = new Map<keyof SliderState, RouterOffSide>();
  for (const entry of ROUTER_MATRIX_BY_ENGINE) {
    const onA = entry.isOn(stateA);
    const onB = entry.isOn(stateB);
    if (onA === onB) continue;
    const offSide: 'A' | 'B' = onA ? 'B' : 'A';
    for (const childKey of entry.keys) {
      const previous = routerZeroSide.get(childKey);
      if (previous == null) routerZeroSide.set(childKey, offSide);
      else if (previous !== offSide) routerZeroSide.set(childKey, 'both');
    }
  }

  const dynamicsZeroSide = new Map<keyof SliderState, 'A' | 'B'>();
  for (const entry of DYNAMICS_FADE_BY_MODULE) {
    const onA = entry.isOn(stateA);
    const onB = entry.isOn(stateB);
    if (onA === onB) continue;
    dynamicsZeroSide.set(entry.fadeKey, onA ? 'B' : 'A');
  }

  const dualRangesA = presetA.dualRanges || {};
  const dualRangesB = alignedB.dualRanges || {};
  const rawModesA = presetA.sliderModes || {};
  const rawModesB = alignedB.sliderModes || {};
  const rawConfigsA = presetA.dualSliderConfigs || {};
  const rawConfigsB = alignedB.dualSliderConfigs || {};
  const allDualKeys = new Set([
    ...Object.keys(dualRangesA),
    ...Object.keys(dualRangesB),
    ...Object.keys(rawConfigsA),
    ...Object.keys(rawConfigsB),
  ]);

  const dualMetadata = new Map<string, PreparedDualMorphMetadata>();
  for (const keyStr of allDualKeys) {
    const key = keyStr as keyof SliderState;
    if(creativeRangeSpec(keyStr)&&authoredCreativeRangeValue(stateA as unknown as Record<string,unknown>,keyStr)===undefined)continue;
    const configA = rawConfigsA[keyStr];
    const configB = rawConfigsB[keyStr];
    let rangeA = configA ? { min: configA.range[0], max: configA.range[1] } : dualRangesA[keyStr];
    let rangeB = configB ? { min: configB.range[0], max: configB.range[1] } : dualRangesB[keyStr];
    const info = getParamInfo(key);
    const fallbackValue = info ? (info.min + info.max) * 0.5 : 0;
    let valueA = authoredCreativeRangeValue(stateA as unknown as Record<string,unknown>,keyStr) ?? getSliderNumericValue(key, stateA[key]) ?? fallbackValue;
    let valueB = authoredCreativeRangeValue(stateB as unknown as Record<string,unknown>,keyStr) ?? getSliderNumericValue(key, stateB[key]) ?? fallbackValue;

    const offSide = routerZeroSide.get(key) ?? dynamicsZeroSide.get(key);
    if (offSide === 'A' || offSide === 'both') {
      valueA = 0;
      rangeA = undefined;
    }
    if (offSide === 'B' || offSide === 'both') {
      valueB = 0;
      rangeB = undefined;
    }

    const configModeA = configA
      ? (configA.source === 'a' ? stateA.modulationSourceA : stateA.modulationSourceB).type
      : undefined;
    const configModeB = configB
      ? (configB.source === 'a' ? stateB.modulationSourceA : stateB.modulationSourceB).type
      : undefined;
    const modeA = normalizeSliderMode(keyStr, configModeA || rawModesA[keyStr] || (rangeA ? 'walk' : undefined));
    const modeB = normalizeSliderMode(keyStr, configModeB || rawModesB[keyStr] || (rangeB ? 'sampleHold' : undefined));
    dualMetadata.set(keyStr, { rangeA, rangeB, valueA, valueB, modeA, modeB, configA, configB });
  }

  const keysToSnap = new Set<keyof SliderState>();
  for (const [parentKey, childKeys] of Object.entries(PARENT_CHILD_MAP)) {
    const parentA = stateA[parentKey as keyof SliderState];
    const parentB = stateB[parentKey as keyof SliderState];
    if (parentA && parentB) continue;
    for (const childKey of childKeys) {
      if (!routerZeroSide.has(childKey)) keysToSnap.add(childKey);
    }
  }

  const fxEdges = new Map<string, { a?: FxRoutingConnection; b?: FxRoutingConnection }>();
  for (const edge of stateA.fxRoutingGraph.edges) fxEdges.set(`${edge.from}>${edge.to}`, { a: edge });
  for (const edge of stateB.fxRoutingGraph.edges) {
    const key = `${edge.from}>${edge.to}`;
    fxEdges.set(key, { ...fxEdges.get(key), b: edge });
  }
  const union: FxRoutingConnection[] = [];
  let fxUnionCompatible = true;
  for (const { a, b } of fxEdges.values()) {
    const edge = (a ?? b)!;
    if (!canEnableFxRoute(union, edge.from, edge.to)) {
      fxUnionCompatible = false;
      break;
    }
    union.push(edge);
  }
  return {
    fxEdges: [...fxEdges.values()],
    fxUnionCompatible,
    fxPowerA: endpointFxPower(stateA),
    fxPowerB: endpointFxPower(stateB),
    stateA,
    stateB,
    routerZeroSide,
    dynamicsZeroSide,
    allDualKeys,
    dualMetadata,
    keysToSnap,
  };
}

type MorphEndpointContentRefs = Pick<MorphInterpolationPreset, 'state' | 'dualRanges' | 'sliderModes' | 'dualSliderConfigs'>;

function endpointContentRefs(preset: MorphInterpolationPreset): MorphEndpointContentRefs {
  return {
    state: preset.state,
    dualRanges: preset.dualRanges,
    sliderModes: preset.sliderModes,
    dualSliderConfigs: preset.dualSliderConfigs,
  };
}

function sameEndpointContentRefs(left: MorphEndpointContentRefs, right: MorphEndpointContentRefs): boolean {
  return left.state === right.state
    && left.dualRanges === right.dualRanges
    && left.sliderModes === right.sliderModes
    && left.dualSliderConfigs === right.dualSliderConfigs;
}

export type MorphPairPreparer = {
  get: (
    presetA: MorphInterpolationPreset,
    presetB: MorphInterpolationPreset,
  ) => PreparedMorphPair;
};

export function createMorphPairPreparer(
  prepare: (
    presetA: MorphInterpolationPreset,
    presetB: MorphInterpolationPreset,
  ) => PreparedMorphPair = prepareMorphPair,
): MorphPairPreparer {
  let current: {
    contentA: MorphEndpointContentRefs;
    contentB: MorphEndpointContentRefs;
    prepared: PreparedMorphPair;
  } | null = null;

  return {
    get: (presetA, presetB) => {
      const contentA = endpointContentRefs(presetA);
      const contentB = endpointContentRefs(presetB);
      if (current && sameEndpointContentRefs(current.contentA, contentA) && sameEndpointContentRefs(current.contentB, contentB)) {
        return current.prepared;
      }
      const prepared = prepare(presetA, presetB);
      current = { contentA, contentB, prepared };
      return prepared;
    },
  };
}

function legacyDelayBilateral(graph: FxRoutingGraphState): boolean {
  return graph.legacyDelayBilateral === true;
}

// Resolve once per prepared pair. Delay Studio can author a fractional
// activation from an on/off pair independently of its direct Return level.
// A prior global morph's tagged graph has already baked in that fraction.
function endpointFxPower(state: SliderState): FxEndpointPower {
  const delay = delayStudioActivation(state as unknown as Record<string, unknown>);
  const result = {} as FxEndpointPower;
  for (const node of FX_ROUTING_NODE_IDS) {
    let power = isFxRoutingNodeActive(state, node) ? 1 : 0;
    if (power && delay && !delay.graphPowerInGraph) {
      if (node === 'delayA') power = delay.a;
      if (node === 'delayB') power = delay.b;
    }
    result[node] = {
      input: power,
      // Freeze capture activity affects the held output, not its armed feed.
      output: node === 'freeze' && !state.spectralFreezeActive ? 0 : power,
    };
  }
  return result;
}

// Power and direct Return are intentionally independent. A retained authored
// edge can have an inaudible endpoint (one of its nodes is off); interpolate
// from that endpoint's *effective* route gain, not the dormant stored gain.
// If the same node is off throughout, keep its dormant authored information:
// the native snapshot filters the edge in every state and no path can sound.
function routePowerScale(
  edge: FxRoutingConnection,
  state: FxEndpointPower,
  other: FxEndpointPower,
): number {
  const from = state[edge.from].output;
  const to = state[edge.to].input;
  if (from > 0 && to > 0) return from * to;
  if ((from === 0 && other[edge.from].output === 0) ||
      (to === 0 && other[edge.to].input === 0)) return 1;
  return 0;
}

function interpolateFxGraph(prepared: PreparedMorphPair, t: number): FxRoutingGraphState {
  const { stateA, stateB, fxPowerA, fxPowerB } = prepared;
  const graphA = stateA.fxRoutingGraph;
  const graphB = stateB.fxRoutingGraph;
  if (!prepared.fxUnionCompatible) {
    // Opposing routes cannot coexist: fade the old graph out before bringing the new one in.
    const fromA = t < 0.5;
    const graph = fromA ? graphA : graphB;
    const state = fromA ? fxPowerA : fxPowerB;
    const other = fromA ? fxPowerB : fxPowerA;
    const fade = Math.abs(2 * t - 1);
    return { ...graph, edges: graph.edges.map((edge) => {
      const gain = routePowerScale(edge, state, other) * fade;
      return {
        ...edge, amount: edge.amount * gain,
        ...(edge.min != null ? { min: edge.min * gain } : {}),
        ...(edge.max != null ? { max: edge.max * gain } : {}),
      };
    }) };
  }
  const amount = (edge: FxRoutingConnection | undefined, state: FxEndpointPower, other: FxEndpointPower) =>
    edge && !edge.muted ? edge.amount * routePowerScale(edge, state, other) : 0;
  const bound = (edge: FxRoutingConnection | undefined, key: 'min' | 'max', state: FxEndpointPower, other: FxEndpointPower) =>
    edge && !edge.muted ? (edge[key] ?? edge.amount) * routePowerScale(edge, state, other) : 0;
  return {
    version: 1,
    ...(legacyDelayBilateral(graphA) && legacyDelayBilateral(graphB) ? { legacyDelayBilateral: true as const } : {}),
    dynamicsBuses: (t < 0.5 ? graphA : graphB).dynamicsBuses,
    edges: prepared.fxEdges.map(({ a, b }) => {
      const selected = (t < 0.5 ? a ?? b : b ?? a)!;
      const amountA = amount(a, fxPowerA, fxPowerB);
      const amountB = amount(b, fxPowerB, fxPowerA);
      const minA = bound(a, 'min', fxPowerA, fxPowerB);
      const minB = bound(b, 'min', fxPowerB, fxPowerA);
      const maxA = bound(a, 'max', fxPowerA, fxPowerB);
      const maxB = bound(b, 'max', fxPowerB, fxPowerA);
      return {
        ...selected, muted: false, amount: amountA + (amountB - amountA) * t,
        ...((selected.mode ?? 'single') !== 'single' ? {
          min: minA + (minB - minA) * t,
          max: maxA + (maxB - maxA) * t,
        } : {}),
      };
    }),
  };
}

// Ease only the outer four percent of the audible blend. The center stays
// linear, and zero/one still adopt the complete authored endpoint.
function easeMorphEdgeMix(position: number): number {
  const edge = 0.04;
  const easedEnd = (distance: number) => {
    const x = distance / edge;
    return edge * x * x * (2 - x);
  };
  if (position < edge) return easedEnd(position);
  if (position > 1 - edge) return 1 - easedEnd(1 - position);
  return position;
}

export function evaluatePreparedMorphPair(
  prepared: PreparedMorphPair,
  t: number,
  currentCofStep = 0,
  capturedStartRoot?: number,
  direction: 'toA' | 'toB' = 'toB',
): MorphInterpolationResult {
  const {
    stateA,
    stateB,
    routerZeroSide,
    dynamicsZeroSide,
    allDualKeys,
    dualMetadata,
    keysToSnap,
  } = prepared;
  const result = { ...stateA };
  const morphPosition = clampMorphPosition(t, true);
  const tNorm = morphPosition / 100;
  const mix = easeMorphEdgeMix(tNorm);
  if (stateA.granularFormV1 && stateB.granularFormV1) result.granularFormV1=morphForm(stateA.granularFormV1,stateB.granularFormV1,mix);
  if (stateA.reverbCharacterV1 && stateB.reverbCharacterV1) result.reverbCharacterV1=morphCharacter(stateA.reverbCharacterV1,stateB.reverbCharacterV1,mix,getEffectiveSequencerBpm(stateA),getEffectiveSequencerBpm(stateB));

  let fromRoot: number;
  let toRoot: number;
  let cofMorphT: number;
  if (direction === 'toB') {
    fromRoot = capturedStartRoot !== undefined
      ? capturedStartRoot
      : stateA.cofDriftEnabled ? calculateDriftedRoot(stateA.rootNote, currentCofStep) : stateA.rootNote;
    toRoot = stateB.rootNote;
    cofMorphT = morphPosition;
  } else {
    fromRoot = capturedStartRoot !== undefined
      ? capturedStartRoot
      : stateB.cofDriftEnabled ? calculateDriftedRoot(stateB.rootNote, currentCofStep) : stateB.rootNote;
    toRoot = stateA.rootNote;
    cofMorphT = 100 - morphPosition;
  }

  const { currentRoot, cofStep, totalSteps } = getMorphedRootNote(fromRoot, toRoot, cofMorphT);
  result.rootNote = currentRoot;
  result.scaleMode = tNorm < 0.5 ? stateA.scaleMode : stateB.scaleMode;
  result.manualScale = tNorm < 0.5 ? stateA.manualScale : stateB.manualScale;
  result.modulationSourceA = selectDiscreteMorphEndpoint(stateA.modulationSourceA, stateB.modulationSourceA, tNorm);
  result.modulationSourceB = selectDiscreteMorphEndpoint(stateA.modulationSourceB, stateB.modulationSourceB, tNorm);

  const morphCoFInfo = fromRoot !== toRoot
    ? {
        isMorphing: true,
        startRoot: fromRoot,
        effectiveRoot: currentRoot,
        targetRoot: toRoot,
        cofStep,
        totalSteps,
      }
    : undefined;

  const resultDualRanges: DualSliderState = {};
  const resultDualModes: Record<string, SliderMode> = {};
  const resultDualConfigs: Record<string, DualSliderConfig> = {};
  for (const keyStr of allDualKeys) {
    const key = keyStr as keyof SliderState;
    const metadata = dualMetadata.get(keyStr);
    if (!metadata) continue;
    const {
      rangeA,
      rangeB,
      valueA: valA,
      valueB: valB,
      modeA,
      modeB,
      configA,
      configB,
    } = metadata;

    let morphedMin: number;
    let morphedMax: number;
    if (rangeA && rangeB) {
      morphedMin = rangeA.min + (rangeB.min - rangeA.min) * mix;
      morphedMax = rangeA.max + (rangeB.max - rangeA.max) * mix;
    } else if (rangeA && !rangeB) {
      morphedMin = rangeA.min + (valB - rangeA.min) * mix;
      morphedMax = rangeA.max + (valB - rangeA.max) * mix;
    } else if (!rangeA && rangeB) {
      morphedMin = valA + (rangeB.min - valA) * mix;
      morphedMax = valA + (rangeB.max - valA) * mix;
    } else {
      continue;
    }

    const isEffectivelyDual = Math.abs(morphedMax - morphedMin) > 0.001;
    if (isEffectivelyDual) {
      const selectedMode = tNorm < 0.5
        ? modeA || modeB || 'walk'
        : modeB || modeA || 'sampleHold';
      if (selectedMode === 'single') {
        resultDualModes[keyStr] = 'single';
        continue;
      }
      const selectedConfig = creativeRangeSpec(keyStr)?(tNorm < 0.5 ? configA??configB : configB??configA):(tNorm < 0.5 ? configA : configB);
      resultDualModes[key as string] = selectedMode;
      resultDualRanges[key] = { min: morphedMin, max: morphedMax };
      resultDualConfigs[keyStr] = normalizeDualSliderConfig({
        source: selectedConfig?.source ?? (selectedMode === 'sampleHold' ? 'b' : 'a'),
        range: [morphedMin, morphedMax],
      });
    } else {
      resultDualModes[key as string] = 'single';
    }
  }

  for (const key of NUMERIC_MORPH_KEYS) {
    const valA = stateA[key];
    const valB = stateB[key];
    if (typeof valA !== 'number' || typeof valB !== 'number') continue;
    const offSide = routerZeroSide.get(key) ?? dynamicsZeroSide.get(key);
    if (offSide === 'both') {
      (result as Record<string, unknown>)[key] = 0;
    } else if (offSide === 'A') {
      (result as Record<string, unknown>)[key] = valB * mix;
    } else if (offSide === 'B') {
      (result as Record<string, unknown>)[key] = valA * (1 - mix);
    } else if (keysToSnap.has(key)) {
      (result as Record<string, unknown>)[key] = tNorm < 0.5 ? valA : valB;
    } else {
      (result as Record<string, unknown>)[key] = valA + (valB - valA) * mix;
    }
  }

  // V2 texture model identity is discrete; the renderer class is preflight
  // checked in prepareMorphPair, so this never changes legacy/V2 mid-Journey.
  if ('textureModel' in stateA || 'textureModel' in stateB) {
    (result as unknown as Record<string, unknown>).textureModel =
      ((tNorm < 0.5 ? stateA : stateB) as unknown as Record<string, unknown>).textureModel;
  }
  for (const key of DISCRETE_MORPH_KEYS) {
    (result as Record<string, unknown>)[key] = tNorm < 0.5 ? stateA[key] : stateB[key];
  }
  for (const key of BOOLEAN_MORPH_KEYS) {
    (result as Record<string, unknown>)[key] = tNorm < 0.5 ? stateA[key] : stateB[key];
  }

  const atEndpointA = isAtEndpoint0(morphPosition, true);
  const atEndpointB = isAtEndpoint1(morphPosition, true);
  for (const key of ENGINE_TOGGLE_KEYS) {
    const onA = stateA[key] as boolean;
    const onB = stateB[key] as boolean;
    if (onA && onB) {
      (result as Record<string, unknown>)[key] = true;
    } else if (!onA && !onB) {
      (result as Record<string, unknown>)[key] = false;
    } else if (!onA && onB) {
      (result as Record<string, unknown>)[key] = !atEndpointA;
    } else {
      (result as Record<string, unknown>)[key] = !atEndpointB;
    }
  }

  for (const entry of DYNAMICS_TOGGLE_KEYS) {
    const onA = entry.isOn(stateA);
    const onB = entry.isOn(stateB);
    const rawA = Boolean(stateA[entry.key]);
    const rawB = Boolean(stateB[entry.key]);
    if (onA && onB) {
      (result as Record<string, unknown>)[entry.key] = true;
    } else if (!onA && !onB) {
      (result as Record<string, unknown>)[entry.key] = tNorm < 0.5 ? rawA : rawB;
    } else if (!onA && onB) {
      (result as Record<string, unknown>)[entry.key] = atEndpointA ? rawA : true;
    } else {
      (result as Record<string, unknown>)[entry.key] = atEndpointB ? rawB : true;
    }
  }

  result.spectralFreezeActive = Boolean(
    (stateA.spectralFreezeEnabled && stateA.spectralFreezeActive) ||
    (stateB.spectralFreezeEnabled && stateB.spectralFreezeActive)
  );
  result.fxRoutingGraph = interpolateFxGraph(prepared, mix);
  if (atEndpointA) Object.assign(result, stateA);
  else if (atEndpointB) Object.assign(result, stateB);

  const withDelay = atEndpointA || atEndpointB ? result : morphDelay(result, stateA, stateB, mix);
  const normalizedResult = normalizeDegradeReverbCrossfeed(withDelay);
  applyFxTerminalBusMirrors(normalizedResult as unknown as Record<string,unknown>,normalizedResult.fxRoutingGraph);
  normalizeDegradeReverbCrossfeedRanges(normalizedResult, resultDualRanges, resultDualModes);
  for (const key of Object.keys(resultDualConfigs)) {
    const range = resultDualRanges[key as keyof SliderState];
    const mode = resultDualModes[key];
    if (!range || !mode || mode === 'single') {
      delete resultDualConfigs[key];
      continue;
    }
    resultDualConfigs[key] = normalizeDualSliderConfig({
      ...resultDualConfigs[key],
      range: [range.min, range.max],
    });
  }

  return {
    state: normalizedResult,
    endpointStateA: stateA,
    endpointStateB: stateB,
    dualRanges: resultDualRanges,
    dualModes: resultDualModes,
    dualConfigs: resultDualConfigs,
    morphCoFInfo,
  };
}
