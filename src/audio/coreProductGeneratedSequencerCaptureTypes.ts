export type GeneratedSequencerCaptureSourceMode =
  | 'euclid'
  | 'anchorWalker'
  | 'orbit'
  | 'randomChords'
  | 'randomNotes'
  | 'groove';

export interface GeneratedSequencerCaptureEvent {
  eventId: number;
  absoluteSample: number;
  sourceLaneIndex: number;
  sourceMode: GeneratedSequencerCaptureSourceMode;
  targetSourceId: number;
  midiNote: number;
  velocity: number;
  gateSeconds: number;
  sourceStepIndex: number | null;
  sourceLayerIndex: number | null;
  sourceNoteIndex: number | null;
  targetStepIndex: number | null;
  targetStepFloat: number | null;
  nudge: number;
  /** Shared identity for notes emitted by one generated musical attack. */
  attackId?: number;
}

export function productCaptureModeFromId(id: number): GeneratedSequencerCaptureSourceMode {
  if (id === 1) return 'anchorWalker';
  if (id === 2) return 'orbit';
  if (id === 3) return 'randomChords';
  if (id === 4) return 'randomNotes';
  if (id === 5) return 'groove';
  return 'euclid';
}
