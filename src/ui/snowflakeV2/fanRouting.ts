import {
  canEnableFxRoute,
  type FxRoutingNodeId,
  type FxRoutingGraphState,
  applyFxTerminalBusMirrors,
  delayCrossGraphEdited,
  effectiveFxTerminalBuses,
} from '../../audio/fxRoutingGraph';
import type { SliderMode, SliderState } from '../state';
import { ENGINE_GROUPS } from './engineGroups';
import { destinations } from './fan';

const returns = new Map<keyof SliderState, [FxRoutingNodeId, FxRoutingNodeId]>();
for (const engine of ENGINE_GROUPS) {
  const from =
    engine.id === 'delayAOut'
      ? 'delayA'
      : engine.id === 'delayBOut'
        ? 'delayB'
        : engine.id === 'granular'
          ? 'granular'
          : null;
  if (!from) continue;
  for (const { key } of destinations) {
    const param = engine.sends[key];
    if (param) returns.set(param, [from, key]);
  }
}
export const isReturnSend = (key: keyof SliderState) => returns.has(key);
type Ranges = Partial<Record<keyof SliderState, { min: number; max: number }>>;

// Patch edits live on edges. Legacy knob values can be stale after a graph edit.
export function projectFan(state: SliderState, modes?: Record<string, SliderMode>, ranges?: Ranges) {
  const sliderModes = { ...modes },
    dualSliderRanges = { ...ranges },
    values = { ...state };
  const locked = new Map<keyof SliderState, string>();
  const edges = state.fxRoutingGraph.edges;
  for (const [key, [from, to]] of returns) {
    const edge = edges.find((e) => e.from === from && e.to === to);
    if (edge?.muted) locked.set(key, 'Muted in Patch');
    else if (!edge && !canEnableFxRoute(edges, from, to)) locked.set(key, 'Feedback loop');
    const amount = edge?.muted ? 0 : (edge?.amount ?? 0);
    Object.assign(values, { [key]: amount });
    sliderModes[key] = edge?.mode === 'range' ? 'shape' : (edge?.mode ?? 'single');
    dualSliderRanges[key] =
      edge && !edge.muted && sliderModes[key] !== 'single'
        ? { min: edge.min ?? amount, max: edge.max ?? amount }
        : undefined;
  }
  return { values, sliderModes, dualSliderRanges, locked };
}

export function editReturn(
  graph: FxRoutingGraphState,
  key: keyof SliderState,
  amount: number,
  range?: { min: number; max: number },
): FxRoutingGraphState {
  const route = returns.get(key);
  if (!route || !Number.isFinite(amount) || (range && (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.min > range.max))) return graph;
  amount = Math.max(0, Math.min(1, amount));
  if (range) range = { min: Math.max(0, Math.min(1, range.min)), max: Math.max(0, Math.min(1, range.max)) };
  const [from, to] = route;
  const edge = graph.edges.find((e) => e.from === from && e.to === to);
  if (edge?.muted || (!edge && (amount <= 0 || !canEnableFxRoute(graph.edges, from, to)))) return graph;
  const next = { ...edge, from, to, amount, ...range };
  return { ...graph, edges: edge ? graph.edges.map((e) => (e === edge ? next : e)) : [...graph.edges, next] };
}

// Both Patch and the snowflake must retire the old bilateral delay mirror together.
export function applyPatchGraph(prev: SliderState, fxRoutingGraph: FxRoutingGraphState): SliderState {
  if (prev.fxRoutingGraph === fxRoutingGraph) return prev;
  if (fxRoutingGraph.dynamicsBuses)
    fxRoutingGraph = { ...fxRoutingGraph, dynamicsBuses: effectiveFxTerminalBuses(fxRoutingGraph) };
  const next = { ...prev, fxRoutingGraph };
  applyFxTerminalBusMirrors(next as unknown as Record<string, unknown>, fxRoutingGraph);
  if (!delayCrossGraphEdited(prev.fxRoutingGraph, fxRoutingGraph)) return next;
  const { legacyDelayBilateral: _oldPair, ...canonicalGraph } = fxRoutingGraph;
  return { ...next, fxRoutingGraph: canonicalGraph, delayAToBSend: 0, delayBToASend: 0 };
}
