import { useEffect, useRef, useState } from 'react';
import { playPreview } from './previewAudio';
import type { SliderState } from '../ui/state';

export function usePreview() {
  const stopRef=useRef<()=>void>();
  const [playing,setPlaying]=useState('');
  const [error,setError]=useState('');
  const stop=()=>{ stopRef.current?.(); setError(''); };
  useEffect(()=>()=>stopRef.current?.(),[]);
  const preview=(name:string,read:()=>Promise<SliderState>,scope:string)=>{
    stop();
    setError('');
    if(name===playing)return;
    setPlaying(name);
    try {
      stopRef.current=playPreview(read,scope,message=>{
        setPlaying('');setError(message??'');stopRef.current=undefined;
      });
    } catch {setError('Preview unavailable in this browser.');setPlaying('');}
  };
  return {playing,preview,stop,error};
}
