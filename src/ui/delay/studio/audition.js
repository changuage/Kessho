// A dry synthetic test transient. All repeats are rendered from the current shared plan.
const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(v,h));
const rate=24000;
const sample=(()=>{let x=new Float32Array(Math.round(.205*rate)),seed=12;
 for(let i=0;i<x.length;i++){
  const t=i/rate;seed=seed*16807%2147483647;
  x[i]=.47*(Math.sin(t*2715)*Math.exp(-t*29)+.5*Math.sin(t*4700)*Math.exp(-t*47)+.32*Math.sin(11630*t)*Math.exp(-t*75)+.68*(seed/1073741824-1)*Math.exp(-t*260))*Math.min(1,(x.length-i)/320);
 }return x})();
function render(plan){
 const len=rate*8, l=new Float32Array(len),r=new Float32Array(len);
 let end=sample.length;
 for(let i=0;i<end;i++)l[i]=r[i]=sample[i]*.54;
 for(const key of ['a','b']){
  const s=plan[key],isB=key==='b',colour=isB?s.medium*.01:0;
  const tape=1-Math.abs(1-colour),drum=Math.max(0,colour-1);
  const drive=isB?(tape+drum*1.6)*s.drive*.062:0;
  const loss=isB?(tape+1.24*drum)*s.age*.01:0;
  const bank=new Map();
  const events=s.events.filter(e=>e.l+e.r>.001).sort((a,b)=>(b.l+b.r)-(a.l+a.r)).slice(0,280);
  for(const e of events){
   const repeats=Math.min(12,e.n),pitch=e.pitch;
   let speed=2**(pitch/12);
   const id=pitch+'|'+repeats;
   let wave=bank.get(id);
   if(!wave){
    const freq=(900+11000*(s.tone*.01)**1.5)*Math.exp(-.09*repeats-loss*(.94+.23*repeats));
    const lp=1-Math.exp(-2*Math.PI*clamp(freq,330,10500)/rate),hp=1-Math.exp(-2*Math.PI*(20+loss*180)/rate);
    const d=drive*(1+repeats*.06),norm=1/(1+.24*d);
    wave=new Float32Array(Math.ceil(sample.length/speed));
    let low=0,bass=0;
    for(let i=0;i<wave.length;i++){
     let pos=i*speed,ix=Math.floor(pos),x=sample[ix]+((sample[ix+1]||0)-sample[ix])*(pos-ix);
     if(d>0)x=norm*Math.tanh(x*(1+d));
     low+=lp*(x-low);bass+=hp*(low-bass);
     wave[i]=(low-bass)*clamp((wave.length-i)/100);
    }
    bank.set(id,wave);
   }
   const when=e.time,offset=Math.round(when*rate);
   const phi=isB?0:(e.id===0?0:s.phase*Math.PI/180);
   const mod=isB?(s.wow*.00021*tape*Math.sin(4.5*when)+drum*s.wow*.00013*Math.sin(13*when)):s.depth*.00022*Math.sin(2*Math.PI*s.rate*when+phi);
   const flutter=isB?s.flutter*.000065*(tape+drum):0;
   const duck=isB?1:1-.01*s.duck*Math.exp(-when/.32);
   const amp=(isB?.63:.54)*duck,gl=e.l*amp,gr=e.r*amp;
   let p=0,k=offset,step=1+mod;
   while(k<len&&p<wave.length){
    const index=e.rev?wave.length-1-p:p,j=Math.max(0,Math.floor(index));
    const val=wave[j]+((wave[j+1]||0)-wave[j])*(index-j);
    l[k]+=gl*val;r[k]+=gr*val;
    if(flutter&&((k-offset)&31)===0)step=1+mod+flutter*Math.sin(48*k/rate);
    p+=step;k++;
   }
   end=Math.max(end,k);
  }
 }
 for(let i=0;i<end;i++){let g=clamp((end-i)/480);l[i]=Math.tanh(l[i])*g;r[i]=Math.tanh(r[i])*g}
 return [l.subarray(0,end),r.subarray(0,end)];
}

// module exports
export {rate,render};
