const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(v,h)), mix=(a,b,t)=>a+(b-a)*t;
const divs={'1/32':.125,'1/16t':1/6,'1/16':.25,'1/16d':.375,'1/8t':1/3,'1/8':.5,'1/4t':2/3,'1/8d':.75,'1/4':1,'1/4d':1.5,'1/2':2,'1/2d':3,'1/1':4};
const spaces={Even:[.25,.5,.75,1],Triplet:[1/6,1/3,2/3,1],Dotted:[.1875,.375,.75,1],Golden:[.2360679,.381966,.618034,1],Silver:[.3535534,.5,.7071068,1]};
const pigments=['clay','moss','gold','blue'],mediaNames=['Digital','Tape','Drum'];
function make(a,b,heads){
 return {a:{on:true,left:'1/8d',right:'1/4',link:false,feedback:38,level:58,cross:0,width:100,tone:74,duck:0,depth:0,rate:.6,phase:90,pL:0,pR:0,mode:'Fixed',...a},
 b:{on:true,time:'1/4',spacing:'Even',medium:0,feedback:38,level:53,width:90,tone:78,drive:28,age:32,wow:15,flutter:9,...b,
 heads:heads.map(([play,feed,gain,pan,pitch=0,rev=false],i)=>({play:!!play,feed:!!feed,gain,pan,pitch,rev,pos:25*(i+1)}))}};
}
const bank={
 'First frost':make({pR:7},{},[[1,0,65,-60],[0,0,46,43],[0,0,62,-20],[1,1,86,22]]),
 'Pine shadows':make({left:'1/4',right:'1/2',cross:77,feedback:61,level:51,tone:49,pL:-12,pR:12,depth:9,duck:24},
 {medium:100,spacing:'Triplet',time:'1/2',level:60,feedback:56,age:56,wow:41,drive:46},[[0,0,62,-50],[1,0,63,61,7],[1,1,57,-46,-12],[1,1,81,3]]),
 'After rain':make({left:'1/8',right:'1/8d',pL:5,pR:-7,mode:'Alternate',tone:62,cross:40},
 {medium:200,time:'1/4d',spacing:'Golden',age:46,wow:32,feedback:50},[[1,0,53,-31,7],[1,1,73,53,0],[1,0,63,-74,12,true],[1,0,56,22,-12]]),
 'Thin ice':make({left:'1/8',right:'1/4',feedback:50,cross:14,pL:2,pR:8,mode:'Cascade',depth:5},{on:false},[[0,0,65,-60],[0,0,44,55],[0,0,74,-30],[1,1,90,0]]),
 'Tape study':make({on:false},{medium:100,feedback:58,wow:55,flutter:23,drive:57,age:40},[[1,0,63,-52],[1,0,51,32],[1,0,66,-13],[1,1,94,12]]),
 'One echo':make({left:'1/4',right:'1/4',link:true,feedback:28},{on:false},[[0,0,65,-60],[0,0,44,55],[0,0,74,-30],[1,1,90,0]])
};
const copy=o=>JSON.parse(JSON.stringify(o));
const presetNames=Object.keys(bank);
const makeSlot=name=>({name,data:copy(bank[name]),dirty:false});
const semis=p=>Math.abs(p)<.005?'0':(p>0?'+':'−')+Number(Math.abs(p).toFixed(1));
function mediumLabel(v){
 const n=Math.round(v);
 if(n%100===0)return mediaNames[n/100];
 const k=n<100?0:1;
 return mediaNames[k]+' '+(100-n%100)+' · '+mediaNames[k+1]+' '+(n%100);
}
function ratio(h,i,b){return b.spacing==='Free'?h.pos*.01:spaces[b.spacing][i]}
function atPitch(s,ch,n){
 const p=ch===0?s.pL:s.pR;
 if(s.mode==='Alternate'&&n%2===1)return 0;
 return s.mode==='Cascade'?clamp(p*(n+1),-24,24):p;
}
// A pair of endpoint reads keeps the two clocks intact. Only Glide invents intermediate pitches.
function viaDry(a,b,policy){return policy==="Handoff"||(policy==="Auto"&&[1,2,6,10,11].includes(Math.abs(b-a)%12))}
function pitchPair(a,b,t,policy){
 if(t<=0||a===b)return [[a,1]];
 if(t>=1)return [[b,1]];
 if(policy==='Glide')return [[mix(a,b,t),1]];
 if(!viaDry(a,b,policy))return [[a,1-t],[b,t]];
 return t<.5?[[a,1-2*t],[0,2*t]]:[[0,2-2*t],[b,2*t-1]];
}
const eps=1e-8;
function settings(u,v,t,keys){
 const gain=mix(+u.on,+v.on,t);
 if(!u.on&&v.on)u=v;
 if(!v.on&&u.on)v=u;
 const out={u,v,t,gain};
 for(const k of keys)out[k]=mix(u[k],v[k],t);
 out.level*=gain;
 return out;
}
function branches(u,v,t){
 if(u===v||t<=0)return [[0,1]];
 if(t>=1)return [[1,1]];
 return [[0,1-t],[1,t]];
}
function add(a,key,value){a.set(key,(a.get(key)||0)+value)}
function merge(events){
 const sums=new Map();
 for(const e of events){
  if(e.l+e.r<=0)continue;
  const key=[Math.round(e.time*1e6),e.id,e.pitch,+e.rev,e.n].join('/');
  const prev=sums.get(key);
  if(prev){prev.l+=e.l;prev.r+=e.r}else sums.set(key,e);
 }
 return [...sums.values()].filter(e=>e.l+e.r>=.0002).sort((a,b)=>a.time-b.time);
}
function projectedMixer(model,u,v,t,override){
 const level=override?.level??(model.gain>0?model.level:mix(u.level,v.level,t));
 model.returnLevel=level;
 if(override?.on!==undefined)model.gain=+override.on;
 model.level=model.gain>0?level:0;
 return model;
}
function stereo(u,v,t,beat,policy,override){
 const a=projectedMixer(settings(u,v,t,['feedback','level','cross','width','tone','duck','depth','rate','phase']),u,v,t,override);
 u=a.u;v=a.v;
 const list=[],f=a.feedback*.01,c=a.cross*.01,w=a.width*.01;
 const du=[u.left,u.right],dv=[v.left,v.right];
 const positions=branches(du.join(),dv.join(),t);
 a.clocks=positions.map(([k,g])=>({notes:k?dv:du,g}));
 if(a.level>eps)for(const [k,vol] of positions){
  const [L,R]=(k?dv:du).map(d=>beat*divs[d]);
  // Count visits to each side. Paths with the same counts and exit channel coincide.
  let q=new Map([[2,1],[1,1]]);
  for(let n=0;n<28&&q.size;n++){
   const next=new Map();
   for(const [key,weight] of q){
    const ch=key%2,nl=key>>1,time=nl*L+(n+1-nl)*R;
    if(time>7.72||weight<.002)continue;
    const gain=weight*vol*a.level*.01;
    const same=(1+w)*.5,other=1-same;
    const p0=atPitch(u,ch,n),p1=atPitch(v,ch,n);
    let voices=pitchPair(p0,p1,t,policy);
    // Keep distinct pitched feedback families paired with their own rhythms.
    if(positions.length===2&&voices.length===2&&!viaDry(p0,p1,policy))
     voices=[[k?p1:p0,1]];
    for(const [pitch,g] of voices)list.push({time,n,id:ch?3:0,pitch,rev:false,l:gain*g*(ch?other:same),r:gain*g*(ch?same:other)});
    add(next,(nl+1)*2,weight*f*(ch?c:1-c));
    add(next,nl*2+1,weight*f*(ch?1-c:c));
   }
   q=next;
  }
 }
 a.events=merge(list);
 return a;
}
function heads(u,v,t,beat,policy,override){
 const b=projectedMixer(settings(u,v,t,['medium','feedback','level','width','tone','drive','age','wow','flutter']),u,v,t,override);
 u=b.u;v=b.v;
 const list=[],f=b.feedback*.01;
 const mask=(s)=>s.heads.map(h=>+h.feed);
 const normalize=arr=>{const sum=Math.max(1,arr.reduce((a,b)=>a+b,0));return arr.map(v=>v/sum)};
 const fu=normalize(mask(u)),fv=normalize(mask(v));
 const feedback=fu.map((g,i)=>mix(g,fv[i],t));
 const info=u.heads.map((first,i)=>{
  const last=v.heads[i],p=first.play?first:last,q=last.play?last:first;
  const time0=beat*divs[u.time]*ratio(first,i,u),time1=beat*divs[v.time]*ratio(last,i,v);
  const times=[first.play?time0:time1,last.play?time1:time0];
  const feedTimes=[first.feed?time0:time1,last.feed?time1:time0];
  return {i,p,q,times,feedTimes,gain:mix(+first.play*first.gain,+last.play*last.gain,t)/100,
   pan:mix(p.pan,q.pan,t)*b.width/10000,feed:feedback[i],
   marks:branches(times[0],times[1],t).map(([k,g])=>({time:times[k],g})),
   feeds:branches(feedTimes[0],feedTimes[1],t).map(([k,g])=>({time:feedTimes[k],g}))};
 });
 b.heads=info;
 // Two bounded feedback patterns. No feedback from one clock enters the other.
 for(const [k,slice] of branches(u,v,t)){
  let q=new Map([[0,1]]);
  for(let n=0;n<26&&q.size&&b.level>eps;n++){
   const next=new Map();
   for(const [stamp,amp] of q){
    const base=stamp/1e6;
    for(const h of info){
     const time=base+h.times[k],loop=base+h.feedTimes[k];
     if(loop<=7.72&&amp*f*h.feed>.0008)add(next,Math.round(loop*1e6),amp*f*h.feed);
     if(time>7.72||h.gain===0)continue;
     const gain=slice*amp*h.gain*b.level*.01;
     const {p,q:dest}=h;
     let voices=pitchPair(p.pitch,dest.pitch,t,policy);
     if(h.times[0]!==h.times[1]&&voices.length===2&&!viaDry(p.pitch,dest.pitch,policy))
      voices=[[k?dest.pitch:p.pitch,1]];
     for(const [pitch,weight] of voices){
      const pan=h.pan,g=gain*weight;
      list.push({time,n,id:h.i,pitch,rev:k?dest.rev:p.rev,l:g*Math.sqrt((1-pan)/2),r:g*Math.sqrt((1+pan)/2)});
     }
    }
   }
   q=next.size>48?new Map([...next].sort((a,b)=>b[1]-a[1]).slice(0,48)):next;
  }
 }
 b.events=merge(list);return b;
}
// Journey only supplies position. No timer, direction, or playback mode enters the sound model.
function resolve(pair,position,bpm,policy,mixer){
 const t=clamp(position),beat=60/bpm,[u,v]=pair.map(x=>x.data);
 return {t,beat,a:stereo(u.a,v.a,t,beat,policy,mixer?.a),b:heads(u.b,v.b,t,beat,policy,mixer?.b)};
}

// Presets contain only authored controls. Never persist sample buffers,
// timers, routes or live source levels. Keep both editable endpoints.
const policies=['Auto','Blend','Handoff','Glide'];
const delays=['Even','Triplet','Dotted','Golden','Silver','Free'];
const limits={pL:[-12,12],pR:[-12,12],pitch:[-12,12],pan:[-100,100],phase:[0,180],feedback:[0,85],rate:[.1,5],medium:[0,200],pos:[1,100]};
function validTemplate(template,value){
 return !!value && Object.keys(template).every(key=>{
  const v=value[key], ref=template[key];
  if(key==='heads')return Array.isArray(v)&&v.length===4&&v.every(h=>validTemplate(ref[0],h));
  if(typeof ref==='boolean')return typeof v==='boolean';
  if(typeof ref==='string'){
   if(key==='spacing')return delays.includes(v);
   if(key==='mode')return ['Fixed','Alternate','Cascade'].includes(v);
   return typeof v==='string' && Object.hasOwn(divs,v);
  }
  const [lo,hi]=limits[key]||[0,100];
  return Number.isFinite(v)&&v>=lo&&v<=hi;
 });
}
function readDelay(value){
 if(typeof value!=='string'||value.length>16384)return null;
 try{
  const v=JSON.parse(value);
  if(!v||v.version!==1||!Number.isFinite(v.pos)||v.pos<0||v.pos>1||!policies.includes(v.policy)||
    ![6,12,24,60,120].includes(v.duration)||![1,-1].includes(v.dir)||!Array.isArray(v.pair)||v.pair.length!==2)return null;
  if(v.mixer!=null){
   if(!v.mixer||typeof v.mixer!=='object'||Array.isArray(v.mixer))return null;
   for(const k of Object.keys(v.mixer)){
    const c=v.mixer[k];if(!['a','b'].includes(k)||!c||typeof c!=='object'||Array.isArray(c)||
      Object.keys(c).some(x=>!['on','level'].includes(x))||
      ('on' in c&&typeof c.on!=='boolean')||('level' in c&&(!Number.isFinite(c.level)||c.level<0||c.level>100)))return null;
   }
  }
  if(v.graphPowerInGraph!=null&&v.graphPowerInGraph!==true)return null;
  for(const slot of v.pair){
   if(!slot||(slot.lastSide!=null&&!['left','right'].includes(slot.lastSide))||typeof slot.name!=='string'||slot.name.length>96||!slot.data||
    !validTemplate(bank['First frost'].a,slot.data.a)||!validTemplate(bank['First frost'].b,slot.data.b))return null;
  }
  return v;
 }catch{return null}
}
// The shared Patch mixer owns its live level and power. At a local endpoint
// a Patch edit changes that endpoint; at an intermediate position keep both
// authored endpoints intact and store a live mixer override until the next
// deliberate local position or mixer edit. No ordinary sound edit can clear it.
function delayMixer(doc,key){
 const [x,y]=doc.pair.map(e=>e.data[key]), r=settings(x,y,doc.pos,['level']);
 const override=doc.mixer?.[key];
 const level=override?.level??(r.gain>0?r.level:mix(x.level,y.level,doc.pos));
 return {on:override?.on??(r.gain>0),level,gain:override?.on===undefined?r.gain:+override.on};
}
function reconcileDelayMixer(s,doc){
 let next=doc;
 for(const [name,onKey,levelKey] of [['a','delayAEnabled','delayAMix'],['b','granularDelayEnabled','granularDelayMix']]){
  const expected=delayMixer(doc,name),rawOn=s[onKey],rawLevel=s[levelKey];
  const onChanged=typeof rawOn==='boolean'&&rawOn!==expected.on;
  const levelChanged=Number.isFinite(rawLevel)&&Math.abs(rawLevel*100-expected.level)>1e-6;
  if(!onChanged&&!levelChanged)continue;
  if(next===doc)next=copy(doc);
  if(next.pos===0||next.pos===1){
   const side=next.pair[next.pos],target=side.data[name];
   if(onChanged)target.on=rawOn;
   if(levelChanged)target.level=clamp(rawLevel*100,0,100);
   side.dirty=true;
   if(next.mixer){delete next.mixer[name];if(!Object.keys(next.mixer).length)delete next.mixer;}
  }else{
   next.mixer??={};next.mixer[name]={...next.mixer[name],...(onChanged?{on:rawOn}:{}),...(levelChanged?{level:clamp(rawLevel*100,0,100)}:{})};
  }
 }
 return next;
}
function syncDelayMixerState(state){
 const doc=readDelay(state?.delayStudioV1);if(!doc)return state;
 const next=reconcileDelayMixer(state,doc);
 return next===doc?state:{...state,delayStudioV1:JSON.stringify(next)};
}
function delayStudioActivation(state){
 const stored=readDelay(state?.delayStudioV1);if(!stored)return null;
 const doc=reconcileDelayMixer(state,stored);
 return {a:delayMixer(doc,'a').gain,b:delayMixer(doc,'b').gain,graphPowerInGraph:doc.graphPowerInGraph===true};
}
function fromState(s){
 const saved=readDelay(s.delayStudioV1);
 if(saved)return reconcileDelayMixer(s,saved);
 const n=(v,d=0)=>Number.isFinite(v)?v:d;
 const pct=(v,d)=>Math.round(clamp(n(v,d))*100);
 const note=v=>Object.hasOwn(divs,v)?v:'1/4';
 const drums=s.drumDelayEnabled;
 const a={on:s.delayAEnabled!==false,left:note(s.drumDelayNoteL),right:note(s.drumDelayNoteR),cross:s.delayAPingPong?100:0,
  width:pct(s.delayAWidth,1),duck:pct(s.delayADuck),depth:pct(s.delayAModDepth),rate:clamp(.05+n(s.delayAModRate)*4.95,.1,5),
  feedback:Math.min(85,pct(drums?s.drumDelayFeedback:s.delayAFeedback,.4)),level:pct(drums?s.drumDelayMix:s.delayAMix,.35),
  tone:pct(drums?(500*32**n(s.drumDelayFilter,.5)-200)/11800:(n(s.delayAFilter,2000)-200)/11800)};
 const tape=s.delayBAlgorithm==='tapeHeads';
 const b={on:!!s.granularDelayEnabled,time:note(s.granularDelayTime),level:pct(s.granularDelayMix,1),
  feedback:Math.min(85,pct(s.granularDelayRepeats,.3)),tone:pct(s.granularDelayFilter,.5),width:pct(s.delayBSpread,.5),
  medium:tape?100:0,wow:pct(s.granularDelayVibrato),spacing:delays.find(x=>x.toLowerCase()===s.delayBTapeSpacing)||'Even'};
 const data=make(a,b,[1,2,3,4].map(i=>{
  const key='delayBTapeHead'+i;
  return [tape?s[key+'Enabled']!==false:i===4,i===4,pct(s[key+'Level'],1),Math.round(200*clamp(n(s[key+'Pan'],.5))-100)];
 }));
 return {version:1,pair:[{name:'Current',dirty:false,data},makeSlot('Pine shadows')],pos:0,policy:'Auto',dir:1,duration:12};
}
// The existing product graph owns returns and Patch sends. Mirror its
// established scalars so mutes, transport and automation remain effective.
function applyDelay(state,doc){
 const t=doc.pos,[x,y]=doc.pair.map(e=>e.data);
 const a=settings(x.a,y.a,t,['feedback','level','width','tone','duck','depth','rate','cross']);
 const b=settings(x.b,y.b,t,['feedback','level','width','tone','wow']);
 const aa=t<.5?a.u:a.v,bb=t<.5?b.u:b.v;
 const am=delayMixer(doc,'a'),bm=delayMixer(doc,'b');
 const hz=200+118*a.tone;
 const next={...state,delayStudioV1:JSON.stringify(doc),delayBGranularLinked:false,
  delayAEnabled:am.on,drumDelayNoteL:aa.left,drumDelayNoteR:aa.right,delayAFeedback:a.feedback/100,
  delayAMix:am.level/100,delayAFilter:hz,delayAWidth:a.width/100,delayADuck:a.duck/100,
  delayAPingPong:a.cross>=50,delayAModDepth:a.depth/100,delayAModRate:clamp((a.rate-.05)/4.95),
  granularDelayEnabled:bm.on,granularDelayMix:bm.level/100,granularDelayTime:bb.time,
  granularDelayRepeats:b.feedback/100,granularDelayFilter:b.tone/100,granularDelayVibrato:b.wow/100,
  delayBAlgorithm:'tapeHeads',delayBSpread:b.width/100,
  delayBTapeSpacing:['Even','Triplet','Golden','Silver'].includes(bb.spacing)?bb.spacing.toLowerCase():'even'};
 if(state.drumDelayEnabled)Object.assign(next,{drumDelayMix:am.level/100,drumDelayFeedback:a.feedback/100,drumDelayFilter:clamp(Math.log(hz/500)/Math.log(32))});
 bb.heads.forEach((h,i)=>{
  const key='delayBTapeHead'+(i+1);
  next[key+'Enabled']=h.play;next[key+'Level']=h.gain/100;next[key+'Pan']=(h.pan+100)/200;
 });
 return next;
}
function audible(doc){
 if(doc.pos===0||doc.pos===1){
  const slot=copy(doc.pair[doc.pos]);
  for(const k of ['a','b']){const m=delayMixer(doc,k);slot.data[k].on=m.on;slot.data[k].level=m.level;}
  return slot;
 }
 const [x,y]=doc.pair.map(s=>s.data),t=doc.pos;
 const blend=(u,v)=>{
  const base={...(t<.5?u:v)};
  for(const k of Object.keys(base))if(typeof base[k]==='number')base[k]=mix(u[k],v[k],t);
  return base;
 };
 const a=blend(x.a,y.a),b=blend(x.b,y.b);
 for(const [k,target] of [['a',a],['b',b]]){const m=delayMixer(doc,k);target.on=m.on;target.level=m.level;}
 for(const key of ['pL','pR'])if(doc.policy!=='Glide')a[key]=(t<.5?x:y).a[key];
 b.heads=x.b.heads.map((h,i)=>{
  const other=y.b.heads[i],z=blend(h,other);
  z.play=h.play||other.play;z.gain=mix(h.play?h.gain:0,other.play?other.gain:0,t);
  if(doc.policy!=='Glide')z.pitch=(t<.5?h:other).pitch;
  return z;
 });
 return {name:'Blend',dirty:false,data:{a,b}};
}
function morphDelay(state,left,right,t){
 if(!left.delayStudioV1&&!right.delayStudioV1)return state;
 const x=fromState(left),y=fromState(right);
 if(JSON.stringify(x)===JSON.stringify(y))return {...state,delayStudioV1:JSON.stringify({...x,graphPowerInGraph:true})};
 if(JSON.stringify(x.pair)===JSON.stringify(y.pair)&&x.policy===y.policy&&JSON.stringify(x.mixer)===JSON.stringify(y.mixer)){
  return applyDelay(state,{...x,pos:mix(x.pos,y.pos,t),graphPowerInGraph:true});
 }
 const pair=[audible(x),audible(y)].map((s,i)=>({...s,name:'Scene '+(i+1)}));
 return applyDelay(state,{version:1,pair,pos:t,policy:x.policy===y.policy?x.policy:'Auto',duration:x.duration,dir:1,graphPowerInGraph:true});
}
function controlFrame(doc,bpm){
 const {pair,pos:t,policy}=doc;
 const [x,y]=pair.map(z=>z.data);
 const ms=note=>clamp(60000*divs[note]/clamp(bpm,1,400),10,5000);
 const a=settings(x.a,y.a,t,['cross','phase']),b=settings(x.b,y.b,t,['medium','drive','age','wow','flutter','width']);
 const values=new Float32Array(80);
 values.set([1,t,a.cross/100,a.phase*Math.PI/180,b.medium/100,b.drive/100,b.age/100,b.wow/100,b.flutter/100,1]);
 const pitch=(lo,hi,k)=>{
  const hand=lo!==hi&&viaDry(lo,hi,policy);
  const semis=policy==='Glide'?mix(lo,hi,t):k?hi:lo;
  const amount=hand?(k?Math.max(0,2*t-1)/Math.max(t,1e-8):Math.max(0,1-2*t)/Math.max(1-t,1e-8)):1;
  return [2**(semis/12),amount];
 };
 for(let k=0;k<2;k++){
  const u=k?a.v:a.u,v=k?b.v:b.u,base=16+k*32;
  const L=pitch(a.u.pL,a.v.pL,k),R=pitch(a.u.pR,a.v.pR,k);
  values.set([ms(u.left),ms(u.right),L[0],R[0],['Fixed','Cascade','Alternate'].indexOf(u.mode),L[1],R[1]],base);
  const count=Math.max(1,v.heads.filter(h=>h.feed).length);
  v.heads.forEach((h,i)=>{
   const start=b.u.heads[i],end=b.v.heads[i];
   const p=start.play?start:end,q=end.play?end:start;
   const [speed,amount]=pitch(p.pitch,q.pitch,k);
   const pan=mix(p.pan,q.pan,t)*b.width/10000,gain=h.play?h.gain/100:0;
   values.set([ms(v.time)*ratio(h,i,v),h.rev?-speed:speed,gain*Math.sqrt((1-pan)/2),gain*Math.sqrt((1+pan)/2),h.feed?1/count:0,amount],base+8+6*i);
  });
 }
 return values;
}
export {divs,spaces,pigments,mediaNames,bank,copy,presetNames,makeSlot,semis,mediumLabel,ratio,resolve,clamp,fromState,applyDelay,morphDelay,controlFrame,readDelay,delayMixer,delayStudioActivation,syncDelayMixerState};
