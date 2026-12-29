import type { DelayDocument } from '../../../audio/delayStudio.js';
export function mountDelay(host:HTMLElement, initial:DelayDocument, bpm:number,
  onEdit:(doc:DelayDocument)=>void, onTempo:(tempo:number)=>void):{
    sync(doc:DelayDocument,bpm:number,legacy:boolean):void;
    dispose():void;
  };
