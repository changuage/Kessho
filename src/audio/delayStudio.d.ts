import type { SliderState } from '../ui/state';
export interface DelayDocument {
  version: 1;
  pair: { name:string;dirty:boolean;data: {a:Record<string,unknown>; b:Record<string,unknown>} }[];
  pos:number;
  policy:'Auto'|'Blend'|'Handoff'|'Glide';
  duration:number;
  dir:number;
}
export function fromState(s:SliderState):DelayDocument;
export function readDelay(value:unknown):DelayDocument|null;
export function applyDelay(s:SliderState,doc:DelayDocument):SliderState;
export function morphDelay(s:SliderState,a:SliderState,b:SliderState,t:number):SliderState;
export function controlFrame(doc:DelayDocument,bpm:number):Float32Array;
