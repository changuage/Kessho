import assert from 'node:assert/strict';
import test from 'node:test';
import { projectFxTerminalView, terminalDestinationOptions, viewConnectionId } from './fxTerminalView';
import { updateFxRoutingGraphFromLegacyParam, type FxRoutingGraphState, type FxRoutingNodeId } from './fxRoutingGraph';
const nodes: FxRoutingNodeId[] = ['delayA','reverb','eq1','eq2','sidechain'];
const graph: FxRoutingGraphState = { version: 1, edges: [{from:'reverb',to:'eq1',amount:.3}], dynamicsBuses:{ reverb:1 } };
test('an active terminal insert replaces Master, never the independent send or its amount',()=>{
  const result=projectFxTerminalView(graph,nodes);
  assert.deepEqual(result.masterNodes,['delayA','eq1','eq2','sidechain']);
  assert.deepEqual(result.connections.map(viewConnectionId),['edge:reverb>eq1','insert:reverb>eq1']);
  assert.equal(result.connections[0],graph.edges[0]);
  assert.equal(result.connections[0]!.amount,.3);
  assert.equal(result.layoutEdges.length,1);
});
test('inactive destination or origin does not depict a nonexistent insert',()=>{
  assert.deepEqual(projectFxTerminalView(graph,['reverb','eq2']).masterNodes,['reverb','eq2']);
  assert.equal(projectFxTerminalView(graph,['eq1']).inserts.length,0);
});
test('cycles bypass without erasing ordinary graph sends or inventing a master cutoff',()=>{
  const cyclic: FxRoutingGraphState={version:1,edges:[{from:'eq1',to:'reverb',amount:.4}],dynamicsBuses:{reverb:1}};
  const view=projectFxTerminalView(cyclic,nodes);
  assert.equal(view.inserts.length,0);
  assert.ok(view.masterNodes.includes('reverb'));
  const opt=terminalDestinationOptions(cyclic,'reverb')!;
  assert.equal(opt.selected,0);
  assert.equal(opt.options[1]!.allowed,false);
  assert.equal(opt.options[2]!.allowed,true);
});
test('inspector options use canonical commit authority and only existing slider keys',()=>{
  const opt=terminalDestinationOptions(graph,'reverb')!;
  assert.equal(opt.key,'dynamicsReverbBus');
  assert.equal(opt.selected,1);
  assert.equal(terminalDestinationOptions(graph,'eq1'),null);
  for(const bus of [0,2,3]){
    const next=updateFxRoutingGraphFromLegacyParam(graph,opt.key,bus);
    assert.equal(terminalDestinationOptions(next,'reverb')!.selected,bus);
    assert.deepEqual(next.edges,graph.edges);
  }
  assert.equal(terminalDestinationOptions(graph,'delayA')!.key,'dynamicsDelayABus');
});
test('another previously committed insert remains authoritative; disabling an insert keeps send',()=>{
  const g: FxRoutingGraphState={version:1,edges:[{from:'eq2',to:'reverb',amount:.2},{from:'eq1',to:'delayA',amount:.4}],dynamicsBuses:{delayA:2}};
  assert.equal(terminalDestinationOptions(g,'reverb')!.options[1]!.allowed,false);
  const old=projectFxTerminalView(g,nodes);
  assert.deepEqual(old.inserts.map(viewConnectionId),['insert:delayA>eq2']);
  const next=projectFxTerminalView(updateFxRoutingGraphFromLegacyParam(g,'dynamicsDelayABus',0),nodes);
  assert.equal(next.inserts.length,0);
  assert.equal(next.connections.length,2);
});
