import {
  effectiveFxTerminalBuses,
  fxTerminalBusSliderKey,
  updateFxRoutingGraphFromLegacyParam,
  type FxRoutingConnection,
  type FxRoutingGraphState,
  type FxRoutingNodeId,
} from './fxRoutingGraph';

const DESTINATIONS = [null, 'eq1', 'eq2', 'sidechain'] as const;
type Bus = 0 | 1 | 2 | 3;
export type ViewConnection = FxRoutingConnection & { terminal?: true };
export const viewConnectionId = (edge: ViewConnection) =>
  `${edge.terminal ? 'insert' : 'edge'}:${edge.from}>${edge.to}`;

/** Render terminal returns separately from independent additive graph sends.
 * An inactive processor bypasses the insert, so its original Master wire remains. */
export function projectFxTerminalView(graph: FxRoutingGraphState, activeNodes: readonly FxRoutingNodeId[]) {
  const active = new Set(activeNodes);
  const buses = effectiveFxTerminalBuses(graph);
  const inserts: ViewConnection[] = [];
  for (const from of activeNodes) {
    const to = DESTINATIONS[buses[from] ?? 0];
    if (to && active.has(to)) inserts.push({ from, to, amount: 1, terminal: true });
  }
  const masterNodes = activeNodes.filter(node => !inserts.some(insert => insert.from === node));
  const connections: ViewConnection[] = [...graph.edges, ...inserts];
  // Parallel send/return wires have different ports, but should not double-weight node ranks.
  const layoutEdges = [...graph.edges, ...inserts.filter(insert => !graph.edges.some(edge =>
    edge.from === insert.from && edge.to === insert.to))];
  return { inserts, masterNodes, connections, layoutEdges };
}

export function terminalDestinationOptions(graph: FxRoutingGraphState, node: FxRoutingNodeId) {
  const key = fxTerminalBusSliderKey(node);
  if (!key) return null;
  const selected = effectiveFxTerminalBuses(graph)[node] ?? 0;
  const options = DESTINATIONS.map((destination, index) => {
    const bus = index as Bus;
    const updated = updateFxRoutingGraphFromLegacyParam(graph, key, bus);
    return { bus, destination, allowed: (effectiveFxTerminalBuses(updated)[node] ?? 0) === bus };
  });
  return { key, selected, options };
}
