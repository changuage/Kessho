/** Exact authoring geometry derived from the actual Character tank. No synthetic reflection or live audio claim. */
import { inverseArrival } from './inverseArrival';
export type TraceTargets={character:number;warp?:number;timeMs?:number;blend?:number;size:number;decay:number;distance:number;bloom:number;tone:number;motion:number;pre:number;density:number;bass:number;width:number;rate:number;trail:number;treble:number;ret:number};
// Each mark is one defined control target, never a speculative reflected event.
// Engine coefficients follow CharacterTank/InverseExciter/CharacterSpace.
// This explains authoring targets, not a measured impulse response.
export function reverbTargetTrace(v: TraceTargets,compact=false,focus='character'): {svg:string;detail:string} {
 const W=compact?460:1000,H=compact?454:288,ink='currentColor',sub='currentColor',rust='#bf5d3d',blue='#507a90',ochre='#a97638',violet='#825269';
 const f=(n:number,d=1)=>Number(n.toFixed(d)),cl=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n)),lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
 const c=Math.min(100,v.character),n=Math.max(0,(v.character-100)/50),curve=(a:number,b:number,d:number)=>c<=50?lerp(a,b,c/50):lerp(b,d,(c-50)/50),size=.58+.42*v.size/92,dist=v.distance/100,den=v.density/100,motion=v.motion/100;
 const tones=[v.decay*v.bass,v.decay,v.decay*v.treble];
 const taps=[0,1,2,3].map(i=>size*curve([8,13,22,31][i]!,[9,29,53,79][i]!,[28,32,35,40][i]!));
 const base=Array.from({length:8},(_,i)=>lerp(curve([19,29,43,59,71,89,101,127][i]!,[38,51,67,86,109,137,161,199][i]!,[28.1042,31.8958,34.7708,39.7292,111.9687,197.2188,263.8437,353.7813][i]!),[39,63,101,154,203,273,339,400][i]!,n));
 const warp=v.warp??65,last=base[7]!,scale=(v.timeMs??last*size)/last;
 const tank=base.map(ms=>scale*(warp<=65?lerp(last,ms,warp/65):ms*lerp(1,ms/last,(warp-65)/70)));
 const forward=Math.max(0,v.bloom/100),orbit=Math.max(0,(c-50)/50),forwardShape=(forward-curve(.30,.18,.86))*Math.min(1,forward/.10)*(1-orbit);
 const distanceTime=size*(18+75*dist),distanceBlend=dist*dist*curve(.95,.8,.2),earlyGain=(1-n)*curve(.18,.21,.035)*(1-.75*dist)*(.35+.65*den)*(1+.60*forwardShape),diffusion=lerp(cl(curve(.53,.55,.72)*(.5+.5*den)*(1-.28*forwardShape),0,.85),.95*(.5+.5*den),n);
 const inverse=v.blend!==undefined?v.blend/100:cl(.5-v.bloom/20,0,1);
 const arrival=inverseArrival(v.bloom,v.size,v.trail,v.pre);
 const front=(1-n)*curve(0,0,.396)*(1-.85*dist)*(.4+.7*forward)+curve(.06,.018,0)*(1-.85*dist)*Math.max(0,(forward-.55)/.45);
 const depth=.54*motion,rateRange=[.29*v.rate/.53,.78*v.rate/.53],lowMix=cl(.65+v.tone*.003,.3,1),highMix=cl(.7+v.tone*.003,.35,1);
 let s=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">`;
 const ln=(x1:number,y1:number,x2:number,y2:number,col=ink,op=1,sw=1,dash='')=>`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${col}" opacity="${f(op,3)}" stroke-width="${sw}" stroke-linecap="round"${dash?' stroke-dasharray="'+dash+'"':''}/>`;
 const tx=(x:number,y:number,t:string,col=sub,sz=12,anchor='start')=>`<text x="${f(x)}" y="${f(y)}" fill="${col}" font-size="${sz}" text-anchor="${anchor}">${t}</text>`;
 const path=(d:string,col:string,op=1,sw=1.2)=>`<path d="${d}" stroke="${col}" stroke-width="${sw}" opacity="${f(op,3)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
 const rect=(x:number,y:number,w:number,h:number,col:string,op=1)=>`<path d="M${f(x)} ${f(y+1)} L${f(x+w)} ${f(y)} L${f(x+w-.5)} ${f(y+h)} L${f(x+.5)} ${f(y+h-.4)} Z" fill="${col}" opacity="${f(op,3)}"/>`;
 // Reflection and tank timing. Scale is fixed, so a change of Size really moves them.
 const L=compact?22:25,R=compact?438:470,reach=tank[7]!>425?1000:400,ex=(t:number)=>L+(R-L)*t/(reach+30);
 const earlyY=49,tankY=133,entryY=24;
 s+=tx(L,15,'Entrance',ink,13);
 // Pre-delay is a literal horizontal span. The source's sole cut-paper marker is
 // an input reference, not a decorative particle. The stem ends at predelay.
 s+=rect(L-3,entryY-4,6,8,rust);
 s+=ln(L,entryY,ex(v.pre),entryY,ink,.86,1.4);
 s+=ln(ex(v.pre),entryY-4,ex(v.pre),earlyY,ink,.55,1);
 s+=tx(Math.max(L+10,ex(v.pre)+7),entryY+3,'Pre '+f(v.pre,1)+' ms',sub,11);
 // Four stems are exactly four early tap positions; their heights encode the
 // relative pick-up gain, intentionally not a promise of complete wet onset.
 s+=ln(L,earlyY,R,earlyY,ink,.18);
 const weights=[.48,.34,.2,.12];
 for(let i=0;i<4;i++){const xx=ex(v.pre+taps[i]!),a=earlyGain*weights[i]!,h=4+30*a/.12;
  s+=ln(xx,earlyY,xx,earlyY-h,rust,focus==='density'||focus==='distance'?1:.86,focus==='density'?2.7:1.75);
  s+=rect(xx-1.6,earlyY-h-3,3.2,3,rust,.82);
 }
 s+=tx(R,earlyY-5,'4 reflection taps',sub,11,'end');
 if(front*(1-inverse)>0){const xx=ex(v.pre);s+=ln(xx,earlyY,xx,earlyY-32*front*(1-inverse)/.396,violet,.95,2.4);}
 // Distant injection branch indicates the actual delayed-input blend. No arbitrary
 // reflected nodes; one line with thickness precisely proportional to its gain.
 const dx=ex(v.pre+distanceTime);
 s+=path(`M${f(ex(v.pre))} ${earlyY+4} L${f(dx)} ${earlyY+21} L${f(dx)} ${earlyY+25}`,blue,distanceBlend>0?Math.max(.15,distanceBlend):.15,1+3*distanceBlend);
 s+=tx(Math.min(R-4,dx+8),earlyY+25,'Distant '+f(distanceBlend*100,0)+'%',blue,11,dx>R-105?'end':'start');
 // The eight real feedback delays form an ink branch. Each endpoint's
 // horizontal position is its physical delay; vertical position is the
 // signed stereo-side pickup after Width, zero means common/mid only.
 // This is a topology parameter map, not a series of audible reflections.
 const o=Math.max(0,(c-50)/50),pickupL=[1,1,1,1,-1,-1,-1,-1],pickupR=[1,-1,-1,1,1,-1,-1,1],common=[1,-1,1,-1];
 const vector=tank.map((ms,i)=>{
   const l=lerp(pickupL[i]!,i<4?1.1*common[i]!:1.7*pickupL[i]!,o),r=lerp(pickupR[i]!,i<4?1.1*common[i]!:1.7*pickupR[i]!,o);
   const side=.5*(l-r)*v.width/100,mid=.5*(l+r);
   return {ms,side,mid,amp:Math.sqrt(mid*mid+side*side)};
 });
 s+=tx(L,tankY-47,'Tank spread',ink,12);
 s+=tx(R,tankY-47,'8 delay lines · stereo pickup',sub,11,'end');
 s+=ln(L,tankY,R,tankY,ink,.16,.85);
 s+=tx(R,tankY-30,'Side +',blue,10,'end');s+=tx(R,tankY-3,'Mid',sub,10,'end');s+=tx(R,tankY+31,'Side −',blue,10,'end');
 // The main stem and fork angles have a directly readable meaning just like
 // the sequencer branches. No repeated marks beyond the eight actual endpoints.
 for(let line of vector.slice().sort((a,b)=>a.ms-b.ms)){
   const xx=ex(line.ms),yy=tankY-line.side/1.7*36,col=Math.abs(line.side)>.025?blue:violet;
   const alpha=cl(.14+.70*line.amp/1.7,.15,.86),thickness=.8+1.6*line.amp/1.7;
   if(Math.abs(line.side)<.025)s+=ln(L,tankY,xx,yy,col,alpha,thickness);
   else s+=path(`M${f(L)} ${tankY} Q${f(L+(xx-L)*.48)} ${tankY} ${f(xx)} ${f(yy)}`,col,alpha,thickness);
   // One small cut-paper endpoint per real line, its strength is pickup gain.
   s+=rect(xx-1.6,yy-3,3.2,6,col,cl(.25+.55*line.amp/1.7,.18,.82));
   if(depth>0)s+=ln(ex(line.ms-depth),yy-5,ex(line.ms+depth),yy-5,blue,.8,focus==='motion'?3:1.4);
 }
 const tankAxis=tankY+43;
 s+=ln(L,tankAxis,R,tankAxis,ink,.18);
 for(let t of [0,.25,.5,.75,1].map(f=>f*reach)){const xx=ex(t);s+=ln(xx,tankAxis,xx,tankAxis+4,ink,.35);s+=tx(xx,tankAxis+15,t===reach?reach+' ms':String(t),sub,11,t===0?'start':t===reach?'end':'middle')}
 // Bloom branch: actual fraction of newly admitted input; one bar, exact.
 const B=compact?22:25,BR=compact?438:470,BY=211,BW=BR-B;
 s+=tx(B,BY-8,'Bloom · input direction',ink,12);
 s+=ln(B,BY+3,BR,BY+3,ink,.17,3.5);
 s+=rect(B,BY,BW*(1-inverse),6,rust,.78);
 if(inverse>0)s+=rect(B+BW*(1-inverse),BY,BW*inverse,6,violet,.82);
 s+=tx(B,BY+20,f((1-inverse)*100,0)+'% forward',rust,11);
 s+=tx(BR,BY+20,f(inverse*100,0)+'% inverse',violet,11,'end');
 if(inverse>0){
   const ay=BY+43,ax=(t:number)=>B+(BR-B)*t/2000;
   s+=ln(B,ay,BR,ay,ink,.18,1);
   s+=rect(ax(arrival[0]!),ay-4,ax(arrival[2]!)-ax(arrival[0]!),8,violet,.55);
   s+=ln(ax(arrival[1]!),ay-7,ax(arrival[1]!),ay+6,ink,.92,1.5);
   s+=tx(B,ay-8,'Inverse arrival (estimated)',sub,10);
   s+=tx(BR,ay-8,'50% at '+f(arrival[1]!,0)+' ms',ink,10,'end');
   s+=tx(B,ay+15,'0',sub,10);s+=tx(BR,ay+15,'2 s',sub,10,'end');
   s+=tx((ax(arrival[0]!)+ax(arrival[2]!))*.5,ay+15,'10–90% energy',violet,10,'middle');
 }

 // Band decay targets: a cut-paper silhouette with named edges, not a waveform.
 // The three endpoints are exact authored T60s. Fixed logarithmic axis allows
 // simultaneous short plates and very long spaces without an automatic zoom.
 const A=compact?22:520,Z=compact?438:975,top=compact?328:28,bot=compact?411:178;
 const limit=Math.max(...tones)>30?180:30;
 const X=(t:number)=>A+(Z-A)*Math.log1p(t/.2)/Math.log1p(limit/.2);
 s+=tx(A,top-12,'Decay targets',ink,13);
 s+=tx(Z,top-12,'T60',sub,11,'end');
 s+=tx(A+5,top+11,'0 dB',sub,10);s+=tx(A+5,bot-6,'−60 dB',sub,10);
 s+=ln(A,bot,Z,bot,ink,.24,.85);
 const cols=[ochre,ink,blue],names=['Bass','Mid','Treble'];
 // Shapes are the integrated visual area under each target; endpoint and slope
 // encode exactly the intended T60. A straight-in-dB line becomes logarithmic
 // in time; the same axis is used for every band.
 const priority=[0,1,2].sort((a,b)=>tones[b]!-tones[a]!);
 for(let j of priority){
  const n=40,pts=Array.from({length:n},(_,i):[number,number]=>[X(tones[j]!*i/(n-1)),top+(bot-top)*i/(n-1)]),d='M'+pts.map(([xx,y])=>f(xx)+' '+f(y)).join('L');
  s+=`<path d="${d}L${A} ${bot}Z" fill="${cols[j]!}" opacity="${j===1?.06:.075}"/>`;
  s+=path(d,cols[j]!,focus==='tone'||focus==='decay'||focus==='bass'||focus==='treble'?.97:.82,j===1?1.8:1.35);
  s+=ln(X(tones[j]!),bot-2,X(tones[j]!),bot+5,cols[j]!,.9,1.7);
 }
 for(let t of limit===30?[.5,1,4,12,30]:[.5,2,10,40,180]){const xx=X(t);s+=ln(xx,bot,xx,bot+4,ink,.24);s+=tx(xx,bot+17,t===limit?limit+' s':String(t),sub,11,t===limit?'end':'middle')}
 const ly=bot+34,steps=(Z-A)/3;
 for(let j=0;j<3;j++){const xx=A+steps*j;s+=ln(xx,ly-3,xx+9,ly-3,cols[j]!,.95,2);s+=tx(xx+13,ly,names[j]!+' '+f(tones[j]!,2)+'s',cols[j]!,11)}
 s+='</svg>';
 const targetSummary:Record<string,string>={
 warp:'Line spacing '+f(Math.min(...tank),1)+'–'+f(Math.max(...tank),1)+' ms',
 character:'Delay reach '+f(Math.min(...tank),1)+'–'+f(Math.max(...tank),1)+' ms · '+f(diffusion*100,0)+'% entrance diffusion · branches show signed stereo pickup',
 size:'Actual reflection spacing '+f(Math.min(...taps),1)+'–'+f(Math.max(...taps),1)+' ms · tank '+f(Math.min(...tank),1)+'–'+f(Math.max(...tank),1)+' ms',
 decay:'Authored T60 · bass '+f(tones[0]!,2)+' s · mid '+f(tones[1]!,2)+' s · treble '+f(tones[2]!,2)+' s',
 distance:f(distanceBlend*100,0)+'% of tank input moves through a '+f(distanceTime,1)+' ms distant tap; pre-delay unchanged',
 density:f(diffusion*100,0)+'% entrance diffusion · authored early pickup gain '+f(earlyGain*100,1)+'%',
 bloom:f((1-inverse)*100,0)+'% forward / '+f(inverse*100,0)+'% inverse of new input'+(inverse>0?' · central 80% of inverse energy estimated '+f(arrival[0]!,0)+'–'+f(arrival[2]!,0)+' ms':' · early pickup '+f(earlyGain*100,1)+'% · input diffusion '+f(diffusion*100,0)+'%'),
 tone:'Conditioning: low '+f(lowMix,2)+'× · high '+f(highMix,2)+'×; treble tail target '+f(tones[2]!,2)+' s',
 motion:'Every tank delay moves by up to ±'+f(depth,3)+' ms, drift '+f(rateRange[0]!,2)+'–'+f(rateRange[1]!,2)+' Hz',
 width:'Stereo side gain '+f(v.width/100,2)+'× · each branch endpoint collapses toward Mid as Width closes',
 rate:'Eight delay oscillators '+f(rateRange[0]!,2)+'–'+f(rateRange[1]!,2)+' Hz',
 pre:'Input waits '+f(v.pre,1)+' ms before reflection paths; tank lengths themselves are unchanged',
 ret:'Shared reverb return '+f(v.ret,0)+'%; does not change tank timing',
 bass:'Bass T60 '+f(tones[0]!,2)+' s',
 treble:'Treble T60 '+f(tones[2]!,2)+' s',
 trail:'Inverse exciter energy estimated 10–90%: '+f(arrival[0]!,0)+'–'+f(arrival[2]!,0)+' ms; tank targets stay independent'
 };
 return {svg:s,detail:targetSummary[focus]||targetSummary.character!};
}
