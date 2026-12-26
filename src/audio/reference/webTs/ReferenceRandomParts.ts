import type { SliderState, SynthEuclidSource } from '../../../ui/state';
import { synthRandomSettingsFromState, type SynthRandomSettings } from '../../../ui/sequencer/synthRandomSlot';
import { getEffectiveTension } from '../../harmony';
import { createRng } from '../../rng';
import { resolveSequencerLaneAudibility } from '../../sequencerAudibility';
import { SYNTH_EUCLIDEAN_LANE_NUMBERS } from '../../sequencerLaneCounts';
import { getPhraseDurationForClockSource, getTimeUntilNextBoundaryWall, type TransportAnchors } from '../../transport';
import { padEuclidOwnedVoiceMask } from '../../coreProductArrangementVoiceMapping';

type Voice = 'lead1' | 'lead2' | 'pad1' | 'pad2' | 'sample1' | 'sample2';
type Part = {
  source: Voice;
  settings: SynthRandomSettings;
  seed: string;
  rng: () => number;
  seconds: number;
  timers: Set<number>;
};
type Host = {
  anchors: () => TransportAnchors;
  chord: () => readonly number[];
  notes: (low: number, high: number) => number[];
  pick: (rng: () => number, pool: number[], chord: number[], bias: number) => number;
  play: (source: Voice, midi: number, velocity: number, tension: number, voice?: number, hold?: number) => void;
};

export function referenceSynthSource(value: SynthEuclidSource): Voice {
  if (value === 'lead') return 'lead1';
  if (value === 'pad' || value.startsWith('synth')) return 'pad1';
  return value as Voice;
}

export function referenceSynthUses(state: SliderState, source: Voice) {
  return SYNTH_EUCLIDEAN_LANE_NUMBERS.some(n => {
    const mode = state.synthSequencerFaces.slots[n - 1]?.mode;
    if (mode !== 'random' && !state.synthEuclideanMasterEnabled) return false;
    return referenceSynthSource(state[`synthEuclid${n}Source`]) === source &&
      !resolveSequencerLaneAudibility(state, 'synth', n).muted;
  });
}

/** Dev reference scheduler. Timers, pending notes and RNG follow the part ID. */
export class ReferenceRandomParts {
  private parts = new Map<number, Part>();
  private state?: SliderState;

  constructor(private readonly host: Host) {}

  stop() {
    for (const part of this.parts.values()) this.cancel(part);
    this.parts.clear();
    this.state = undefined;
  }

  private cancel(part: Part) {
    for (const id of part.timers) window.clearTimeout(id);
    part.timers.clear();
  }

  private later(part: Part, seconds: number, callback: () => void) {
    const id = window.setTimeout(() => {
      part.timers.delete(id);
      callback();
    }, seconds * 1000);
    part.timers.add(id);
  }

  sync(state: SliderState, seed: string, start = false) {
    this.state = state;
    const slots = state.synthSequencerFaces.slots;
    const active = new Set<number>();
    for (const n of SYNTH_EUCLIDEAN_LANE_NUMBERS) {
      const slot = slots[n - 1];
      if (slot?.mode !== 'random' || resolveSequencerLaneAudibility(state, 'synth', n).muted) continue;
      const source = referenceSynthSource(state[`synthEuclid${n}Source`]);
      const settings = synthRandomSettingsFromState(state as unknown as Record<string, unknown>, n);
      const split = settings.Mode === 'chords' && settings.PadSplit && source.startsWith('pad');
      const enabled = source === 'lead1' ? state.leadEnabled : source === 'pad1' ? state.padEnabled
        : source === 'sample1' ? state.sample1Enabled || state.pianoEnabled : state[`${source}Enabled`];
      if (!enabled && !(split && (state.padEnabled || state.pad2Enabled))) continue;
      active.add(slot.partId);
      const seconds = getPhraseDurationForClockSource(state, settings.PhraseSource);
      const current = this.parts.get(slot.partId);
      if (current && !start && current.source === source && current.seed === seed &&
          current.settings.Mode === settings.Mode && current.settings.PhraseSource === settings.PhraseSource &&
          current.seconds === seconds) {
        current.settings = settings;
        continue;
      }
      if (current) this.cancel(current);
      const rng = current && !start && current.seed === seed ? current.rng : createRng(seed + '|' + slot.partId);
      const part: Part = { settings, source, seconds, seed, rng, timers: new Set() };
      this.parts.set(slot.partId, part);
      if (settings.Mode !== 'notes') continue;
      if (start) this.phrase(part);
      else this.nextPhrase(part);
    }
    for (const [id, part] of this.parts) {
      if (active.has(id)) continue;
      this.cancel(part);
      this.parts.delete(id);
    }
  }

  private nextPhrase(part: Part) {
    const delay = getTimeUntilNextBoundaryWall(part.settings.PhraseSource, part.seconds, this.host.anchors(), Date.now() / 1000);
    this.later(part, Math.max(0.001, delay), () => this.phrase(part));
  }

  private phrase(part: Part) {
    if (!this.state) return;
    const { settings, rng, seconds, source } = part;
    const low = 64 + 12 * settings.NotesOctave;
    const pool = this.host.notes(Math.max(24, low), Math.min(127, low + 12 * settings.OctaveRange));
    const chord = [...this.host.chord()];
    const count = Math.max(1, Math.round(settings.Density * 3 + rng() * 2));
    const tension = getEffectiveTension(this.state.tension, settings.TensionMode, settings.TensionValue);
    for (let i = 0; pool.length && i < count; ++i) {
      const delay = rng() * seconds;
      const midi = this.host.pick(rng, pool, chord, tension < 0 ? 0.9 : 0.9 - tension * 0.4);
      const velocity = 0.5 + rng() * 0.4;
      this.later(part, delay, () => this.host.play(source, midi, velocity, tension));
    }
    this.nextPhrase(part);
  }

  chord(interval: number) {
    if (!this.state || this.parts.size === 0) return;
    const notes = this.host.chord();
    if (!notes.length) return;
    const occupied = padEuclidOwnedVoiceMask(this.state as unknown as Record<string, unknown>);
    for (const part of this.parts.values()) {
      const { settings: s, rng, source } = part;
      if (s.Mode !== 'chords') continue;
      const delays = Array.from({ length: 8 }, () => rng() * interval * s.WaveSpread).sort((a, b) => a - b);
      const pad = source === 'pad1' || source === 'pad2';
      const available = s.VoiceMask & ~occupied;
      const preferred = available & (source === 'pad2' ? s.Pad2VoiceAssign : ~s.Pad2VoiceAssign);
      const mask = s.PadSplit ? available : preferred || available;
      const tension = getEffectiveTension(this.state.tension, s.TensionMode, s.TensionValue);
      let count = 0;
      for (let i = 0; i < 8 && count < s.VoiceCount; ++i) {
        if (pad && !(mask & (1 << i))) continue;
        count++;
        const target = pad && s.PadSplit ? (s.Pad2VoiceAssign & (1 << i) ? 'pad2' : 'pad1') : source;
        if ((target === 'pad1' && !this.state.padEnabled) || (target === 'pad2' && !this.state.pad2Enabled)) continue;
        const midi = notes[i % notes.length]! + 12 * (s.Octave + (pad ? 0 : Math.floor(i / notes.length)));
        const delay = delays[i]!;
        const hold = s.FitEnvelope ? Math.max(0.02, interval - delay - 0.05) : undefined;
        this.later(part, delay, () => this.host.play(target, Math.max(0, Math.min(127, midi)), 1, tension, i, hold));
      }
    }
  }
}
