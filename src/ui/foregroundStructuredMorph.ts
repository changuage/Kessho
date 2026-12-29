import { readDelay } from '../audio/delayStudio.js';

/** Structured FX control frames/sidecars aren't part of the native scalar scene
 * automation contract. Use the same authored foreground evaluator as Manual;
 * never upload a native program that would silently omit the new architecture. */
export function requiresForegroundStructuredMorph(state: object | null | undefined): boolean {
  const s = state as Record<string, unknown> | null | undefined;
  return !!(s?.granularFormV1 || s?.reverbCharacterV1 || readDelay(s?.delayStudioV1) ||
    (typeof s?.textureModel === 'string' && s.textureModel !== 'legacy'));
}

type Phase = 'hold' | 'entry' | 'playA' | 'ab' | 'playB' | 'ba';
export function createForegroundMorphClock(initial: number, now: number, durations: () => {phraseMs:number;playMs:number;morphMs:number}) {
  const start = Math.max(0, Math.min(100, initial));
  const target = start <= 50 ? 0 : 100;
  let phase:Phase = start <= 5 ? 'playA' : start >= 95 ? 'playB' : 'hold';
  let started = now, length = 1;
  const duration = (p:Phase) => {const t=durations(); return Math.max(1,p==='hold'?t.phraseMs:p==='playA'||p==='playB'?t.playMs:t.morphMs);};
  length=duration(phase);
  return {
    pauseFor(ms:number){started+=Math.max(0,ms);},
    tick(at:number){
      // Deliberately pause when hidden: no large wall-clock catch-up or
      // speculative missed control frames. Only actual visible time advances.
      let elapsed=Math.max(0, at-started), progress=Math.min(1,elapsed/length), position=start, label='Hold';
      switch(phase){
        case 'hold':break;
        case 'entry':position=start+(target-start)*progress; label=target?'Morph → B':'Morph → A';break;
        case 'playA':position=0;label='Playing A';break;
        case 'ab':position=100*progress;label='Morph A→B';break;
        case 'playB':position=100;label='Playing B';break;
        case 'ba':position=100*(1-progress);label='Morph B→A';break;
      }
      const left=Math.max(0,length-elapsed);
      if(progress>=1){phase=phase==='hold'?'entry':phase==='entry'?(target?'playB':'playA'):phase==='playA'?'ab':phase==='ab'?'playB':phase==='playB'?'ba':'playA';started=at;length=duration(phase);}
      return {position:Math.round(position),phase:label,phrasesLeft:Math.ceil(left/Math.max(1,durations().phraseMs))};
    },
  };
}
