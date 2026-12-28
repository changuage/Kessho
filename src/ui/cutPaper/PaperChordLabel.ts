import { soundingChordName,type Chord } from '../../audio/harmony/chord';
const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const shapes: readonly [readonly number[],string][] = [[[0,4,7,11],'maj7'],[[0,3,7,10],'m7'],[[0,4,7,10],'7'],[[0,4,7],''],[[0,3,7],'m'],[[0,3,6],'°'],[[0,4,8],'+'],[[0,5,7],'sus4'],[[0,2,7],'sus2']];
const pc=(n:number)=>((n%12)+12)%12;
/** Exact chromatic pitch-class label for fixed voicings even when they are outside the current scale. */
export function paperChordLabel(chord:Chord,key:number,scale:number):string {
 if(chord.behavior!=='fixed'||chord.notes.length<2)return soundingChordName(chord,key,scale);
 const midis=chord.notes.map(n=>n.midi), bass=pc(Math.min(...midis)), pcs=[...new Set(midis.map(pc))];
 for(const root of [bass,...pcs.filter(n=>n!==bass)]){
   const relative=pcs.map(n=>pc(n-root)).sort((a,b)=>a-b);
   const shape=shapes.find(([tones])=>tones.length===relative.length&&tones.every((n,i)=>n===relative[i]));
   if(shape)return names[root]+shape[1];
 }
 return soundingChordName(chord,key,scale);
}
