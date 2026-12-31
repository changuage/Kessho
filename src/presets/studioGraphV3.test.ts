import assert from 'node:assert/strict';
import test from 'node:test';
import { planStudioGraph,resolveStudioGraph,decodeStudioDefinition,type StudioGraphPlan } from './studioGraphV3';
import { encodeExactPresetJson,hashExactPresetJson } from './presetExactEncoding';
import { extractCascade,getVersionData } from './codec';
import { DEFAULT_STATE } from '../ui/state';
import { PARAM_REGISTRY } from './ParamRegistry';
import { createForm,calibratedCharacter } from '../audio/coreProductCreativeFx';
import { studioFormFactory,studioDelayFactory,studioReverbFactory } from './factoryPresets';
import { fromState } from '../audio/delayStudio.js';
import { extractPresetVersionMetadata } from './presetUtils';
import schema from './studioGraphSchemaV3.json';

const exact=(a:unknown,b:unknown)=>assert.equal(encodeExactPresetJson(a),encodeExactPresetJson(b));
const clean=(o:Record<string,unknown>)=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined));
const full=()=>clean(extractCascade(DEFAULT_STATE,4,'global'));
const root={level:4,scope:'global'} as const;
const byIdentity=async (g:StudioGraphPlan)=>new Map(await Promise.all(g.nodes.map(async n=>{const d=await decodeStudioDefinition(n);return [`${d.level}:${d.scope}`,n.hash] as const;})));
async function roundtrip(identity:Parameters<typeof planStudioGraph>[0]['identity'],data:Record<string,unknown>,metadata:Record<string,unknown>={}) {
  const graph=await planStudioGraph({identity,data,metadata});
  const read=await resolveStudioGraph(graph);
  exact(read.identity,identity); exact(read.data,data); exact(read.metadata,metadata);
  return graph;
}

test('all registry scopes represented; complete scene has single owner for every exact field',async()=>{
  const registered=new Set(Object.values(PARAM_REGISTRY).map(({level,scope})=>`${level}:${scope}`));
  for(const scope of registered) assert.ok(Object.prototype.hasOwnProperty.call(schema.nodes,scope),scope);
  const data={...full(),granularFormV1:createForm(),reverbCharacterV1:calibratedCharacter(4),delayStudioV1:fromState(DEFAULT_STATE),historicalAuthoredUnknown:{precision:.123456789012345,negativeZero:-0}};
  const metadata={dualRanges:{padOscAPitch:{min:.12345671,max:.12345672},masterVolume:{min:0,max:1}},sliderModes:{padOscAPitch:'walk'},dualSliderConfigs:{padOscAPitch:{mode:'walk',min:0,max:1}},presetPool:{version:1,pools:{}},drumPitchSettings:[]};
  const g=await roundtrip(root,data,metadata);
  assert.ok(Object.keys(data).length>1400);assert.ok(g.nodes.length>25);
  const defs=await Promise.all(g.nodes.map(decodeStudioDefinition));
  const all=defs.flatMap(d=>Object.keys(d.body.values));assert.equal(all.length,new Set(all).size);assert.equal(all.length,Object.keys(data).length);
  assert.equal(defs.filter(d=>Object.prototype.hasOwnProperty.call(d.body.values,'leadDelayTime')).length,0,'retired alias must not be manufactured');
  assert.ok(defs.flatMap(d=>d.assets).some(a=>a.id==='sample-library:soft-string-spurs'));
  assert.equal((await planStudioGraph({identity:root,data:Object.fromEntries(Object.entries(data).reverse()),metadata})).rootHash,g.rootHash);
});

test('two scenes reuse lower definitions; root-only mix and one leaf edit do not alter original graph',async()=>{
  const data=full();const a=await roundtrip(root,data);
  const b=await roundtrip(root,{...data,masterVolume:.43123456789});
  const c=await roundtrip(root,{...data,padOscAPitch:Number(data.padOscAPitch)+.00000001});
  const ma=await byIdentity(a),mb=await byIdentity(b),mc=await byIdentity(c);
  assert.deepEqual([...ma].filter(([k,h])=>mb.get(k)!==h).map(([k])=>k),['4:global']);
  assert.deepEqual([...ma].filter(([k,h])=>mc.get(k)!==h).map(([k])=>k),['1:pad1','2:pad1Kit','3:synth','4:global']);
  exact((await resolveStudioGraph(a)).data,data);
  const leaf = await roundtrip({level:1,scope:'pad1'},{padOscAPitch:data.padOscAPitch});
  const matched = await roundtrip(root,{padOscAPitch:data.padOscAPitch});
  assert.equal((await byIdentity(matched)).get('1:pad1'),leaf.rootHash,'identical actual lower sound reuses immutable definition');
  const audition=await roundtrip({level:1,scope:'pad1'},{padOscAPitch:0,masterVolume:.25});
  const doc=await decodeStudioDefinition(audition.nodes[audition.nodes.length-1]!);assert.equal(doc.body.auditionValues?.masterVolume,.25);
});

test('all 39 existing Studio authored documents round-trip, not a legacy-name fallback',async()=>{
  const seen=new Set<string>();let counts=[0,0,0];
  for(const entry of await studioReverbFactory()){
    const data=getVersionData(entry)!;assert.ok(data.reverbCharacterV1);
    const g=await roundtrip({level:3,scope:'reverb'},data);seen.add(g.rootHash);counts[0]!++;
  }
  for(const resolved of await studioFormFactory()){
    const data=getVersionData(resolved)!;
    if(!data.granularFormV1) continue;
    const metadata=extractPresetVersionMetadata(resolved.versions[0])??{};
    const g=await roundtrip({level:3,scope:'granular'},clean(data),clean(metadata as Record<string,unknown>));seen.add(g.rootHash);counts[1]!++;
  }
  for(const entry of await studioDelayFactory()){
    const data=getVersionData(entry)!;assert.ok(data.delayStudioV1);
    const g=await roundtrip({level:3,scope:'delay'},data);seen.add(g.rootHash);counts[2]!++;
  }
  assert.deepEqual(counts,[18,15,6]);assert.equal(seen.size,39);
});

test('strict reader rejects missing, tampered, wrong role, duplicate or unreferenced definitions and missing assets',async()=>{
  const g=await roundtrip(root,{padOscAPitch:0,masterVolume:.2,nature1SampleId:'birds-alps'});
  const top=g.nodes.find(n=>n.hash===g.rootHash)!;
  const mutate=async (change:(o:any)=>void)=>{
    const o=JSON.parse(top.encoded);change(o);const replacement={hash:await hashExactPresetJson(o),encoded:encodeExactPresetJson(o)};
    return {rootHash:replacement.hash,nodes:g.nodes.map(n=>n.hash===top.hash?replacement:n)};
  };
  await assert.rejects(resolveStudioGraph({...g,nodes:g.nodes.slice(1)}),/required definition missing/);
  await assert.rejects(resolveStudioGraph({...g,nodes:[...g.nodes,{...top}]}),/duplicate encoded/);
  await assert.rejects(resolveStudioGraph({...g,nodes:g.nodes.map(n=>n.hash===top.hash?{...n,encoded:n.encoded+' '}:n)}),/hash mismatch/);
  await assert.rejects(resolveStudioGraph(await mutate(o=>o.dependencies[0].slot='wrong')),/out-of-order/);
  await assert.rejects(resolveStudioGraph(await mutate(o=>o.body.values.padOscAPitch=3)),/wrong owner/);
  await assert.rejects(resolveStudioGraph(await mutate(o=>o.assets=[])),/missing or changed asset/);
  await assert.rejects(resolveStudioGraph(await mutate(o=>o.dependencies=[])),/unreachable/);
  await assert.rejects(planStudioGraph({identity:root,data:{nature1SampleId:'unavailable'}}),/unavailable asset/);
  await assert.rejects(planStudioGraph({identity:root,data:{masterVolume:0},metadata:{refs:{synth:{name:'same',version:'latest'}}}}),/explicit version bindings/);
});

test('exact named lower definition may retain standalone audition values, never override the scene',async()=>{
  const leaf=await planStudioGraph({identity:{level:1,scope:'pad1'},data:{padOscAPitch:0,masterVolume:.1}});
  const scene=await planStudioGraph({identity:root,data:{padOscAPitch:0,masterVolume:.8}});
  const replacements=new Map<string,string>();const nodes=[] as StudioGraphPlan['nodes'];
  for(const node of scene.nodes){const doc=await decodeStudioDefinition(node);
    if(doc.scope==='pad1'&&doc.level===1){replacements.set(node.hash,leaf.rootHash);nodes.push(...leaf.nodes);continue;}
    const dependencies=doc.dependencies.map(d=>({...d,hash:replacements.get(d.hash)??d.hash}));const updated={...doc,dependencies};const hash=await hashExactPresetJson(updated);replacements.set(node.hash,hash);nodes.push({hash,encoded:encodeExactPresetJson(updated)});
  }
  const read=await resolveStudioGraph({rootHash:replacements.get(scene.rootHash)!,nodes});exact(read.data,{padOscAPitch:0,masterVolume:.8});
});
