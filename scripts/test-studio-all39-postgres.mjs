/** All 39 authored Studio factory documents through the ordinary private
 * command facade and genuine disposable PostgreSQL. No public/live seeding. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {loadStudioFxFactoryCatalog} from '../src/presets/factoryPresets.ts';
import {StudioGraphPresetStoreV3} from '../src/presets/StudioGraphPresetStoreV3.ts';
import {StudioV3PresetFacade} from '../src/presets/StudioV3PresetFacade.ts';
import {PresetCommandService} from '../src/presets/presetCommands.ts';
import {getVersionData} from '../src/presets/codec.ts';
import {extractPresetVersionMetadata} from '../src/presets/presetUtils.ts';
import {encodeExactPresetJson} from '../src/presets/presetExactEncoding.ts';
const db=new PGlite({extensions:{pgcrypto}}),A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const get=p=>fs.readFile(new URL('../supabase/pending/studio-v3/'+p,import.meta.url),'utf8');
const ordered=JSON.parse(await get('Manifest.json'));
const actor=async owner=>{await db.exec('RESET ROLE; SET ROLE authenticated;');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[owner]);};
const signatures={kessho_studio_graph_ready_v3:[],kessho_save_studio_graph_v3:[['request','jsonb']],kessho_get_studio_manifest_v3:[['entry_id','uuid'],['version_id','uuid']],kessho_get_studio_bodies_v3:[['entry_id','uuid'],['version_id','uuid'],['hashes','text[]']],kessho_lookup_studio_entry_v3:[['filter_level','smallint'],['filter_scope','text'],['filter_name','text']],kessho_list_studio_entries_v3:[['after_entry_id','uuid'],['filter_level','smallint'],['filter_scope','text'],['include_trashed','bool'],['limit_count','int']]};
const calls=[];
const rpc=async(name,args)=>{calls.push({name,count:Array.isArray(args.request?.nodes)?args.request.nodes.length:null});try{const sig=signatures[name];assert.ok(sig,name);const params=sig.map(([k,t])=>t==='jsonb'?JSON.stringify(args[k]):args[k]);const values=(await db.query('SELECT public.'+name+'('+sig.map(([,t],i)=>'$'+(i+1)+'::'+t).join(',')+')',params)).rows[0];return {data:Object.values(values)[0],error:null};}catch(e){return {data:null,error:{message:e.message,code:e.code}};}};
const exact=(a,b)=>assert.equal(encodeExactPresetJson(a),encodeExactPresetJson(b));
const clean=o=>Object.fromEntries(Object.entries(o??{}).filter(([,v])=>v!==undefined));
try {
  for(const f of ['qa/DisposableActualSchema.sql','00-prior-already-applied-R6.sql','qa/PriorMaintenance.ObservedR5.sql',...ordered.order.map(x=>x.path)]) await db.exec(await get(f));
  await actor(A);const facade=new StudioV3PresetFacade(new StudioGraphPresetStoreV3({rpc}));facade.setOwner(A);const commands=new PresetCommandService(facade);
  const catalogue=await loadStudioFxFactoryCatalog(),records=[],roots=new Set(),counts={reverb:0,granular:0,delay:0};assert.equal(catalogue.length,39);
  for(const e of catalogue){const data=clean(getVersionData(e)),metadata=clean(extractPresetVersionMetadata(e.versions[0])),scope=e.scope??e.source;
    const saved=await commands.save({type:e.type,scope,name:e.name+' · private QA',data,metadata,note:'Exact factory document roundtrip',tags:e.tags,identity:{visibility:'private'},createOnly:true});
    assert.equal(saved.version,1);assert.equal(saved.entry.visibility,'private');exact(getVersionData(saved.entry),data);const confirmedMetadata=clean(extractPresetVersionMetadata(saved.entry.versions[0]));exact(confirmedMetadata,metadata);
    const root=saved.entry.studioGraphV3.rootHash;assert.ok(!roots.has(root),'every titled Studio sound has its own exact root');roots.add(root);++counts[scope];records.push({scope,name:e.name,id:saved.entry.id,data,metadata,root});
  }
  assert.deepEqual(counts,{reverb:18,granular:15,delay:6});
  const cold=new StudioV3PresetFacade(new StudioGraphPresetStoreV3({rpc}));cold.setOwner(A);
  for(const r of records){const actual=await cold.loadById(r.id);assert.equal(actual.studioGraphV3.rootHash,r.root);exact(getVersionData(actual),r.data);exact(clean(extractPresetVersionMetadata(actual.versions[0])),r.metadata);}
  for(const [scope,count] of Object.entries(counts))assert.equal((await cold.list('source',scope)).length,count);
  await actor(B);cold.setOwner(B);for(const scope of Object.keys(counts))assert.equal((await cold.list('source',scope)).length,0);
  await assert.rejects(cold.loadById(records[0].id),/entry unavailable/);
  const saves=calls.filter(c=>c.name==='kessho_save_studio_graph_v3'),reads=calls.filter(c=>c.name==='kessho_get_studio_manifest_v3');assert.equal(saves.length,39);
  console.log('ACTUAL all39 factory private SQL Save Copy + cold exact recall and second-owner absence: 18 Character / 15 Form / 6 Studio Delay, 39 distinct roots, '+saves.length+' atomic save RPCs; '+reads.length+' exact manifest attempts. No public or live seeding.');
} finally {await db.close();}
