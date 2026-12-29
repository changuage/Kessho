import {divs,spaces,pigments,mediaNames,bank,copy,presetNames,makeSlot,semis,mediumLabel,ratio,resolve,clamp} from '../../../audio/delayStudio.js';
import markup from './studio.html?raw';
import styles from './studio.css?raw';
import voiceSource from './audition.js?raw';
import {rate,render} from './audition.js';
const fmt=n=>Number(n.toFixed(2));
const ink=c=>'var(--'+c+')';
function triangle(x,top,bottom,tip,width,colour){
 const bow=Math.min(.85,width*.014,(bottom-top)*.013),a=fmt(x+width*.48),b=fmt(x+width);
 return '<path class="echo" fill="'+ink(colour)+'" d="M'+fmt(x)+' '+fmt(top)+' Q'+a+' '+fmt((top+tip)/2-bow)+' '+b+' '+fmt(tip)+' Q'+a+' '+fmt((bottom+tip)/2+bow)+' '+fmt(x)+' '+fmt(bottom)+' Z"/>';
}
function score(plan,key,W,H){
 const b=key==='b',s=plan[key],narrow=W<390,left=narrow?13:19,right=W-(narrow?19:24),mid=H*.5;
 const span=3,scale=(right-left)/span,at=t=>left+scale*t;
 const line=(x,y,j,k,col='line',dash='')=>'<path stroke="'+ink(col)+'" d="M'+fmt(x)+' '+fmt(y)+'L'+fmt(j)+' '+fmt(k)+'" '+(dash?'stroke-dasharray="'+dash+'"':'')+'/>';
 const txt=(x,y,t,col='dim',size=11)=>'<text text-anchor="middle" fill="'+ink(col)+'" x="'+fmt(x)+'" y="'+fmt(y)+'" font-size="'+size+'">'+t+'</text>';
 let art='';
 for(let i=0;i<=6;i++){
  let x=at(i/2);
  art+=line(x,20,x,H-22,'line',i%2?'2 5':'');
  if(i%2===0)art+=txt(x,H-4,i?i/2+' s':'0');
 }
 art+=line(left,mid,right,mid,'ink');
 for(let t=plan.beat;t<3-.0001;t+=plan.beat)art+=line(at(t),mid-3,at(t),mid+3,'ink');
 const groups=new Map();
 for(const e of s.events){
  if(e.time>3.00001)continue;
  const id=Math.round(e.time*1e4)+'|'+(b?'b':e.id);
  if(!groups.has(id))groups.set(id,{...e,pitches:new Set(),l:0,r:0,main:0});
  let v=groups.get(id);
  if(!e.n&&e.l+e.r>v.main){v.main=e.l+e.r;v.id=e.id}
  v.l+=e.l;v.r+=e.r;v.n=Math.min(v.n,e.n);
  if(!e.n&&(e.pitch||e.rev)&&e.l+e.r>.015)v.pitches.add((e.rev?'↶':'')+(e.pitch?semis(e.pitch):''));
 }
 const cuts=[...groups.values()].filter(e=>e.l+e.r>.009).sort((a,b)=>a.time-b.time);
 const labels=[],guides=[];
 for(let i=0;i<cuts.length;i++){
  const e=cuts[i],x=at(e.time),g=Math.max(e.l,e.r),col=pigments[e.id];
  let limit=W-1;
  for(let j=i+1;j<cuts.length;j++){
   const h=cuts[j];if((e.l>.004&&h.l>.004)||(e.r>.004&&h.r>.004)){limit=at(h.time);break}
  }
  const width=Math.min(W-x-1,Math.max(1,(limit-x)*.91),Math.min(64,scale*(b?.36:.52))*(.32+.68*Math.sqrt(g)));
  const height=v=>(mid-24)*Math.pow(clamp(v*1.38),.74);
  const up=height(e.l),down=height(e.r);
  art+=triangle(x,mid-up,mid+down,mid,width,col+(e.n?'-echo':''));
  if(!e.n&&g>.025){
   let tag=b?''+ (e.id+1):e.id===0?'L':'R';
   if(e.pitches.size)tag+=' '+[...e.pitches].join('/');
   labels.push({x,tag,col,side:!b&&e.id===3?1:0});
  }
 }
 if(b){
  for(const h of s.heads){
   for(const q of h.feeds)if(h.feed*q.g>.005&&s.feedback>0)guides.push({x:at(q.time),col:pigments[h.i],val:h.feed*q.g});
  }
 }
 for(const side of [0,1]){
  let end=-1;
  const row=labels.filter(l=>l.side===side);
  for(let i=0;i<row.length;i++){
   const z=row[i],bound=i===row.length-1?W-2:row[i+1].x-6;
   let tag=z.tag,half=tag.length*3.05+1.5;
   if(bound-end<half*2||z.x-end<2){tag=tag[0];half=4}
   if(bound-end>=half*2){
    const x=clamp(z.x,end+half,bound-half);
    if(Math.abs(x-z.x)<=half){art+=txt(x,side?H-18:13,tag,z.col,11);end=x+half+2}
   }
  }
 }
 for(const z of guides){
  const y=H-22;
  art+='<g transform="translate('+fmt(z.x)+' '+y+')" opacity="'+fmt(.28+.72*z.val)+'"><path d="M4 -2a5 5 0 1 0 0 5h-3m3 0v3" stroke="'+ink(z.col)+'" fill="none" stroke-width="1.5"/></g>';
 }
 art+='<circle cx="'+left+'" cy="'+mid+'" r="3.1" fill="var(--ink)"/>';
 if(!cuts.length)art+=txt(W/2,mid-13,!s.gain?'Off':!s.level?'Return muted':'No playback','dim',13);
 return {art,left,right};
}

// The editor lives in a shadow root so the application's global slider rules
// and the page's SVG, keyboard and audition controls cannot affect each other.
export function mountDelay(host,initial,tempoBpm,onEdit,onTempo){
const root=host.shadowRoot||host.attachShadow({mode:'open'});
root.innerHTML='<style>'+styles+'</style>'+markup;
let closed=false;
const $=id=>root.getElementById(id),C=pigments.map(ink);
const pair=copy(initial.pair),original=copy(initial.pair),coords={};
let pos=initial.pos,which=initial.pos>.5?1:0,focusKey='a',bpm=tempoBpm,plan,dir=initial.dir,running=false,stamp=0,frameId=0,mixer=initial.mixer?copy(initial.mixer):undefined,graphPowerInGraph=initial.graphPowerInGraph===true;
$('duration').value=String(initial.duration);$('policy').value=initial.policy;
 $('tempo').value=+bpm.toFixed(2);
 const value=()=>({version:1,pair:copy(pair),pos:Math.round(pos*1000)/1000,policy:$('policy').value,duration:+$('duration').value,dir,...(mixer&&Object.keys(mixer).length?{mixer:copy(mixer)}:{}),...(graphPowerInGraph?{graphPowerInGraph:true}:{})});
 function publish(){if(!closed){$('legacy').hidden=true;onEdit(value())}}
 const pressed=(button,v)=>button.setAttribute('aria-pressed',String(!!v));
const fill=el=>el.style.setProperty('--at',100*(el.value-el.min)/(el.max-el.min)+'%');
const options=(list,v)=>list.map(x=>'<option'+(x===v?' selected':'')+'>'+x+'</option>').join('');
const percent=n=>Math.round(n)+'%';
const clockText=notes=>notes[0]===notes[1]?notes[0]:'L '+notes[0]+'　R '+notes[1];
function draw(){
 plan=resolve(pair,Math.round(pos*1000)/1000,bpm,$('policy').value,mixer);
 const {a,b}=plan;
 const ms=d=>Math.round(divs[d]*plan.beat*1000)+' ms';
 const target=pair[which].data;
 for(const d of ['left','right','time'])$('ms'+d).textContent=ms(d==='time'?target.b.time:target.a[d]);
 $('position').value=+(100*pos).toFixed(1);
 fill($('position'));$('percent').textContent=Number((plan.t*100).toFixed(1))+'%';
 $('aState').textContent=a.gain? a.clocks.map(c=>clockText(c.notes)).join('  ·  '):'Off';
 $('aRead').textContent='Cross '+percent(a.cross)+'　Width '+percent(a.width);
 $('bState').textContent=b.gain?mediumLabel(b.medium):'Off';
 const desc=s=>s.time+' '+s.spacing;
 $('bRead').textContent=[...new Set([...(plan.t<1?[desc(b.u)]:[]),...(plan.t>0?[desc(b.v)]:[])])].join(' · ');
 for(const key of ['a','b']){
  const s=plan[key],el=$(key+'Plot'),W=el.clientWidth||480,H=el.clientHeight||156;
  const {art,left,right}=score(plan,key,W,H);coords[key]={left,right};
  el.setAttribute('viewBox','0 0 '+W+' '+H);
  el.innerHTML=art;
  $(key+'Level').textContent='Feedback '+percent(s.feedback)+'　Return '+percent(s.returnLevel);
  el.setAttribute('aria-label',$(key+'State').textContent+' '+$(key+'Read').textContent+' '+$(key+'Level').textContent);
 }
}
function go(value){if(Math.abs(pos-clamp(value))>1e-6)mixer=undefined;pos=clamp(value);draw();publish()}
function advance(t,d,elapsed,seconds){
 const x=((d>0?t:2-t)+elapsed/seconds)%2;
 return x<1?[x,1]:[2-x,-1];
}
function arrow(){$('direction').textContent=dir>0?'→':'←'}
function tick(now){
 if(!running)return;
 if(now>stamp){
  mixer=undefined;[pos,dir]=advance(pos,dir,(now-stamp)/1000,+$('duration').value);
  stamp=now;arrow();draw();publish();
 }

}
function journey(on){
 clearInterval(frameId);running=on;
 pressed($('journey'),on);$('journey').textContent=on?'Ⅱ Pause':'▷ Journey';
 if(on){stamp=performance.now();frameId=setInterval(()=>tick(performance.now()),33)}
}
$('journey').onclick=()=>journey(!running);
$('direction').onclick=()=>{dir=-dir;arrow();publish()};
$('position').onpointerdown=()=>journey(false);
$('position').oninput=e=>{journey(false);go(+e.target.value/100)};
$('middle').onclick=()=>{journey(false);go(.5)};
$('start').onclick=()=>{journey(false);dir=1;arrow();go(0)};
$('end').onclick=()=>{journey(false);dir=-1;arrow();go(1)};
$('duration').onchange=$('policy').onchange=()=>{draw();publish()};

function tempo(value){bpm=Math.round(clamp(+value||bpm,40,300));$('tempo').value=+bpm.toFixed(2);draw();onTempo(bpm)}
$('tempo').onchange=e=>tempo(e.target.value);
let taps=[];
$('tap').onclick=()=>{
 const now=performance.now();
 if(taps.length&&now-taps[taps.length-1]>1600)taps=[];
 taps.push(now);if(taps.length>5)taps.shift();
 if(taps.length>1)tempo(60000*(taps.length-1)/(now-taps[0]));
};
let savedNames=[],loadSaved;
const requests=[0,0];
function syncSlot(i){
 const el=$('slot'+i);
 el.innerHTML=options(presetNames,pair[i].name);
 if(!Object.hasOwn(bank,original[i].name))el.add(new Option(original[i].name,original[i].name,true,pair[i].name===original[i].name),0);
 if(savedNames.length){
  const group=document.createElement('optgroup');group.label='Saved endpoints';
  savedNames.forEach((name,index)=>{
   for(let side=0;side<2;side++)group.append(new Option(name+' · '+(side+1),'saved/'+index+'/'+side));
  });
  el.append(group);
 }
 el.value=pair[i].name;
}
function labels(){
 pair.forEach((s,i)=>{
  $('edit'+i).textContent=(i+1)+'　'+s.name+(s.dirty?' *':'');pressed($('edit'+i),i===which);
 });
 $('reset').disabled=!pair[which].dirty;
}
function change(){pair[which].dirty=true;labels();draw();publish()}
function clearMixer(s,k){if(k!=='level'&&k!=='on')return;const side=s===pair[which].data.a?'a':s===pair[which].data.b?'b':null;if(!side||!mixer)return;delete mixer[side];if(!Object.keys(mixer).length)mixer=undefined;}
function edit(i){which=i;editor()}
function more(k){focusKey=k;editor()}
for(let i=0;i<2;i++){
 syncSlot(i);
 $('slot'+i).onchange=async e=>{
  const selected=e.target.value,id=++requests[i];
  $('error').textContent='';
  if(selected.startsWith('saved/')){
   const [,index,side]=selected.split('/'),name=savedNames[index];
   e.target.value=pair[i].name;
   let doc;
   try{doc=await loadSaved(name)}catch{doc=null}
   if(closed||requests[i]!==id)return;
   if(!doc){$('error').textContent='Could not read that delay preset.';return}
   const slot=copy(doc.pair[+side]);
   slot.name=name.slice(0,89)+' · '+(+side+1);slot.dirty=false;
   original[i]=copy(slot);pair[i]=slot;syncSlot(i);
  }else pair[i]=Object.hasOwn(bank,selected)?makeSlot(selected):copy(original[i]);
  edit(i);draw();publish();
 };
 $('edit'+i).onclick=()=>edit(i);
}
$('reset').onclick=()=>{pair[which]=Object.hasOwn(bank,pair[which].name)?makeSlot(pair[which].name):copy(original[which]);syncSlot(which);editor();draw();publish()};
for(const k of ['A','B']){
 $('more'+k).onclick=()=>more(k.toLowerCase());
 $('focus'+k).onclick=()=>{more(k.toLowerCase());$('more'+k).scrollIntoView({block:'nearest'})};
}
function editor(){
 labels();
 const {a,b}=pair[which].data;
 const links=[];
 const bind=fn=>{links.push(fn);return 'ctl'+links.length};
 const toggle=(s,k,name,fn)=> {
  const id=bind(el=>el.onclick=()=>{
   s[k]=!s[k];clearMixer(s,k);if(fn)fn(s[k]);change();editor();
   $(id).focus({preventScroll:true});
  });
  return '<button class="toggle" aria-pressed="'+s[k]+'" id="'+id+'">'+(name||(s[k]?'On':'Off'))+'</button>';
 };
 const pick=(s,k,title,list,fn)=> {
  const id=bind(el=>el.onchange=()=>{
   s[k]=el.value;if(fn)fn();change();editor();$(id).focus({preventScroll:true});
  });
  const time=list===divisions?'<span class="millis" id="ms'+k+'"></span>':'';
  return '<label class="pick"><span>'+title+time+'</span><select id="'+id+'">'+options(list,s[k])+'</select></label>';
 };
 const slider=(s,k,title,lo=0,hi=100,format=String,step=1,fn=null,wide=false)=>{
  const id=bind(el=>{
   fill(el);el.oninput=()=>{
    s[k]=+el.value;clearMixer(s,k);fill(el);
    if(fn)fn();$(id+'out').textContent=format(s[k]);el.setAttribute('aria-valuetext',format(s[k]));change();
   };
  });
  return '<label class="slider'+(wide?' wide':'')+'">'+title+'<input id="'+id+'" type="range" min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+s[k]+'" aria-valuetext="'+format(s[k])+'"><output id="'+id+'out">'+format(s[k])+'</output></label>';
 };
 const divisions=Object.keys(divs);
 let lastSide=pair[which].lastSide||'left';
 const common=s=>slider(s,'feedback','Feedback',0,85)+slider(s,'level','Return');
 $('quickA').innerHTML='<div class="quickhead"><b><i>A</i>Stereo</b>'+toggle(a,'link','Link L/R',on=>{if(on){a.left=a.right=a[lastSide]}})+toggle(a,'on')+'</div><div class="controls">'+
 pick(a,'left','Left',divisions,()=>{pair[which].lastSide='left';if(a.link)a.right=a.left})+pick(a,'right','Right',divisions,()=>{pair[which].lastSide='right';if(a.link)a.left=a.right})+common(a)+'</div>';
 const mediaButtons=mediaNames.map((name,i)=>{
  const id=bind(el=>el.onclick=()=>{b.medium=100*i;change();editor();$(id).focus({preventScroll:true})});
  return '<button aria-pressed="'+(b.medium===100*i)+'" id="'+id+'">'+name+'</button>';
 }).join('');
 const syncMedia=()=>root.querySelectorAll('.options button').forEach((el,i)=>pressed(el,b.medium===i*100));
 $('quickB').innerHTML='<div class="quickhead"><b><i>B</i>Heads</b>'+toggle(b,'on')+'</div><div class="controls">'+
 pick(b,'time','Time',divisions)+pick(b,'spacing','Spacing',[...Object.keys(spaces),'Free'])+common(b)+'</div><div class="medium">'+slider(b,'medium','Media',0,200,mediumLabel,1,syncMedia)+'<div class="options">'+mediaButtons+'</div></div>';
 $('quickA').insertAdjacentHTML('beforeend',slider(a,'cross','Crossfeed',0,100,percent));
 pressed($('moreA'),focusKey==='a');pressed($('moreB'),focusKey==='b');
 const pitch=(s,k,title)=>slider(s,k,title,-12,12,semis);
 if(focusKey==='a'){
  $('detail').innerHTML='<div class="grid">'+pitch(a,'pL','Pitch L')+pitch(a,'pR','Pitch R')+pick(a,'mode','Repeats',['Fixed','Cascade','Alternate'])+
    slider(a,'width','Width')+slider(a,'tone','Tone')+slider(a,'duck','Duck')+
    slider(a,'depth','Depth')+slider(a,'rate','Rate',.1,5,v=>v.toFixed(1)+' Hz',.1)+slider(a,'phase','Phase',0,180,v=>v+'°')+'</div>';
 }else{
  let html='<div class="heads">';
  b.heads.forEach((h,i)=>{
   
   const position={pos:b.spacing==='Free'?h.pos:Math.round(1000*ratio(h,i,b))/10};
   const detach=()=>{if(b.spacing!=='Free'){b.heads.forEach((v,j)=>{v.pos=Math.round(1000*ratio(v,j,b))/10});b.spacing='Free';$('quickB').querySelectorAll('select')[1].value='Free'}h.pos=position.pos};
   html+='<div class="stack" style="--pig:'+C[i]+'"><div class="line head"><span>'+(i+1)+'</span>'+toggle(h,'play','Play')+toggle(h,'feed','Feed')+'</div>'+
    slider(position,'pos','Position',1,100,v=>v+'%',.1,detach)+'<div class="'+(h.play?'':'muted')+'">'+slider(h,'gain','Level')+
    slider(h,'pan','Pan',-100,100,v=>v?(v<0?'L ':'R ')+Math.abs(v):'C')+pitch(h,'pitch','Pitch')+toggle(h,'rev','Reverse')+'</div></div>';
  });
  $('detail').innerHTML=html+'</div><div class="grid colours b">'+slider(b,'width','Width')+slider(b,'tone','Tone')+slider(b,'drive','Drive')+slider(b,'age','Age')+slider(b,'wow','Wow')+slider(b,'flutter','Flutter')+'</div>';
 }
 links.forEach((fn,i)=>fn($('ctl'+(i+1))));
 for(const d of ['left','right','time'])$('ms'+d).textContent=Math.round(60000*divs[d==='time'?b.time:a[d]]/bpm)+' ms';
}
arrow();editor();draw();
let timer;
function resize(){clearTimeout(timer);timer=setTimeout(()=>{if(!closed)draw()},0)}
const observer=new ResizeObserver(resize);
observer.observe($('aPlot').parentElement);observer.observe($('bPlot').parentElement);
let audio=null,mixBus,worker=null,workerTried=false,looping=false,task=0,next=0,generation=0,traceStart=-5,traceFrame=0;
const pending=new Map(),voices=new Set();
function trace(){
 const t=audio.currentTime-traceStart;
 for(const key of ['a','b']){
  const el=$(key+'Trace'),{left,right}=coords[key];
  el.style.display=t>=0&&t<3?'block':'none';
  el.style.transform='translateX('+(left+(right-left)*t/3)+'px)';
 }
 if(t<3)traceFrame=requestAnimationFrame(trace);
}
function playStrike(out,when){
 const buffer=audio.createBuffer(2,out[0].length,rate);
 out.forEach((f,i)=>buffer.getChannelData(i).set(f));
 const source=audio.createBufferSource();source.buffer=buffer;source.connect(mixBus);
 voices.add(source);source.onended=()=>{voices.delete(source);source.disconnect()};
 const start=Math.max(audio.currentTime,when);
 source.start(start);
 setTimeout(()=>{
  if(!voices.has(source)||start<traceStart)return;
  traceStart=start;cancelAnimationFrame(traceFrame);trace();
 },Math.max(0,(start-audio.currentTime)*1000));
}
let serial=0;
function audition(snapshot,when){
 if(!workerTried){
  workerTried=true;
  try{
   const body=voiceSource.split('// module exports')[0]+'\nself.onmessage=e=>{const [id,p]=e.data,v=render(p);self.postMessage([id,v],[v[0].buffer,v[1].buffer])}';
   const url=URL.createObjectURL(new Blob([body],{type:'text/javascript'}));
   worker=new Worker(url);URL.revokeObjectURL(url);
   worker.onmessage=e=>{
    const [id,out]=e.data,j=pending.get(id);pending.delete(id);
    if(j)playStrike(out,j.when);
   };
   worker.onerror=e=>{
    e.preventDefault();worker.terminate();worker=null;
    for(const j of pending.values())playStrike(render(j.snapshot),j.when);
    pending.clear();
   };
  }catch{worker=null}
 }
 if(!worker){playStrike(render(snapshot),when);return}
 const id=++serial;pending.set(id,{snapshot,when});worker.postMessage([id,snapshot]);
}
function loopTick(){
 if(!looping)return;
 next=Math.max(audio.currentTime,next);
 audition(plan,next);next+=plan.beat*2;
 task=setTimeout(loopTick,Math.max(45,(next-audio.currentTime-.11)*1000));
}
function setLoop(on){
 looping=on;clearTimeout(task);pressed($('loop'),on);
 $('loop').textContent=on?'↻  Stop loop':'↻ Loop';
}
async function listen(loop){
 const gen=generation;
 try{
  if(!audio){
   audio=new (window.AudioContext||window.webkitAudioContext)();
   mixBus=audio.createGain();mixBus.gain.value=.78;
   const limit=audio.createDynamicsCompressor();limit.threshold.value=-6;limit.knee.value=4;limit.ratio.value=12;
   limit.attack.value=.002;limit.release.value=.12;mixBus.connect(limit);limit.connect(audio.destination);
  }
  if(audio.state!=='running')await audio.resume();
  if(closed||gen!==generation)return;
  $('error').textContent='';
  if(loop){setLoop(true);next=audio.currentTime+.11;loopTick()}
  else audition(plan,audio.currentTime);
 }catch{$('error').textContent='Audio unavailable. Open this file in a browser and tap Strike.';setLoop(false)}
}
$('strike').onclick=()=>listen(false);
$('loop').onclick=()=>looping?setLoop(false):listen(true);
$('stop').onclick=()=>{
 generation++;setLoop(false);pending.clear();
 if(!audio)return;
 const now=audio.currentTime;mixBus.gain.cancelScheduledValues(now);
 mixBus.gain.setTargetAtTime(0,now,.004);
 for(const source of voices)source.stop(now+.024);
 mixBus.gain.setValueAtTime(.78,now+.03);
 voices.clear();traceStart=-5;cancelAnimationFrame(traceFrame);trace();
};

return {
 library(names,load){
  savedNames=names;loadSaved=load;
  syncSlot(0);syncSlot(1);
 },
 sync(doc,tempoBpm,legacy){
  $('legacy').hidden=!legacy;
  if(bpm!==tempoBpm){bpm=tempoBpm;$('tempo').value=+bpm.toFixed(2);draw()}
  const current=value();
  if(JSON.stringify(doc)===JSON.stringify(current))return;
  journey(false);
  const changed=JSON.stringify(doc.pair)!==JSON.stringify(current.pair);
  if(changed){requests[0]++;requests[1]++;pair.splice(0,2,...copy(doc.pair));original.splice(0,2,...copy(doc.pair));syncSlot(0);syncSlot(1);editor()}
  mixer=doc.mixer?copy(doc.mixer):undefined;graphPowerInGraph=doc.graphPowerInGraph===true;pos=doc.pos;dir=doc.dir;$('policy').value=doc.policy;$('duration').value=String(doc.duration);arrow();draw();
 },
 dispose(){
  closed=true;journey(false);observer.disconnect();clearTimeout(timer);
  $('stop').onclick();worker?.terminate();audio?.close().catch(()=>{});
  root.replaceChildren();
 }
};
}
