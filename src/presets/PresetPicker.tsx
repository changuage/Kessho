import { useState, type CSSProperties, type ReactNode } from 'react';
import { StudioDialog } from '../ui/shared/StudioDialog';
import type { SliderState } from '../ui/state';
import { usePreview } from './usePreview';

export interface Choice {
  id:string; name:string; library?:string; familyId?:string; familyName?:string;
  variantName?:string; variantRank?:number; updatedAt?:number; versionCount?:number;
  tags?:string[]; description?:string; icon?:ReactNode;
}
export interface PresetTab {
  label:string; scope:string; items:Choice[];
  read:(id:string)=>Promise<SliderState>;
  load:(id:string)=>unknown | Promise<unknown>;
}
function families(items: Choice[],query:string,order:string) {
  const groups = new Map<string,Choice[]>();
  for (const item of items) {
    const key = item.familyId || item.familyName || item.id;
    const group=groups.get(key)??[];
    group.push(item);
    groups.set(key,group);
  }
  const q=query.toLocaleLowerCase().trim();
  const matches=(item:Choice)=>[item.name,item.familyName,item.variantName,item.description,item.library,...item.tags??[]]
    .join(' ').toLocaleLowerCase().includes(q);
  return Array.from(groups,([key,group])=>{
    const rank=(item:Choice)=>item.name===item.familyName?-1:item.variantRank??Infinity;
    group.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name));
    const primary=group[0]!;
    const title=primary.familyName||primary.name;
    return {key,title,primary,children:group.slice(1).filter(item=>matches(primary)||matches(item)),
      recent:Math.max(...group.map(p=>p.updatedAt||0)),count:group.length>1?group.length:primary.versionCount??1};
  }).filter(group=>matches(group.primary)||group.children.length)
    .sort((a,b)=>(order==='recent'?b.recent-a.recent:order==='variants'?b.count-a.count:0)||a.title.localeCompare(b.title));
}

export function PresetPicker({tab,journey,current,tools,style,className='',label}:{
  tab:PresetTab;journey?:PresetTab;current?:string;tools?:ReactNode;style?:CSSProperties;className?:string;label?:string;
}) {
  const [open,setOpen]=useState(false);
  const [travel,setTravel]=useState(false);
  const [filter,setFilter]=useState('');
  const [order,setOrder]=useState(journey?'recent':'az');
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const audio=usePreview();
  const active=travel&&journey?journey:tab;
  const close=()=>{audio.stop();setOpen(false);setError('');};
  const commit=async(id:string)=>{
    if(busy)return;
    audio.stop();setBusy(true);setError('');
    try {
      if(await active.load(id)!==false)close();
      else setError('This preset could not be loaded. Your patch is unchanged.');
    } catch (e) {setError(e instanceof Error?e.message:'Could not load preset.');}
    finally {setBusy(false);}
  };
  const row=(item:Choice,title:string,disclosure?:ReactNode)=>{
    const key=active.scope+':'+item.id;
    const playing=key===audio.playing;
    const listen=()=>{setError('');audio.preview(key,()=>active.read(item.id),active.scope);};
    return <div key={item.id} className="studio-preset-row" data-playing={playing} data-current={active===tab && item.id===current}>
      <button type="button" className="studio-preset-name" disabled={busy} onClick={listen} title={(playing?'Stop preview of ':'Preview ')+title}>
        {item.icon}<span><strong>{title}</strong><small>{[
          item.library==='user'||item.library==='device-local'?'Local':item.library==='bundled'||item.library==='stock'?'Stock':item.library==='cloud'?'Cloud':item.library,
          (item.versionCount??0)>1?'v'+item.versionCount:'',
          item.updatedAt?new Date(item.updatedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'',
        ].filter(Boolean).join(' · ')}</small></span>
      </button>
      {disclosure}
      <button type="button" title={(playing?'Stop preview of ':'Preview ')+title} aria-pressed={playing} disabled={busy} onClick={listen}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d={playing?'M3 3h10v10H3z':'M4 2l9 6-9 6z'}/></svg>
      </button>
      <button type="button" disabled={busy} title={'Load '+title} aria-label={'Load '+title} onClick={()=>void commit(item.id)}>↗</button>
    </div>;
  };
  const groups=open?families(active.items,filter,order):[];
  const name=tab.items.find(item=>item.id===current)?.name||current||'Presets';
  return <>
    <button type="button" className={'studio-picker '+className} style={style} aria-haspopup="dialog" aria-expanded={open}
      title={label??tab.label+' presets'} aria-label={(label??tab.label+' presets')+', '+name} onClick={()=>setOpen(true)}>
      <span>{name}</span><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M2 5l5 5 5-5"/></svg>
    </button>
    {open&&<StudioDialog label={active.label+' presets'} onClose={()=>{if(!busy)close();}} className="studio-library">
      <div className="studio-library-top">
        {journey?[tab,journey].map(t=><button type="button" key={t.label} aria-pressed={t===active} disabled={busy}
          onClick={()=>{audio.stop();setTravel(t===journey);setFilter('');setError('');}}>{t.label}</button>):<strong>{tab.label}</strong>}
        <button type="button" title="Close presets" aria-label="Close presets" disabled={busy} onClick={close}>×</button>
      </div>
      <div className="studio-library-top">
        <input type="search" autoFocus aria-label="Search presets" value={filter} placeholder="Search presets" onChange={e=>{audio.stop();setFilter(e.target.value);}}/>
        <select aria-label="Sort presets" value={order} onChange={e=>setOrder(e.target.value)}>
          <option value="az">A–Z</option><option value="recent">Recent</option><option value="variants">Variants</option>
        </select>
      </div>
      {(error||audio.error)&&<p role="alert">{error||audio.error}</p>}
      <div className="studio-library-list">
        {!groups.length&&<p>No presets found</p>}
        {groups.map(({key,primary,title,children})=>{
          const shown=expanded[key]??!!filter;
          return <div key={key}>{row(primary,title,children.length>0&&
            <button type="button" aria-label={'Variants of '+title} title={'Variants of '+title} aria-expanded={shown} onClick={()=>{if(shown)audio.stop();setExpanded({...expanded,[key]:!shown});}}>
              {children.length} {shown?'⌄':'›'}
            </button>)}
            {shown&&children.length>0&&<div className="studio-variants">{children.map(c=>row(c,c.variantName||c.name))}</div>}
          </div>;
        })}
      </div>
      <div className="studio-library-tools">{tools}<small role="status">{busy?'Loading…':audio.playing?'Previewing':travel?'Preview plays the first available state':groups.length+' results'}</small></div>
    </StudioDialog>}
  </>;
}
