/** Retired state keys. They are ignored on load and never saved. The chord keys
 * have no decoders. The arrangement keys are decoded exactly once, by the M3
 * behaviour-version step in `synthRandomMigration.ts`, which moves the singleton
 * Random Chords and Random Notes generators into Random slots. */
/** The singleton generator keys the M3 step folds into Random slots. */
export const RETIRED_ARRANGEMENT_STATE_KEYS = [
  'synthChordGeneratorEnabled', 'synthChordGeneratorSource', 'synthChordGeneratorVoiceCount',
  'leadRandomEnabled', 'leadRandomSource', 'leadRandomClockSource', 'leadRandomSyncPolicy',
  'leadTensionMode', 'leadTensionValue',
  'waveSpread', 'synthOctave', 'synthVoiceMask', 'pad2VoiceAssign',
  'padFitEnvelopeToChord', 'pad2FitEnvelopeToChord',
  'lead1Density', 'lead1Octave', 'lead1OctaveRange',
] as const;

export const RETIRED_STATE_KEYS = [
  'harmonyChordSlots', 'harmonyChordSlotsA', 'harmonyChordSlotsB',
  'harmonyChordSequence', 'harmonyChordSequenceA', 'harmonyChordSequenceB',
  'harmonyChordSequenceEnabled', 'harmonyChordSequenceLength', 'harmonyChordSequenceStepIndex',
  'chordProgressionEnabled', 'chordProgressionPattern', 'chordProgressionSteps', 'chordProgressionHits',
  'chordProgressionRotation', 'chordProgressionStepEnabled', 'chordProgressionPhraseMultiplier',
  'chordProgressionClockSource',
  // The Play chord sequencer is gone; lane ARP lives in Notes-cell articulation.
  'synthPlayConfigs', 'synthArpConfigs',
  // The singleton Random Chords and Random Notes generators (now Random slots).
  ...RETIRED_ARRANGEMENT_STATE_KEYS,
] as const;

