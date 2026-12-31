import {useState,useRef} from 'react';
import {getPresetCommandService} from './presetCommands';
import {getPresetStore,type StudioTrashListing} from './PresetStore';
import {validateStudioFullLibraryBackup,validateStudioLibraryBackup} from './StudioGraphPresetStoreV3';
import {studioPrompt,studioConfirm} from '../ui/shared/studioPrompt';
import {privateStudioCloudRequested} from '../cloud/config';
import {isLocalPresetStoreOverride} from './sharedMode';
import type {PresetLevel} from './types';
const typeForLevel:Record<number,PresetLevel>={1:'engine',2:'kit',3:'source',4:'state',5:'journey'};
export function StudioLibraryIntegrityControls(){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[trash,setTrash]=useState<StudioTrashListing[]|null>(null);
  const input=useRef<HTMLInputElement>(null);
  if(!privateStudioCloudRequested()||isLocalPresetStoreOverride())return null;
  const run=async(operation:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await operation();}catch(e){setMessage(e instanceof Error?e.message:'Private library operation failed; originals are unchanged.');}finally{setBusy(false);}};
  const download=()=>void run(async()=>{
    const store=getPresetStore();if(!store.listStudioTrash)throw new Error('Private Studio cloud is not connected.');const blob=await store.exportAll();if(store!==getPresetStore())throw new Error('Account changed; retry export in the correct account.');
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Kessho-Private-Studio-V3-Backup-'+new Date().toISOString().slice(0,10)+'.json';
    document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Exact private Studio graph and Journey history exported.');
  });
  const restore=async(file:File)=>run(async()=>{
    if(file.size>64*1024*1024)throw new Error('This archive exceeds the atomic restore limit. No partial data was imported.');
    const store=getPresetStore();if(!store.listStudioTrash)throw new Error('Private Studio cloud is not connected.');const json=await file.text(),raw=JSON.parse(json);
    const full=raw?.format==='kessho-full-studio-library-backup-v1'?await validateStudioFullLibraryBackup(raw):null;
    const graph=full?full.snapshot.graph:(await validateStudioLibraryBackup(raw)).snapshot;
    const graphEntries=graph.entries,journeyEntries=full?.snapshot.journeys.entries??[];
    if(!await studioConfirm('Restore '+(graphEntries.length+journeyEntries.length)+' independent private entries and retained history? Existing identities and the original file will not be overwritten.','Restore'))return;
    if(store!==getPresetStore())throw new Error('Account changed; retry restore in the correct account.');
    const nameOverrides:{entryId:string;name:string}[]=[],journeyNameOverrides:{entryId:string;name:string}[]=[];
    const occupied=new Map<string,Set<string>>();
    for(const e of [...graphEntries,...journeyEntries]){
      if(e.trashedAt!==null)continue;const level=typeForLevel[e.level]!,scope=e.scope==='journey'?undefined:e.scope,key=level+':'+(scope??'');
      let names=occupied.get(key);if(!names){names=new Set((await store.list(level,scope)).map(p=>p.name.trim().toLowerCase()));occupied.set(key,names);}
      let name=e.name;if(names.has(name.trim().toLowerCase())){const choice=await studioPrompt('“'+name+'” already exists. Choose a new name for this restored copy.',name+' restored','Restore copy');if(!choice)return;name=choice.trim();if(!name||names.has(name.toLowerCase()))throw new Error('Restore name is already in use; no data was written.');(e.level===5?journeyNameOverrides:nameOverrides).push({entryId:e.entryId,name});}names.add(name.toLowerCase());
    }
    if(store!==getPresetStore())throw new Error('Account changed; retry restore in the correct account.');
    const count=await store.importAll(json,{nameOverrides,journeyNameOverrides});if(store!==getPresetStore())throw new Error('Account changed after restore; verify the original account before retrying.');
    getPresetCommandService(store).invalidateCatalogs();setMessage(count+' private entries restored as independent identities; all archived versions retained.');
  });
  const loadTrash=()=>void run(async()=>{const store=getPresetStore();if(!store.listStudioTrash)throw new Error('Private Trash is unavailable.');const rows=await store.listStudioTrash();if(store!==getPresetStore())throw new Error('Account changed; retry.');setTrash(rows);});
  const restoreTrash=(row:StudioTrashListing)=>void run(async()=>{
    const store=getPresetStore();if(!store.restoreStudioTrash||!store.listStudioTrash)throw new Error('Private Trash is unavailable.');
    const name=await studioPrompt('Restore the original listing and all retained revisions. If the name is taken, choose a different name.',row.name,'Restore');if(!name?.trim())return;
    const pin=row.level===5?await studioConfirm('If any followed scene is in Trash, pin that relationship to its retained last revision? Choose Cancel to keep the current Follow Latest relationships; restore will refuse if they cannot be retained.','Pin and restore'):false;
    if(store!==getPresetStore())throw new Error('Account changed; retry.');
    await store.restoreStudioTrash(row.id,row.editToken,{name:name.trim(),...(pin?{pinTrashedTargets:true}:{})});
    if(store!==getPresetStore())throw new Error('Account changed; check the original account.');setTrash(await store.listStudioTrash());getPresetCommandService(store).invalidateCatalogs();setMessage('Original preset restored with its stable identity and history.');
  });
  return <section aria-label="Private Studio library" style={{padding:'8px 0',display:'grid',gap:8}}>
    <strong>Private Studio library</strong>
    <small>Backup includes private V3 sounds, scenes, Journeys, all retained revisions and Trash. Device-only presets and unmigrated legacy cloud entries must be preserved separately. A single preset export is only a share copy.</small>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button type="button" disabled={busy} onClick={download} style={{minHeight:36}}>Export backup</button>
      <button type="button" disabled={busy} onClick={()=>input.current?.click()} style={{minHeight:36}}>Restore archive</button>
      <button type="button" disabled={busy} onClick={loadTrash} style={{minHeight:36}}>View Trash</button>
    </div>
    <input ref={input} type="file" accept=".json,application/json" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void restore(file);}}/>
    {trash&&<div>{trash.length?trash.map(row=><div key={row.id} style={{display:'flex',gap:8,alignItems:'center',justifyContent:'space-between'}}><span>{row.name} <small>{row.scope}</small></span><button type="button" disabled={busy} onClick={()=>restoreTrash(row)}>Restore</button></div>):<small>Trash is empty.</small>}</div>}
    {message&&<small role="status">{message}</small>}
  </section>;
}
