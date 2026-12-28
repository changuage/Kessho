import pigmentUrl from './native-paper-pigments.svg';
const sourceMarks: Record<string, [number,string]> = { pad1:[1,'#bf5d3d'],lead1:[3,'#cb8c26'],pad2:[0,'#b38548'],lead2:[4,'#936685'],sample1:[5,'#507a90'],sample2:[2,'#7a8964'] };
export function NativePigment({source, className = ''}:{source:string; className?:string}) {
 const [mark,color] = sourceMarks[source] ?? sourceMarks.pad1!;
 return <svg className={'cp-native-pigment '+className} viewBox="0 0 100 100" aria-hidden="true"><use href={pigmentUrl+'#pig'+mark} fill={color}/></svg>;
}
/** Timed authored envelope, not synthesized audio or runtime telemetry. */
export function NativeEnvelope({attack,decay,sustain,hold,release,color='#bf5d3d'}:{attack:number;decay:number;sustain:number;hold:number;release:number;color?:string}) {
 const values=[attack,decay,hold,release].map(v=>Math.max(0,Number.isFinite(v)?v:0));
 const total=Math.max(.001,values.reduce((a,b)=>a+b,0));
 const xs=[0,values[0]!,values[0]!+values[1]!,values[0]!+values[1]!+values[2]!,total].map(t=>4+312*t/total);
 const sy=96-Math.max(0,Math.min(1,sustain))*86;
 const d=`M${xs[0]} 96 Q${xs[0]} 10 ${xs[1]} 10 Q${xs[2]} 10 ${xs[2]} ${sy} L${xs[3]} ${sy} Q${xs[4]} ${sy} ${xs[4]} 96`;
 return <svg className="cp-native-envelope" viewBox="0 0 320 103" role="img" aria-label={`Envelope: attack ${attack}s, decay ${decay}s, sustain ${Math.round(sustain*100)}%, hold ${hold}s, release ${release}s`}><path d={d+'Z'} fill={color} opacity=".13"/><path d={d} fill="none" stroke="var(--cp-ink)" strokeWidth="2" strokeLinejoin="round"/><line x1="4" y1="96" x2="316" y2="96" stroke="var(--cp-rail)"/>{[1,2,3].map((i)=><g key={i}><line x1={xs[i]} x2={xs[i]} y1={i===1?10:sy} y2="96" stroke={color} opacity=".3" strokeDasharray="2 3"/><circle cx={xs[i]} cy={i===1?10:sy} r="3" fill={color}/></g>)}</svg>;
}
