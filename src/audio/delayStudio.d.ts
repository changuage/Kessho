import type { SliderState } from '../ui/state';
export interface DelayDocument {
  version: 1;
  pair: { name:string;dirty:boolean;data: {a:Record<string,unknown>; b:Record<string,unknown>} }[];
  pos:number;
  policy:'Auto'|'Blend'|'Handoff'|'Glide';
  duration:number;
  dir:number;
  mixer?: Partial<Record<'a'|'b', {on?:boolean;level?:number}>>;
  graphPowerInGraph?: true;
}
export const presetNames: string[];
export function makeSlot(name:string):DelayDocument['pair'][number];
export function fromState(s:SliderState):DelayDocument;
export function readDelay(value:unknown):DelayDocument|null;
export function applyDelay(s:SliderState,doc:DelayDocument):SliderState;
export function morphDelay(s:SliderState,a:SliderState,b:SliderState,t:number):SliderState;
export function controlFrame(doc:DelayDocument,bpm:number):Float32Array;

export function delayMixer(doc:DelayDocument,key:'a'|'b'):{on:boolean;level:number;gain:number};
export function delayStudioActivation(state:Record<string,unknown>|null|undefined):{a:number;b:number;graphPowerInGraph:boolean}|null;
export function syncDelayMixerState(state:SliderState):SliderState;
