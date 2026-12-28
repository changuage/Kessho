import pigmentUrl from '../../cutPaper/native-paper-pigments.svg';
/** Authored source-shape summary. The graphic is driven by source controls;
 * it is not represented as a signal scope or generated playback. */
export function PaperEarthPlot({kind,density,intensity,tone=.5,accent,active=true,compact=false}:{
  kind:string;density:number;intensity:number;tone?:number;accent:string;active?:boolean;compact?:boolean;
}){
 const clamp=(n:number)=>Math.max(0,Math.min(1,Number(n)||0));
 const d=clamp(density),i=clamp(intensity),t=clamp(tone),n=Math.max(2,Math.round(3+17*d));
 const wave=['channels','surf','turbulence','waves','nature'].includes(kind);
 return <svg className={compact?'cp-earth-preview-art':'cp-earth-source-art'} viewBox="0 0 360 100" role="img"
   aria-label={`Authored ${kind} character, density ${Math.round(d*100)}%, level ${Math.round(i*100)}%`} preserveAspectRatio="xMidYMid meet"
   style={{'--cp-earth-plot-color':accent,color:accent,opacity:active?.72+.25*i:.35} as React.CSSProperties}>
  {wave?([0,1,2].map(j=>{
    const amp=3+13*i+j*2;
    const points=Array.from({length:41},(_,k)=>[k*9,45+j*8+Math.sin(k*(.3+d*.6)+j*.6)*amp]);
    const line='M'+points.map(p=>p.join(' ')).join(' L');
    return <path key={j} d={line+' L360 96 L0 96 Z'} fill="currentColor" fillOpacity={.06+j*.04} stroke="currentColor" strokeOpacity={.45} strokeWidth="1.1"/>;
  })):Array.from({length:n},(_,k)=>{
    const x=12+k*336/(n-1),y=50+Math.sin(k*2.39+t*4)*(12+24*t),r=4+5*i;
    if(kind==='drops'||kind==='frogs')return <ellipse key={k} cx={x} cy={y} rx={r*1.6} ry={r*.75} fill="none" stroke="currentColor" strokeWidth="1.4"/>;
    return <path key={k} d={`M${-r} ${-.3*r} Q${-r*.4} ${-r} ${r*.75} ${-.7*r} Q${r*1.2} 0 ${r*.3} ${r*.85} Q${-r*.85} ${r} ${-r} ${-.3*r}Z`} transform={`translate(${x} ${y}) rotate(${(k*37+t*80)%140-70})`} fill="currentColor"/>;
  })}
 </svg>;
}

export function PaperEarthGlyph({family,kind,className='cp-earth-glyph'}:{family:string;kind?:string;className?:string}){
 const mark=family==='Water'?(kind==='channels'?4:kind==='surf'?5:1):family==='Nature'?3:family==='Insects'?0:2;
 return <svg className={className} viewBox="0 0 100 100" aria-hidden="true"><use href={pigmentUrl+'#pig'+mark}/></svg>;
}
