import React from 'react';
import { PAPER_PITCH_COLORS } from './global/PaperMark';

// Circle of Fifths sequence: each step is +7 semitones mod 12
// Starting from C (0): C, G, D, A, E, B, F#/Gb, C#/Db, G#/Ab, D#/Eb, A#/Bb, F
const COF_SEQUENCE = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]; // Semitone values
const COF_LABELS = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'D♭', 'A♭', 'E♭', 'B♭', 'F'];

// Find the index in the circle for a given semitone value
function semitoneToCoFIndex(semitone: number): number {
  return COF_SEQUENCE.indexOf(((semitone % 12) + 12) % 12);
}

// Get the semitone value for a given CoF index
export function cofIndexToSemitone(cofIndex: number): number {
  // Handle negative indices (wrap around)
  const normalizedIndex = ((cofIndex % 12) + 12) % 12;
  return COF_SEQUENCE[normalizedIndex] ?? COF_SEQUENCE[0] ?? 0;
}

// Calculate the effective root note based on home key and step offset
export function calculateDriftedRoot(homeRoot: number, stepOffset: number): number {
  const homeIndex = semitoneToCoFIndex(homeRoot);
  const driftedIndex = (homeIndex + stepOffset + 12) % 12;
  return COF_SEQUENCE[driftedIndex] ?? COF_SEQUENCE[0] ?? homeRoot;
}

// Calculate shortest path on Circle of Fifths between two semitones
// Returns: { steps: number (positive=CW, negative=CCW), path: number[] (semitones) }
export function calculateCoFPath(fromSemitone: number, toSemitone: number): { steps: number; path: number[] } {
  const fromIndex = semitoneToCoFIndex(fromSemitone);
  const toIndex = semitoneToCoFIndex(toSemitone);

  // Calculate clockwise and counter-clockwise distances
  const cwDistance = (toIndex - fromIndex + 12) % 12;
  const ccwDistance = (fromIndex - toIndex + 12) % 12;

  // Choose shortest path (prefer CW if equal)
  const useCW = cwDistance <= ccwDistance;
  const steps = useCW ? cwDistance : -ccwDistance;

  // Build path of semitones
  const path: number[] = [];
  const direction = useCW ? 1 : -1;
  for (let i = 0; i <= Math.abs(steps); i++) {
    const pathIndex = (fromIndex + i * direction + 12) % 12;
    const semitone = COF_SEQUENCE[pathIndex];
    if (semitone !== undefined) {
      path.push(semitone);
    }
  }

  return { steps, path };
}

// Get the intermediate root note during a morph based on position (0-100)
export function getMorphedRootNote(
  fromSemitone: number,
  toSemitone: number,
  morphPosition: number // 0-100
): { currentRoot: number; cofStep: number; totalSteps: number } {
  if (fromSemitone === toSemitone) {
    return { currentRoot: fromSemitone, cofStep: 0, totalSteps: 0 };
  }

  const { steps, path } = calculateCoFPath(fromSemitone, toSemitone);
  const totalSteps = Math.abs(steps);

  if (totalSteps === 0) {
    return { currentRoot: fromSemitone, cofStep: 0, totalSteps: 0 };
  }

  // Divide 100% evenly among the steps
  // 1 step: change at 50%
  // 2 steps: change at 33%, 66%
  // 3 steps: change at 25%, 50%, 75%
  // N steps: change at 100/(N+1), 200/(N+1), ... N*100/(N+1)
  const segmentSize = 100 / (totalSteps + 1);
  const pathIndex = Math.min(Math.floor((morphPosition + segmentSize / 2) / segmentSize), totalSteps);

  return {
    currentRoot: path[pathIndex] ?? fromSemitone,
    cofStep: steps > 0 ? pathIndex : -pathIndex,
    totalSteps
  };
}

export interface CircleOfFifthsProps {
  homeRoot: number;           // Home key (0-11 semitone)
  currentStep: number;        // Current step offset from home (-6 to +6)
  driftRange: number;         // Max drift range (1-6)
  driftDirection: 'cw' | 'ccw' | 'random';
  enabled: boolean;
  liveRoot?: number;
  chordLabel?: string;
  scaleName?: string;
  scalePitchClasses?: readonly number[];
  effectiveRoot?: number;
  size?: number;              // Dial size in pixels
  // Morph visualization props
  isMorphing?: boolean;       // Whether a morph is in progress
  morphStartRoot?: number;    // Starting root note for the morph path
  morphTargetRoot?: number;   // Target root note during morph
  morphProgress?: number;     // 0-100 morph progress
  // Tap to select callback
  onSelectRoot?: (semitone: number) => void;  // Called when user taps a note to select as root
}

// Paper sectors are the actual selectable keys and drift/morph membership,
// not decorative orbit graphics. Existing keyboard/pointer hit targets remain.
const paperSector = (index: number, current: boolean) => {
  const reg=[151,154,144,148,147,141,154,143,147,150,149,150];
  // Deterministic reference paper-wheel construction. Distinct overlap cuts, no artificial gaps.
  const at=(radius:number, phase:number)=>`${100+radius/1.94*Math.sin(phase)},${100-radius/1.94*Math.cos(phase)}`;
  const off=index*Math.PI/6, u=off-.26, z=(current?12:0)+reg[index]!;
  const h=87+Math.sin(index*3.13)*4.5,edge=off+.29+(index%4)*.014;
  return { d:`M${at(h,u+.16)} Q${at(102,u+.06)} ${at(126,u-.054)} L${at(z-9,u-.13)} Q${at(z+7,u+.04)} ${at(z+1,u+.24)} Q${at(z-4,edge-.065)} ${at(z-16,edge+.035)} L${at(110,edge+.08)} Q${at(96,edge+.11)} ${at(h-1,edge+.17)} Q${at(h-8,off+.09)} ${at(h,u+.16)}Z`,
    fold:`M${at(h,u+.16)} Q${at(102,u+.06)} ${at(126,u-.054)} L${at(z-9,u-.13)} Q${at(z,u-.09)} ${at(z-7,u+.027)} L${at(121,u+.082)}Z`};
};
const keyPositions = COF_SEQUENCE.map((_, index) => {
  const angle = index * Math.PI / 6;
  return { left: (50 + 45 * Math.sin(angle)) + '%', top: (50 - 45 * Math.cos(angle)) + '%' };
});

export const CircleOfFifths: React.FC<CircleOfFifthsProps> = ({
  homeRoot, currentStep, driftRange, driftDirection, enabled, liveRoot, effectiveRoot, chordLabel,
  scaleName, scalePitchClasses, size = 216, isMorphing, morphStartRoot, morphTargetRoot, morphProgress = 0, onSelectRoot,
}) => {
  const home = semitoneToCoFIndex(homeRoot);
  const current = semitoneToCoFIndex(liveRoot ?? effectiveRoot ?? calculateDriftedRoot(homeRoot, currentStep));
  const route = isMorphing && morphStartRoot !== undefined && morphTargetRoot !== undefined
    ? calculateCoFPath(morphStartRoot, morphTargetRoot).path : null;
  const label = liveRoot !== undefined && current !== home
    ? 'Home ' + COF_LABELS[home] + ' → ' + COF_LABELS[current]
    : COF_LABELS[current] + ' ' + (scaleName ?? '');
  return <div className="fifths-dial" role="group" aria-label="Circle of fifths" style={{ '--dial-size': size + 'px' } as React.CSSProperties}>
    <div className="fifths-track" aria-hidden="true" />
    <svg className="cp-fifths-sectors" viewBox="0 0 200 200" aria-hidden="true">
      {Array.from({length:12},(_,k)=>(current+1+k+12)%12).map(index=> {
        const root=COF_SEQUENCE[index]!;
        const offset=(index-home+18)%12-6;
        const inRange=enabled&&Math.abs(offset)<=driftRange&&(driftDirection==='random'||(driftDirection==='cw'?offset>=0:offset<=0));
        const active=index===current, inScale=scalePitchClasses?.includes(root)??false;
        const sector=paperSector(index,active);
        const color=active?'#bc4824':PAPER_PITCH_COLORS[root]!;
        return <g key={root} opacity={active?1:inScale?.88:.38}>
          <path d={sector.d} style={{fill:"#463830",stroke:"none"}} opacity=".14" transform="translate(.3 .8)"/>
          <path d={sector.d} data-root={active?'current':index===home?'home':route?.includes(root)?'route':inRange?'range':'other'} style={{fill:color,stroke:route?.includes(root)?'#496c78':'none'}}/>
          <path d={sector.fold} style={{fill:"#2c2522",stroke:"none"}} opacity=".12"/>
        </g>;
      })}
      {enabled&&COF_SEQUENCE.map((_,index)=>{const a=index*Math.PI/6+Math.PI/12;return <circle key={index} cx={100+91*Math.sin(a)} cy={100-91*Math.cos(a)} r=".8" fill="#a69a87"/>;})}
    </svg>
    <div className="fifths-hub">
      <small>{label}</small>
      <strong>{chordLabel}</strong>
      {route && <small>{Math.round(100 - morphProgress)} A / {Math.round(morphProgress)} B</small>}
    </div>
    {COF_SEQUENCE.map((root, index) => {
      const offset = (index - home + 18) % 12 - 6;
      const inRange = enabled && Math.abs(offset) <= driftRange &&
        (driftDirection === 'random' || (driftDirection === 'cw' ? offset >= 0 : offset <= 0));
      const name = COF_LABELS[index]!;
      const marker = route && (root === morphStartRoot ? 'A' : root === morphTargetRoot ? 'B' : '');
      return <button type="button" className="fifths-key" key={root} style={keyPositions[index]}
        aria-label={'Shape root to ' + name.replace('♯', ' sharp').replace('♭', ' flat')}
        aria-pressed={index === current} disabled={!onSelectRoot} onClick={() => onSelectRoot?.(root)}
        data-home={index === home || undefined} data-range={inRange || undefined}
        data-route={route?.includes(root) || undefined} title={index === home ? 'Home ' + name : name}>
        <span>{name}{marker && <sup>{marker}</sup>}</span>
      </button>;
    })}
  </div>;
};

export default CircleOfFifths;
