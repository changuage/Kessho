import React from 'react';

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
const paperSector = (index: number) => {
  const at=(radius:number, phase:number)=>`${100+radius*Math.sin(phase*Math.PI/180)},${100-radius*Math.cos(phase*Math.PI/180)}`;
  const p=index*30;
  return `M${at(90,p-13.4)} Q${at(96,p)} ${at(90,p+13.4)} L${at(54,p+13.4)} Q${at(49,p)} ${at(54,p-13.4)} Z`;
};

const keyPositions = COF_SEQUENCE.map((_, index) => {
  const angle = index * Math.PI / 6;
  return { left: (50 + 40 * Math.sin(angle)) + '%', top: (50 - 40 * Math.cos(angle)) + '%' };
});

export const CircleOfFifths: React.FC<CircleOfFifthsProps> = ({
  homeRoot, currentStep, driftRange, driftDirection, enabled, liveRoot, effectiveRoot, chordLabel,
  scaleName, size = 216, isMorphing, morphStartRoot, morphTargetRoot, morphProgress = 0, onSelectRoot,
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
      {COF_SEQUENCE.map((root,index)=> {
        const offset=(index-home+18)%12-6;
        const inRange=enabled&&Math.abs(offset)<=driftRange&&(driftDirection==='random'||(driftDirection==='cw'?offset>=0:offset<=0));
        return <path key={root} d={paperSector(index)} data-root={index===current?'current':index===home?'home':route?.includes(root)?'route':inRange?'range':'other'}/>;
      })}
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
