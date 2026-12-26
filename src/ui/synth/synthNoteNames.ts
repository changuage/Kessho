export const CHROMATIC_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export function formatMidiNoteName(midi: number): string {
  const safeMidi = Math.max(0, Math.round(midi));
  const noteName = CHROMATIC_NOTE_NAMES[((safeMidi % 12) + 12) % 12] ?? 'C';
  const octave = Math.floor(safeMidi / 12) - 1;
  return `${noteName}${octave}`;
}
