/**
 * Ikeda-Style Drum Synthesizer - Enhanced with Morphable Voices
 * 
 * Minimalist percussion synthesizer inspired by Ryoji Ikeda's aesthetic,
 * expanded with deep sound design parameters and preset morphing:
 * - Sharp digital impulses and clicks
 * - Pure sine beeps at frequency extremes
 * - Sub-bass pulses with waveshaping
 * - Filtered noise bursts with formant control
 * - Karplus-Strong pluck synthesis
 * - Granular micro-hit textures
 * - Mathematical precision with probability-based triggering
 * 
 * 7 voice types:
 * 1. Sub - Low sine/triangle pulse with drive & sub-octave
 * 2. Kick - Sine with pitch envelope, body, punch, tail
 * 3. Click - Multi-mode: impulse/noise/tonal/granular
 * 4. Beep Hi - Inharmonic partials with shimmer LFO
 * 5. Beep Lo - Pitched blip with Karplus-Strong pluck option
 * 6. Noise - Filtered noise with formant, breath, filter envelope
 * 7. Membrane - Physical modeled head with wire buzz and material model
 */

import type { SliderState } from '../ui/state';
import { getMorphedParams } from './drumMorph';
import type { DrumStepOverrides, SequencerState, ClockDivision, LaneDirection } from './drumSeqTypes';
import { createSequencer, resolveDrumEuclidPatternParams, seqEuclidean, seqLaneIndex, seqPickVoice } from './drumSequencer';
import { defaultDrumEuclidPattern } from './euclideanPatterns';
import { sequencerClockDivisionToSeconds } from './sequencerClockDivisions';
import { resolveSequencerLaneAudibility } from './sequencerAudibility';
import { partTimingKeys, resolvePartTiming, type SequencerPartTiming } from './sequencerPartTiming';
import type { SequencerPitchSettings } from './sequencerPitchSettings';
import { normalizeSequencerSwing } from './sequencerSwing';
import { captureHomeSnapshot, evolveSequencer, resetSequencerToHome } from './drumSeqEvolve';
import { clampSequencerRatchet, generateDicePattern, generateDiceValues, generateDicePitchOffsets, blendDiceValues } from './seqEvolveCore';
import { getEffectiveTension } from './harmony';
import {
  type TransportAnchors,
  getEffectiveSequencerBpm,
  getNextBarBoundaryCtxTime,
  getNextBeatGridCtxTime,
  getNextUnscheduledJoinCtxTime,
} from './transport';
import { SEQUENCER_VISUAL_SYNC_OFFSET_MS } from './sequencerVisualSync';
import { sequencerResumeQuantizationForLane } from './sequencerResumeQuantization';
import {
  createSequencerResumeRuntimeState,
  invalidatePendingSequencerResumeBoundaries,
  resetSequencerResumeRuntimeState,
  updateSequencerResumeRuntimeLane,
} from './sequencerResumeRuntime';

const EUCLIDEAN_STEP_MAX = 32;
const DRUM_EUCLID_LANE_COUNT = 6;
const DRUM_EUCLID_LANE_INDICES = [0, 1, 2, 3, 4, 5] as const;
const DRUM_EUCLID_TIMING_KEYS = DRUM_EUCLID_LANE_INDICES.map(index => partTimingKeys('drum', index + 1));
const DRUM_EUCLID_CLOCK_DIV_DEFAULTS: ClockDivision[] = ['1/8', '1/16', '1/8T', '1/4', '1/16', '1/8'];

function makeDrumEuclidLaneArray<T>(factory: (laneIndex: number) => T): T[] {
  return Array.from({ length: DRUM_EUCLID_LANE_COUNT }, (_, laneIndex) => factory(laneIndex));
}

const DRUM_AUDIO_SUB_LANE_KEYS = ['expression', 'morph', 'distance', 'pitch'] as const;

export type DrumVoiceType = 'sub' | 'kick' | 'click' | 'beepHi' | 'beepLo' | 'noise' | 'membrane';
type DrumEvolvedSubLane = 'pitch' | 'expression' | 'morph' | 'distance' | 'nudge' | 'slice' | 'reverse';
type DrumEvolvedSubLanePatch = Partial<Record<DrumEvolvedSubLane, { enabled: boolean; steps: number; direction: LaneDirection; scaleQuantize?: boolean }>>;
type DrumEvolveOverridesPayload = Partial<DrumStepOverrides> & {
  swing?: number;
  subLaneStates?: DrumEvolvedSubLanePatch;
  pitchSettings?: (SequencerPitchSettings | null)[];
};

export type DrumEvolveMethod =
  | 'rotateDrift'
  | 'swingDrift'
  | 'probDrift'
  | 'ghostNotes'
  | 'ratchetSpray'
  | 'hitDrift'
  | 'pitchWalk'
  | 'valueDrift'
  | 'valueScramble'
  | 'valueWiden'
  | 'subLaneLengthDrift'
  | 'subLaneDirectionFlip';

export type DrumEuclidEvolveConfig = {
  enabled: boolean;
  everyBars: number;
  evolution: number;
  writeOffset: number | 'auto';
  mutationMode: 'strict' | 'biased';
  methods: Record<DrumEvolveMethod, boolean>;
  enabledSubLanes?: string[];
};

const defaultEvolveMethods = (): Record<DrumEvolveMethod, boolean> => ({
  rotateDrift: true,
  swingDrift: true,
  probDrift: false,
  ghostNotes: false,
  ratchetSpray: false,
  hitDrift: false,
  pitchWalk: false,
  valueDrift: true,
  valueScramble: false,
  valueWiden: false,
  subLaneLengthDrift: false,
  subLaneDirectionFlip: false,
});

function drumEvolvedSubLaneStatePatch(s: SequencerState): DrumEvolvedSubLanePatch {
  return {
    pitch: { enabled: s.pitch.enabled, steps: s.pitch.steps, direction: s.pitch.direction, scaleQuantize: s.pitch.scaleQuantize },
    expression: { enabled: s.expression.enabled, steps: s.expression.steps, direction: s.expression.direction },
    morph: { enabled: s.morph.enabled, steps: s.morph.steps, direction: s.morph.direction },
    distance: { enabled: s.distance.enabled, steps: s.distance.steps, direction: s.distance.direction },
    nudge: { enabled: s.nudge.enabled, steps: s.nudge.steps, direction: s.nudge.direction },
    slice: { enabled: s.slice.enabled, steps: s.slice.steps, direction: s.slice.direction },
    reverse: { enabled: s.reverse.enabled, steps: s.reverse.steps, direction: s.reverse.direction },
  };
}

export const defaultEvolveConfig = (): DrumEuclidEvolveConfig => ({
  enabled: false,
  everyBars: 4,
  evolution: 0.25,
  writeOffset: 0,
  mutationMode: 'biased',
  methods: defaultEvolveMethods(),
});

function applyEuclidEvolveConfigToSequencer(
  sequencer: SequencerState,
  config: DrumEuclidEvolveConfig,
): SequencerState {
  return {
    ...sequencer,
    evolve: {
      ...sequencer.evolve,
      enabled: config.enabled,
      everyBars: config.everyBars,
      evolution: config.evolution,
      writeOffset: config.writeOffset,
      mutationMode: config.mutationMode,
      methods: { ...config.methods },
      home: sequencer.evolve.home ?? captureHomeSnapshot(sequencer),
    },
  };
}

// Note division to beat fraction mapping
const NOTE_DIVISIONS: Record<string, number> = {
  '1/1': 4,       // Whole note (4 beats)
  '1/2': 2,       // Half note
  '1/2d': 3,      // Dotted half
  '1/4': 1,       // Quarter note
  '1/4d': 1.5,    // Dotted quarter
  '1/4t': 2/3,    // Quarter triplet
  '1/8': 0.5,     // Eighth note
  '1/8d': 0.75,   // Dotted eighth
  '1/8t': 1/3,    // Eighth triplet
  '1/16': 0.25,   // Sixteenth
  '1/16d': 0.375, // Dotted sixteenth
  '1/16t': 1/6,   // Sixteenth triplet
  '1/32': 0.125,  // Thirty-second
};

/**
 * Convert note division string to time in seconds based on BPM
 */
function noteToSeconds(note: string, bpm: number): number {
  const beats = NOTE_DIVISIONS[note] ?? 0.5; // Default to 1/8
  return (60 / bpm) * beats;
}

function getSharedSequencerBpm(
  params?: Partial<SliderState> | null,
): number {
  return getEffectiveSequencerBpm(params ?? {});
}

export class DrumSynth {
  private ctx: AudioContext;
  private masterGain: GainNode;
  private preFaderBus: GainNode;   // sum of all voices BEFORE drumLevel gain (for granular pre-fader tap)
  private reverbSend: GainNode;
  private params: SliderState;
  
  // Noise buffer for click and noise voices
  private noiseBuffer: AudioBuffer | null = null;
  
  // Euclidean scheduling
  private euclidScheduleTimer: number | null = null;
  private euclidCurrentStep: number[] = makeDrumEuclidLaneArray(() => 0); // Step position per lane
  private euclidVisualHitCounts: number[] = makeDrumEuclidLaneArray(() => 0);
  private euclidVisualTimers = new Map<number, number>();
  private euclidGlobalStepCount = 0;
  private euclidSequencers: SequencerState[] = [];
  private prevLaneEnabled: boolean[] = makeDrumEuclidLaneArray(() => false);
  private resumeRuntime = createSequencerResumeRuntimeState(DRUM_EUCLID_LANE_COUNT);
  /** Persistent storage for per-lane clock divisions (survives sequencer recreation). */
  private euclidClockDivs: ClockDivision[] = [...DRUM_EUCLID_CLOCK_DIV_DEFAULTS];
  /** Persistent storage for per-lane swing (survives sequencer recreation). */
  private euclidSwings: number[] = makeDrumEuclidLaneArray(() => 0);
  /** Same fixed six-lane indices as the Euclidean scheduler. */
  private euclidPartTiming: SequencerPartTiming[];
  private euclidLastScheduledAttack = makeDrumEuclidLaneArray(() => -Infinity);
  // Per-lane, per-step visit counters for Elektron-style trig conditions [n:N]
  private trigConditionCounters: number[][] = makeDrumEuclidLaneArray(() => []);
  private euclidEvolveConfigs: DrumEuclidEvolveConfig[] = [
    defaultEvolveConfig(),
    defaultEvolveConfig(),
    defaultEvolveConfig(),
    defaultEvolveConfig(),
  ];
  
  // RNG for deterministic randomness
  private rng: () => number;
  
  // Morph ranges for per-trigger randomization (like delay/expression)
  private morphRanges: Record<DrumVoiceType, { min: number; max: number } | null> = {
    sub: null, kick: null, click: null, beepHi: null, beepLo: null, noise: null, membrane: null
  };

  // Generic S&H ranges for per-trigger randomization of any param (keyed by full param name)
  private paramSHRanges = new Map<string, { min: number; max: number }>();
  
  // Callback for UI visualization
  private onDrumTrigger: ((voice: DrumVoiceType, velocity: number, time?: number) => void) | null = null;
  
  // Callback for morph trigger visualization (per-trigger random position)
  private onMorphTrigger: ((voice: DrumVoiceType, morphPosition: number) => void) | null = null;

  // Generic callback for S&H trigger visualization (any param)
  private onParamSHTrigger: ((voice: DrumVoiceType, key: string, position: number) => void) | null = null;

  // Callback for Euclidean lane evolve visualization
  private onEuclidEvolveTrigger: ((laneIndex: number) => void) | null = null;

  // Callback for evolved overrides push-back to UI visualizer
  private onEvolveOverridesChanged: ((laneIndex: number, overrides: DrumEvolveOverridesPayload) => void) | null = null;

  // Callback for step position updates (UI playhead)
  private onStepPositionChange: ((steps: number[], hitCounts: number[]) => void) | null = null;

  // Optional per-lane random ranges for expression / morph / distance sub-lanes.
  // When present, the sequencer samples a new value inside the range on each trigger
  // instead of indexing the per-step sequence array.
  private expressionSubLaneRanges: ({ min: number; max: number } | null)[] = [null, null, null, null];
  private morphSubLaneRanges: ({ min: number; max: number } | null)[] = [null, null, null, null];
  private distanceSubLaneRanges: ({ min: number; max: number } | null)[] = [null, null, null, null];
  private homeExpressionSubLaneRanges: ({ min: number; max: number } | null)[] = [null, null, null, null];
  private homeMorphSubLaneRanges: ({ min: number; max: number } | null)[] = [null, null, null, null];
  private homeDistanceSubLaneRanges: ({ min: number; max: number } | null)[] = [null, null, null, null];

  // Stereo ping-pong delay
  private delayLeftNode: DelayNode | null = null;
  private delayRightNode: DelayNode | null = null;
  private delayFeedbackL: GainNode | null = null;
  private delayFeedbackR: GainNode | null = null;
  private delayFilterL: BiquadFilterNode | null = null;
  private delayFilterR: BiquadFilterNode | null = null;
  private delayWetGain: GainNode | null = null;
  private delayMerger: ChannelMergerNode | null = null;
  
  // Per-voice delay sends
  private delaySends: Record<DrumVoiceType, GainNode | null> = {
    sub: null, kick: null, click: null, beepHi: null, beepLo: null, noise: null, membrane: null
  };
  private sharedDelayInput: AudioNode | null = null;
  private sharedDelayMasterSend: GainNode | null = null;

  // Cache distortion curves to avoid per-trigger Float32Array allocation
  private waveshaperCurveCache = new Map<string, Float32Array<ArrayBuffer>>();

  // Cache generated Euclidean patterns (keyed by steps|hits|rotation)
  private euclidPatternCache = new Map<string, boolean[]>();

  // Step toggle overrides from UI (per-lane Set of toggled step indices)
  private stepOverrides: DrumStepOverrides = {
    triggerToggles: [new Map(), new Map(), new Map(), new Map()],
    probability: [null, null, null, null],
    ratchet: [null, null, null, null],
    trigCondition: [null, null, null, null],
    expression: [null, null, null, null],
    pitch: [null, null, null, null],
    morph: [null, null, null, null],
    distance: [null, null, null, null],
    nudge: [null, null, null, null],
    slice: [null, null, null, null],
    reverse: [null, null, null, null],
    expressionDirection: [null, null, null, null],
    morphDirection: [null, null, null, null],
    distanceDirection: [null, null, null, null],
    nudgeDirection: [null, null, null, null],
    pitchDirection: [null, null, null, null],
    sliceDirection: [null, null, null, null],
    reverseDirection: [null, null, null, null],
    expressionRanges: [null, null, null, null],
    morphRanges: [null, null, null, null],
    distanceRanges: [null, null, null, null],
  };
  /** Per-lane sub-lane enabled state from UI (keys are sub-lane names). */
  private subLaneEnabled: Record<string, boolean>[] = [{}, {}, {}, {}];
  private pendingEuclidPresetHomeCapture = false;

  // Per-trigger override values set by the scheduler from sub-lane data.
  // Checked by voice trigger methods before falling back to global params.
  private triggerMorphOverride: number | null = null;
  private triggerDistanceOverride: number | null = null;
  /** Pitch offset in semitones from A=432Hz tuning. Applied as freq multiplier. */
  private triggerPitchOverride: number | null = null;
  // Max decay time (seconds) for ratchet hits — voices clamp their decay to fit the ratchet window
  private triggerRatchetDecayCap: number = Infinity;
  // Max attack time (seconds) for ratchet hits — keeps transients tight
  private triggerRatchetAttackCap: number = Infinity;

  // Scale intervals from harmony engine for pitch quantization
  private scaleIntervals: readonly number[] = [];

  // Track per-trigger transient audio nodes for explicit cleanup on dispose.
  // Each group has an expiry time (ctx.currentTime when all envelopes have ended).
  // cleanupTransientNodes() only disconnects groups whose expiresAt has passed.
  private transientNodeGroups: { nodes: AudioNode[]; expiresAt: number }[] = [];
  private transientCleanupTimer: number | null = null;

  // WASM drum worklet node — when set, triggers are forwarded via postMessage
  private wasmNode: AudioWorkletNode | null = null;
  private wasmReady = false;

  // Per-voice bus gain nodes (intermediate routing for analyser isolation)
  private voiceBusGains: Record<DrumVoiceType, GainNode> = {} as Record<DrumVoiceType, GainNode>;
  // Currently-active voice output target (set in triggerVoice before dispatch)
  private triggerTarget!: GainNode;
  // Per-voice analyser nodes for envelope visualizer
  private voiceAnalysers: Partial<Record<DrumVoiceType, AnalyserNode>> = {};

  // Voice pool: per-voice max polyphony + active voice tracking (oldest-first stealing)
  private static readonly VOICE_POOL_MAX: Record<DrumVoiceType, number> = {
    sub: 2, kick: 2, click: 4, beepHi: 3, beepLo: 3, noise: 2, membrane: 2,
  };
  private voicePools: Record<DrumVoiceType, { outGain: GainNode; endTime: number }[]> = {
    sub: [], kick: [], click: [], beepHi: [], beepLo: [], noise: [], membrane: [],
  };

  private static readonly VOICE_PARAM_PREFIX: Record<DrumVoiceType, string> = {
    sub: 'drumSub',
    kick: 'drumKick',
    click: 'drumClick',
    beepHi: 'drumBeepHi',
    beepLo: 'drumBeepLo',
    noise: 'drumNoise',
    membrane: 'drumMembrane',
  };

  private static readonly DISTANCE_PARAM_KEY: Record<DrumVoiceType, string> = {
    sub: 'drumSubDistance',
    kick: 'drumKickDistance',
    click: 'drumClickDistance',
    beepHi: 'drumBeepHiDistance',
    beepLo: 'drumBeepLoDistance',
    noise: 'drumNoiseDistance',
    membrane: 'drumMembraneDistance',
  };

  private static readonly VARIATION_PARAM_KEY: Record<DrumVoiceType, string> = {
    sub: 'drumSubVariation',
    kick: 'drumKickVariation',
    click: 'drumClickVariation',
    beepHi: 'drumBeepHiVariation',
    beepLo: 'drumBeepLoVariation',
    noise: 'drumNoiseVariation',
    membrane: 'drumMembraneVariation',
  };

  constructor(
    ctx: AudioContext,
    masterOutput: AudioNode,
    reverbNode: AudioNode,
    params: SliderState,
    rng: () => number,
    private readonly transportAnchorsProvider?: () => TransportAnchors,
  ) {
    this.ctx = ctx;
    this.params = params;
    this.euclidPartTiming = makeDrumEuclidLaneArray(index => resolvePartTiming(params, 'drum', index + 1));
    this.rng = rng;
    
    // Create master output chain
    this.preFaderBus = ctx.createGain();
    this.preFaderBus.gain.value = 1.0;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = params.drumLevel;
    
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = params.drumReverbSend;
    this.sharedDelayMasterSend = ctx.createGain();
    this.sharedDelayMasterSend.gain.value = 0;
    
    // Pre-fader bus → master gain (drumLevel applied here)
    this.preFaderBus.connect(this.masterGain);
    // Connect to outputs
    this.masterGain.connect(masterOutput);
    this.reverbSend.connect(reverbNode);
    
    // Pre-generate noise buffer
    this.createNoiseBuffer();
    
    // Create stereo ping-pong delay
    this.createDelayEffect(masterOutput);

    // Create per-voice bus gain nodes. Visual analyser taps are attached lazily.
    const voices: DrumVoiceType[] = ['sub', 'kick', 'click', 'beepHi', 'beepLo', 'noise', 'membrane'];
    for (const v of voices) {
      // Bus gain: voice triggers → bus → masterGain (unity gain pass-through)
      const bus = ctx.createGain();
      bus.gain.value = 1;
      bus.connect(this.preFaderBus);
      this.voiceBusGains[v] = bus;
    }
    // Default triggerTarget to preFaderBus (overridden per-trigger in triggerVoice)
    this.triggerTarget = this.preFaderBus;
  }

  private getTransportAnchors(): TransportAnchors {
    return this.transportAnchorsProvider?.() ?? {
      localPhraseWallStartSec: Date.now() / 1000,
      localBeatWallStartSec: Date.now() / 1000,
      localBeatCtxStartSec: this.ctx.currentTime,
    };
  }

  resetTransportAlignment(resetCounters: boolean): void {
    this.prevLaneEnabled = makeDrumEuclidLaneArray(() => false);
    if (resetCounters) {
      this.euclidCurrentStep = makeDrumEuclidLaneArray(() => 0);
      this.euclidGlobalStepCount = 0;
      this.trigConditionCounters = makeDrumEuclidLaneArray(() => []);
    }
    for (const sequencer of this.euclidSequencers) {
      sequencer.nextTime = 0;
    }
  }

  private ensureTransientCleanupTimer(): void {
    if (this.transientCleanupTimer !== null) return;
    this.transientCleanupTimer = window.setInterval(() => this.cleanupTransientNodes(), 2000);
  }

  private stopTransientCleanupTimer(): void {
    if (this.transientCleanupTimer !== null) {
      clearInterval(this.transientCleanupTimer);
      this.transientCleanupTimer = null;
    }
  }
  
  /**
   * Create stereo ping-pong delay effect
   * Left and right channels have independent delay times for ping-pong feel
   */
  private createDelayEffect(masterOutput: AudioNode): void {
    const p = this.params;
    
    // Create delay nodes (max 2 seconds)
    const bpm = getSharedSequencerBpm(p);
    
    this.delayLeftNode = this.ctx.createDelay(4);  // Max 4 seconds for slow tempos
    this.delayRightNode = this.ctx.createDelay(4);
    this.delayLeftNode.delayTime.value = noteToSeconds(p.drumDelayNoteL ?? '1/8d', bpm);
    this.delayRightNode.delayTime.value = noteToSeconds(p.drumDelayNoteR ?? '1/4', bpm);
    
    // Create feedback gain nodes
    this.delayFeedbackL = this.ctx.createGain();
    this.delayFeedbackR = this.ctx.createGain();
    const feedback = p.drumDelayFeedback ?? 0.4;
    this.delayFeedbackL.gain.value = feedback;
    this.delayFeedbackR.gain.value = feedback;
    
    // Create low-pass filters for each channel (delay darkening)
    this.delayFilterL = this.ctx.createBiquadFilter();
    this.delayFilterR = this.ctx.createBiquadFilter();
    this.delayFilterL.type = 'lowpass';
    this.delayFilterR.type = 'lowpass';
    const filterFreq = this.calculateDelayFilterFreq(p.drumDelayFilter ?? 0.5);
    this.delayFilterL.frequency.value = filterFreq;
    this.delayFilterR.frequency.value = filterFreq;
    this.delayFilterL.Q.value = 0.7;
    this.delayFilterR.Q.value = 0.7;
    
    // Create wet level gain
    this.delayWetGain = this.ctx.createGain();
    this.delayWetGain.gain.value = (p.drumDelayEnabled ?? false) ? (p.drumDelayMix ?? 0.3) : 0;
    
    // Create per-voice delay send nodes
    const voiceTypes: DrumVoiceType[] = ['sub', 'kick', 'click', 'beepHi', 'beepLo', 'noise', 'membrane'];
    for (const voice of voiceTypes) {
      this.delaySends[voice] = this.ctx.createGain();
      const sendKey = `drum${voice.charAt(0).toUpperCase() + voice.slice(1)}DelaySend` as keyof SliderState;
      this.delaySends[voice]!.gain.value = (p[sendKey] as number) ?? 0;
    }
    
    // Create stereo merger for output
    this.delayMerger = this.ctx.createChannelMerger(2);
    
    // Left delay chain: delay -> filter -> feedback -> right delay (ping-pong)
    this.delayLeftNode.connect(this.delayFilterL);
    this.delayFilterL.connect(this.delayFeedbackL);
    this.delayFeedbackL.connect(this.delayRightNode); // Cross-feed for ping-pong
    
    // Right delay chain: delay -> filter -> feedback -> left delay (ping-pong)
    this.delayRightNode.connect(this.delayFilterR);
    this.delayFilterR.connect(this.delayFeedbackR);
    this.delayFeedbackR.connect(this.delayLeftNode); // Cross-feed for ping-pong
    
    // Output: both filtered signals to stereo output
    // Left delay output goes to left channel
    this.delayFilterL.connect(this.delayMerger, 0, 0);
    // Right delay output goes to right channel
    this.delayFilterR.connect(this.delayMerger, 0, 1);
    
    // Merger -> wet gain -> master output
    this.delayMerger.connect(this.delayWetGain);
    this.delayWetGain.connect(masterOutput);

    this.rewireDelaySends();
  }

  private getWaveshaperCurve(driveAmount: number): Float32Array<ArrayBuffer> {
    // Guard against near-zero drive producing NaN via division by tanh(0)→0
    if (driveAmount < 0.001) {
      const cacheKey = '0.000';
      const cached = this.waveshaperCurveCache.get(cacheKey);
      if (cached) return cached;
      // Identity curve (linear pass-through)
      const samples = 256;
      const curve = new Float32Array(samples) as Float32Array<ArrayBuffer>;
      for (let i = 0; i < samples; i++) {
        curve[i] = (i * 2) / samples - 1;
      }
      this.waveshaperCurveCache.set(cacheKey, curve);
      return curve;
    }

    const cacheKey = driveAmount.toFixed(3);
    const cached = this.waveshaperCurveCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const samples = 256;
    const curve = new Float32Array(samples) as Float32Array<ArrayBuffer>;
    const denominator = Math.tanh(driveAmount);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * driveAmount) / denominator;
    }

    this.waveshaperCurveCache.set(cacheKey, curve);
    if (this.waveshaperCurveCache.size > 64) {
      const oldestKey = this.waveshaperCurveCache.keys().next().value;
      if (oldestKey) {
        this.waveshaperCurveCache.delete(oldestKey);
      }
    }

    return curve;
  }

  private getCachedEuclideanPattern(steps: number, hits: number, rotation: number): boolean[] {
    const normalizedRotation = ((rotation % steps) + steps) % steps;
    const key = `${steps}|${hits}|${normalizedRotation}`;
    const cached = this.euclidPatternCache.get(key);
    if (cached) {
      return cached;
    }

    const generated = seqEuclidean(steps, hits, normalizedRotation);
    this.euclidPatternCache.set(key, generated);
    if (this.euclidPatternCache.size > 256) {
      const oldestKey = this.euclidPatternCache.keys().next().value;
      if (oldestKey) {
        this.euclidPatternCache.delete(oldestKey);
      }
    }
    return generated;
  }

  /**
   * Register transient audio nodes created during a voice trigger for later cleanup.
   * @param lifetimeSec - how long (in seconds) these nodes will be active from now.
   *   Cleanup will not disconnect them until ctx.currentTime >= expiresAt.
   */
  private trackTransientNodes(lifetimeSec: number, ...nodes: (AudioNode | null | undefined)[]): void {
    const filtered: AudioNode[] = [];
    for (const node of nodes) {
      if (node) filtered.push(node);
    }
    if (filtered.length > 0) {
      this.transientNodeGroups.push({
        nodes: filtered,
        expiresAt: this.ctx.currentTime + lifetimeSec,
      });
      this.ensureTransientCleanupTimer();
    }
  }

  /**
   * Periodic cleanup: disconnect transient node groups whose expiry time has passed.
   * Called every 2s by the cleanup timer.  Only groups whose lifetime has fully
   * elapsed (ctx.currentTime >= expiresAt) are disconnected -- long-decay sounds
   * like 8x ambient tails are never cut short.
   */
  private cleanupTransientNodes(): void {
    if (this.transientNodeGroups.length === 0) {
      this.stopTransientCleanupTimer();
      return;
    }
    const now = this.ctx.currentTime;
    const ctxClosed = this.ctx.state === 'closed';
    const surviving: { nodes: AudioNode[]; expiresAt: number }[] = [];
    for (const group of this.transientNodeGroups) {
      if (ctxClosed || now >= group.expiresAt) {
        for (const node of group.nodes) {
          try { node.disconnect(); } catch { /* ignore */ }
        }
      } else {
        surviving.push(group);
      }
    }
    this.transientNodeGroups = surviving;
    if (this.transientNodeGroups.length === 0) {
      this.stopTransientCleanupTimer();
    }
  }

  /**
   * Force-disconnect all tracked transient nodes.
   * Called from dispose() for guaranteed cleanup.
   */
  private forceDisconnectAllTransientNodes(): void {
    for (const group of this.transientNodeGroups) {
      for (const node of group.nodes) {
        try { node.disconnect(); } catch { /* ignore */ }
      }
    }
    this.transientNodeGroups = [];
  }
  
  /**
   * Compute pitch tuning ratio from the per-trigger pitch override.
   * Pitch sub-lane values are semitone offsets; this converts to a frequency multiplier.
   * Base tuning is A=432Hz (ratio vs A=440Hz is 432/440 ≈ 0.9818).
   * Combined: freq * baseTuning * 2^(semitoneOffset/12)
   */
  private getPitchTuningRatio(): number {
    const A432_RATIO = 432 / 440;
    const semitones = this.triggerPitchOverride ?? 0;
    return A432_RATIO * Math.pow(2, semitones / 12);
  }

  /** Receive scale intervals from harmony engine (called at phrase boundaries). */
  setScaleIntervals(intervals: readonly number[]): void {
    this.scaleIntervals = intervals;
  }

  /**
   * Blend a membrane partial ratio toward the nearest scale-consonant ratio.
   * Returns the original ratio when no scale is set.
   * @param ratio - raw membrane mode ratio (e.g. 1.59)
   * @param blend - 0..1 how far to pull toward the scale ratio (0 = no effect)
   */
  private scaleAlignRatio(ratio: number, blend: number): number {
    if (this.scaleIntervals.length === 0 || blend <= 0) return ratio;
    // Build scale-consonant ratios across multiple octaves
    let bestScaleRatio = ratio;
    let bestDist = Infinity;
    for (let oct = 0; oct < 3; oct++) {
      const octMul = Math.pow(2, oct);
      for (const interval of this.scaleIntervals) {
        const sr = octMul * Math.pow(2, interval / 12);
        const dist = Math.abs(sr - ratio);
        if (dist < bestDist) { bestDist = dist; bestScaleRatio = sr; }
      }
    }
    return ratio + blend * (bestScaleRatio - ratio);
  }

  /**
   * Calculate delay filter frequency from 0-1 parameter
   * 0 = dark (500Hz), 0.5 = medium (4kHz), 1 = bright (16kHz)
   */
  private calculateDelayFilterFreq(filterParam: number): number {
    // Exponential curve from 500Hz to 16000Hz
    return 500 * Math.pow(32, filterParam);
  }
  
  /**
   * Get the delay send node for a specific voice
   * Used by voice triggers to route audio to delay
   */
  getDelaySend(voice: DrumVoiceType): GainNode | null {
    return this.delaySends[voice];
  }

  private rewireDelaySends(): void {
    const voiceTypes: DrumVoiceType[] = ['sub', 'kick', 'click', 'beepHi', 'beepLo', 'noise', 'membrane'];

    for (const voice of voiceTypes) {
      const sendNode = this.delaySends[voice];
      if (!sendNode) continue;
      try { sendNode.disconnect(); } catch { /* ignore rewiring disconnects */ }
    }

    if (this.sharedDelayMasterSend) {
      try { this.sharedDelayMasterSend.disconnect(); } catch { /* ignore rewiring disconnects */ }
    }

    if (this.sharedDelayInput && this.sharedDelayMasterSend) {
      this.sharedDelayMasterSend.connect(this.sharedDelayInput);
      for (const voice of voiceTypes) {
        this.delaySends[voice]?.connect(this.sharedDelayMasterSend);
      }
      return;
    }

    for (const voice of voiceTypes) {
      const sendNode = this.delaySends[voice];
      if (!sendNode) continue;
      if (this.delayLeftNode) sendNode.connect(this.delayLeftNode);
      if (this.delayRightNode) sendNode.connect(this.delayRightNode);
    }
  }

  setSharedDelayInput(target: AudioNode | null): void {
    this.sharedDelayInput = target;
    this.rewireDelaySends();
    this.updateDelayParams(this.params, this.ctx.currentTime, 0.02);
  }

  /** Get total number of currently-active drum voices (across all voice types) for CPU monitoring. */
  getActiveVoiceCount(): number {
    let count = 0;
    for (const key of Object.keys(this.voicePools) as DrumVoiceType[]) {
      count += this.voicePools[key].length;
    }
    return count;
  }

  /** Get total number of tracked transient node groups (pending cleanup) for CPU monitoring. */
  getActiveNodeGroupCount(): number {
    return this.transientNodeGroups.length;
  }

  setDrumTriggerCallback(callback: ((voice: DrumVoiceType, velocity: number, time?: number) => void) | null): void {
    this.onDrumTrigger = callback;
  }
  
  setMorphTriggerCallback(callback: ((voice: DrumVoiceType, morphPosition: number) => void) | null): void {
    this.onMorphTrigger = callback;
  }

  setParamSHTriggerCallback(callback: ((voice: DrumVoiceType, key: string, position: number) => void) | null): void {
    this.onParamSHTrigger = callback;
  }

  setEuclidEvolveTriggerCallback(callback: ((laneIndex: number) => void) | null): void {
    this.onEuclidEvolveTrigger = callback;
  }

  setEvolveOverridesChangedCallback(callback: ((laneIndex: number, overrides: DrumEvolveOverridesPayload) => void) | null): void {
    this.onEvolveOverridesChanged = callback;
  }

  setStepPositionCallback(callback: ((steps: number[], hitCounts: number[]) => void) | null): void {
    this.onStepPositionChange = callback;
    callback?.([...this.euclidCurrentStep], [...this.euclidVisualHitCounts]);
  }

  getEuclidCurrentStep(): number[] {
    return [...this.euclidCurrentStep];
  }

  private clearEuclidVisualTimers(resetVisualState = false, laneMask = (1 << DRUM_EUCLID_LANE_COUNT) - 1): void {
    for (const [timerId, laneIndex] of this.euclidVisualTimers) {
      if ((laneMask & (1 << laneIndex)) === 0) continue;
      window.clearTimeout(timerId);
      this.euclidVisualTimers.delete(timerId);
    }
    if (resetVisualState) {
      this.euclidCurrentStep = makeDrumEuclidLaneArray(() => 0);
      this.euclidVisualHitCounts = makeDrumEuclidLaneArray(() => 0);
    }
  }

  private captureEuclidLaneRangeHome(laneIndex: number): void {
    const clone = (range: { min: number; max: number } | null | undefined) => range ? { ...range } : null;
    this.homeExpressionSubLaneRanges[laneIndex] = clone(this.expressionSubLaneRanges[laneIndex]);
    this.homeMorphSubLaneRanges[laneIndex] = clone(this.morphSubLaneRanges[laneIndex]);
    this.homeDistanceSubLaneRanges[laneIndex] = clone(this.distanceSubLaneRanges[laneIndex]);
  }

  private queueEuclidVisualStep(
    laneIndex: number,
    stepIndex: number,
    hitCount: number,
    delayMs: number,
  ): void {
    const visualDelayMs = Math.max(0, delayMs + SEQUENCER_VISUAL_SYNC_OFFSET_MS);
    const publish = () => {
      this.euclidVisualTimers.delete(timerId);
      this.euclidCurrentStep[laneIndex] = stepIndex;
      this.euclidVisualHitCounts[laneIndex] = hitCount;
      this.onStepPositionChange?.([...this.euclidCurrentStep], [...this.euclidVisualHitCounts]);
    };

    let timerId = 0;
    if (visualDelayMs <= 1) {
      publish();
      return;
    }

    timerId = window.setTimeout(publish, visualDelayMs);
    this.euclidVisualTimers.set(timerId, laneIndex);
  }

  private ensureVoiceAnalyser(voice: DrumVoiceType): AnalyserNode {
    const existing = this.voiceAnalysers[voice];
    if (existing) return existing;
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    this.voiceBusGains[voice]?.connect(analyser);
    this.voiceAnalysers[voice] = analyser;
    return analyser;
  }

  getVoiceAnalyser(voice: DrumVoiceType): AnalyserNode | undefined {
    return this.ensureVoiceAnalyser(voice);
  }
  
  setMorphRange(voice: DrumVoiceType, range: { min: number; max: number } | null): void {
    this.morphRanges[voice] = range;
  }

  setParamSHRange(key: string, range: { min: number; max: number } | null): void {
    if (range) {
      this.paramSHRanges.set(key, range);
    } else {
      this.paramSHRanges.delete(key);
    }
  }

  private createNoiseBuffer(): void {
    // Create 1 second of white noise
    const length = this.ctx.sampleRate;
    this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  /**
   * Get the master gain node for stem recording
   * This captures all drum output before it goes to the engine's master
   */
  getMasterGain(): GainNode {
    return this.masterGain;
  }

  getReverbSend(): GainNode {
    return this.reverbSend;
  }

  /** Pre-fader bus: sum of all drum voices BEFORE drumLevel gain.
   *  Used by granular engine for pre-fader send (independent of drum volume slider). */
  getPreFaderBus(): GainNode {
    return this.preFaderBus;
  }

  /** Set the WASM drum worklet node. When set and ready, triggers are forwarded via postMessage. */
  setWasmNode(node: AudioWorkletNode | null, ready: boolean = false): void {
    this.wasmNode = node;
    this.wasmReady = ready;
  }

  /** Mark the WASM drum worklet as ready to receive triggers. */
  setWasmReady(ready: boolean): void {
    this.wasmReady = ready;
  }
  
  updateParams(params: SliderState): void {
    const prevParams = this.params;
    this.params = params;
    const sharedTimingChanged = prevParams.drumEuclidClockSource !== params.drumEuclidClockSource ||
      prevParams.drumEuclidJoinPolicy !== params.drumEuclidJoinPolicy;
    let timingMask = 0;
    for (const [index, keys] of DRUM_EUCLID_TIMING_KEYS.entries()) {
      if (sharedTimingChanged || prevParams[keys.source] !== params[keys.source] ||
          prevParams[keys.join] !== params[keys.join]) {
        const previous = this.euclidPartTiming[index]!;
        const timing = resolvePartTiming(params, 'drum', index + 1);
        if (previous.source !== timing.source || previous.join !== timing.join) {
          this.euclidPartTiming[index] = timing;
          timingMask |= 1 << index;
        }
      }
    }
    
    const now = this.ctx.currentTime;
    const smoothTime = 0.05;
    
    // Update master levels
    this.masterGain.gain.setTargetAtTime(
      params.drumEnabled ? params.drumLevel : 0,
      now,
      smoothTime
    );
    this.reverbSend.gain.setTargetAtTime(
      params.drumEnabled ? params.drumReverbSend : 0,
      now,
      smoothTime
    );
    
    // Update delay parameters
    this.updateDelayParams(params, now, smoothTime);
    
    // Start/stop sequencer scheduler based on enabled state
    if (params.drumEnabled) {
      if (params.drumEuclidMasterEnabled && !this.euclidScheduleTimer) {
        this.startEuclidScheduler();
      } else if (!params.drumEuclidMasterEnabled && this.euclidScheduleTimer) {
        this.stopEuclidScheduler();
      }
    } else {
      this.stopEuclidScheduler();
    }

    const beatTransportChanged = (
      prevParams.transportPrimaryClock !== params.transportPrimaryClock ||
      prevParams.phraseLength !== params.phraseLength ||
      prevParams.sequencerMasterBPM !== params.sequencerMasterBPM ||
      prevParams.transportBarsPerPhrase !== params.transportBarsPerPhrase ||
      prevParams.transportBeatsPerBar !== params.transportBeatsPerBar
    );
    if (this.euclidScheduleTimer && beatTransportChanged) {
      invalidatePendingSequencerResumeBoundaries(this.resumeRuntime);
      this.resetTransportAlignment((params.drumEuclidJoinPolicy ?? 'bar') === 'bar');
    } else if (this.euclidScheduleTimer && timingMask) {
      this.rejoinEuclidParts(timingMask);
    }
  }

  private rejoinEuclidParts(mask: number): void {
    const now = this.ctx.currentTime;
    const wall = Date.now() / 1000;
    const anchors = this.getTransportAnchors();
    const beat = 60 / (getSharedSequencerBpm(this.params) * this.params.drumEuclidTempo);
    invalidatePendingSequencerResumeBoundaries(this.resumeRuntime, mask);
    for (const [index, sequencer] of this.euclidSequencers.entries()) {
      if ((mask & (1 << index)) === 0 || !this.prevLaneEnabled[index]) continue;
      const { source, join } = this.euclidPartTiming[index]!;
      sequencer.stepIndex = 0;
      sequencer.hitCount = 0;
      sequencer.totalStepCount = 0;
      sequencer.evolve.lastEvolveBar = 0;
      this.trigConditionCounters[index] = [];
      sequencer.nextTime = getNextUnscheduledJoinCtxTime(
        source, join, sequencerClockDivisionToSeconds(sequencer.clockDiv, beat),
        this.params, anchors, wall, now, this.euclidLastScheduledAttack[index]!, this.ctx.sampleRate,
      );
    }
  }

  setEuclidEvolveConfigs(configs: Partial<DrumEuclidEvolveConfig>[]): void {
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
    const writeOffset = (value: unknown, fallback: number | 'auto') => {
      if (value === 'auto') return 'auto';
      if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.round(value));
      return fallback;
    };
    const methods = <T extends string>(current: Record<T, boolean>, incoming: unknown): Record<T, boolean> => {
      const next: Record<string, boolean> = { ...current };
      if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
        for (const [key, value] of Object.entries(incoming)) {
          next[key] = value === true;
        }
      }
      return next as Record<T, boolean>;
    };
    const enabledSubLanes = (incoming: unknown, current: string[] | undefined) => (
      Array.isArray(incoming)
        ? incoming.filter((lane): lane is string => typeof lane === 'string')
        : current ? [...current] : undefined
    );
    this.euclidEvolveConfigs = this.euclidEvolveConfigs.map((current, laneIndex) => {
      const incoming = configs[laneIndex] || {};
      const enabledSubs = enabledSubLanes(incoming.enabledSubLanes, current.enabledSubLanes);
      return {
        enabled: incoming.enabled === undefined ? current.enabled : incoming.enabled === true,
        everyBars: typeof incoming.everyBars === 'number' && Number.isFinite(incoming.everyBars)
          ? Math.max(1, Math.round(incoming.everyBars))
          : current.everyBars,
        evolution: typeof incoming.evolution === 'number' && Number.isFinite(incoming.evolution)
          ? clamp(incoming.evolution, 0, 1)
          : current.evolution,
        writeOffset: writeOffset(incoming.writeOffset, current.writeOffset),
        mutationMode: incoming.mutationMode === 'strict' ? 'strict' : incoming.mutationMode === 'biased' ? 'biased' : current.mutationMode,
        methods: methods(current.methods, incoming.methods),
        ...(enabledSubs ? { enabledSubLanes: enabledSubs } : {}),
      };
    });

    this.euclidSequencers = this.euclidSequencers.map((sequencer, laneIndex) =>
      applyEuclidEvolveConfigToSequencer(
        sequencer,
        this.euclidEvolveConfigs[laneIndex] || defaultEvolveConfig(),
      )
    );
  }

  resetEuclidLaneToHome(laneIndex: number): boolean {
    if (laneIndex < 0 || laneIndex >= this.euclidSequencers.length) return false;
    const sequencer = this.euclidSequencers[laneIndex];
    if (!sequencer) return false;
    const restored = resetSequencerToHome(sequencer);
    this.euclidSequencers[laneIndex] = restored;
    this.euclidSwings[laneIndex] = restored.swing;
    this.pushEvolvedOverridesToUI(laneIndex, restored, true);
    return true;
  }

  /** Dice: regenerate a drum lane with fresh random pattern + sub-lane values, capture as new home. */
  diceEuclidLane(laneIndex: number, intensity: number = 1): boolean {
    if (laneIndex < 0 || laneIndex >= this.euclidSequencers.length) return false;
    const seq = this.euclidSequencers[laneIndex];
    if (!seq) return false;
    const rng = seq.rng;
    const steps = seq.trigger.steps;
    const inten = Math.max(0, Math.min(1, intensity));

    // New Euclidean trigger pattern with intensity-scaled hits variation
    const newPattern = generateDicePattern(steps, seq.trigger.hits, rng, inten);
    const newHits = newPattern.filter(Boolean).length;

    // Fresh sub-lane values, blended with current by intensity.
    const expressionSteps = Math.max(1, seq.expression.steps);
    const pitchSteps = Math.max(1, seq.pitch.steps);
    const morphSteps = Math.max(1, seq.morph.steps);
    const distanceSteps = Math.max(1, seq.distance.steps);
    const newVelocities = blendDiceValues(seq.expression.velocities, generateDiceValues(expressionSteps, rng, inten), inten);
    const newPitchOffsets = blendDiceValues(seq.pitch.offsets, generateDicePitchOffsets(pitchSteps, 4, rng, inten), inten).map(Math.round);
    const newMorphValues = blendDiceValues(seq.morph.values, generateDiceValues(morphSteps, rng, inten), inten);
    const newDistanceValues = blendDiceValues(seq.distance.values, generateDiceValues(distanceSteps, rng, inten), inten);
    // Apply to sequencer
    const updated: SequencerState = {
      ...seq,
      trigger: {
        ...seq.trigger,
        hits: newHits,
        pattern: newPattern,
        probability: Array.from({ length: steps }, () => Math.max(0, Math.min(1, 0.55 + rng() * 0.45))),
        ratchet: Array.from({ length: steps }, () => rng() < 0.2 * inten ? 2 + Math.floor(rng() * 3) : 1),
      },
      expression: { ...seq.expression, velocities: newVelocities },
      pitch: { ...seq.pitch, offsets: newPitchOffsets },
      morph: { ...seq.morph, values: newMorphValues },
      distance: { ...seq.distance, values: newDistanceValues },
      evolve: {
        ...seq.evolve,
        home: null, // will be re-captured below
      },
    };

    // Capture new state as home
    updated.evolve.home = captureHomeSnapshot(updated);
    this.captureEuclidLaneRangeHome(laneIndex);
    this.euclidSequencers[laneIndex] = updated;
    this.onEuclidEvolveTrigger?.(laneIndex);
    this.pushEvolvedOverridesToUI(laneIndex, updated);
    return true;
  }

  /** Extract evolved sub-lane values from a SequencerState and push to UI via callback. */
  private pushEvolvedOverridesToUI(laneIndex: number, s: SequencerState, useHomeRanges = false): void {
    if (!this.onEvolveOverridesChanged) return;
    const triggerToggles = [new Map<number, boolean>(), new Map<number, boolean>(), new Map<number, boolean>(), new Map<number, boolean>()];
    const fullPatternMap = new Map<number, boolean>();
    for (let i = 0; i < s.trigger.pattern.length; i++) {
      fullPatternMap.set(i, !!s.trigger.pattern[i]);
    }
    triggerToggles[laneIndex] = fullPatternMap;
    const partial: DrumEvolveOverridesPayload = {
      triggerToggles,
      probability: [null, null, null, null] as (number[] | null)[],
      ratchet: [null, null, null, null] as (number[] | null)[],
      trigCondition: [null, null, null, null],
      expression: [null, null, null, null] as (number[] | null)[],
      pitch: [null, null, null, null] as (number[] | null)[],
      morph: [null, null, null, null] as (number[] | null)[],
      distance: [null, null, null, null] as (number[] | null)[],
      nudge: [null, null, null, null] as (number[] | null)[],
      slice: [null, null, null, null] as (number[] | null)[],
      reverse: [null, null, null, null] as (number[] | null)[],
      expressionRanges: [null, null, null, null],
      morphRanges: [null, null, null, null],
      distanceRanges: [null, null, null, null],
      expressionDirection: [null, null, null, null],
      pitchDirection: [null, null, null, null],
      morphDirection: [null, null, null, null],
      distanceDirection: [null, null, null, null],
      nudgeDirection: [null, null, null, null],
      sliceDirection: [null, null, null, null],
      reverseDirection: [null, null, null, null],
      swing: s.swing,
      subLaneStates: drumEvolvedSubLaneStatePatch(s),
      pitchSettings: [null, null, null, null],
    };
    partial.probability![laneIndex] = [...s.trigger.probability];
    partial.ratchet![laneIndex] = [...s.trigger.ratchet];
    partial.trigCondition![laneIndex] = s.trigger.trigCondition.map((entry) => [entry[0], entry[1]]);
    partial.expression![laneIndex] = [...s.expression.velocities];
    partial.pitch![laneIndex] = [...s.pitch.offsets];
    partial.morph![laneIndex] = [...s.morph.values];
    partial.distance![laneIndex] = [...s.distance.values];
    partial.nudge![laneIndex] = [...s.nudge.values];
    partial.slice![laneIndex] = [...s.slice.values];
    partial.reverse![laneIndex] = [...s.reverse.values];
    partial.expressionRanges![laneIndex] = (useHomeRanges ? this.homeExpressionSubLaneRanges[laneIndex] : this.expressionSubLaneRanges[laneIndex]) ?? null;
    partial.morphRanges![laneIndex] = (useHomeRanges ? this.homeMorphSubLaneRanges[laneIndex] : this.morphSubLaneRanges[laneIndex]) ?? null;
    partial.distanceRanges![laneIndex] = (useHomeRanges ? this.homeDistanceSubLaneRanges[laneIndex] : this.distanceSubLaneRanges[laneIndex]) ?? null;
    partial.pitchSettings![laneIndex] = { mode: s.pitch.mode, root: s.pitch.root, scale: s.pitch.scale };
    partial.expressionDirection![laneIndex] = s.expression.direction;
    partial.pitchDirection![laneIndex] = s.pitch.direction;
    partial.morphDirection![laneIndex] = s.morph.direction;
    partial.distanceDirection![laneIndex] = s.distance.direction;
    partial.nudgeDirection![laneIndex] = s.nudge.direction;
    partial.sliceDirection![laneIndex] = s.slice.direction;
    partial.reverseDirection![laneIndex] = s.reverse.direction;
    this.onEvolveOverridesChanged(laneIndex, partial);
  }

  /** Update per-lane clock divisions from the UI. */
  setEuclidClockDivs(divs: ClockDivision[]): void {
    let changedLanes = 0;
    divs.forEach((div, i) => {
      if (this.euclidClockDivs[i] !== div) changedLanes |= 1 << i;
      this.euclidClockDivs[i] = div;
      if (i < this.euclidSequencers.length && this.euclidSequencers[i]) {
        this.euclidSequencers[i].clockDiv = div;
      }
    });
    if (changedLanes && this.euclidScheduleTimer) {
      this.rejoinEuclidClockDivisions(changedLanes);
    }
  }

  private rejoinEuclidClockDivisions(laneMask: number): void {
    const now = this.ctx.currentTime;
    const nowWallSec = Date.now() / 1000;
    const anchors = this.getTransportAnchors();
    const baseBPM = getSharedSequencerBpm(this.params);
    const tempo = this.params.drumEuclidTempo;
    const beatDuration = 60 / (baseBPM * tempo);
    this.clearEuclidVisualTimers(false, laneMask);
    for (const [laneIndex, sequencer] of this.euclidSequencers.entries()) {
      if ((laneMask & (1 << laneIndex)) === 0) continue;
      const laneStepDuration = sequencerClockDivisionToSeconds(sequencer.clockDiv, beatDuration);
      sequencer.nextTime = getNextBeatGridCtxTime(
        this.euclidPartTiming[laneIndex]!.source,
        laneStepDuration,
        anchors,
        nowWallSec,
        now,
      );
    }
  }

  /** Update per-lane swing amounts from the UI. */
  setEuclidSwings(swings: number[]): void {
    swings.forEach((swing, i) => {
      const normalized = normalizeSequencerSwing(swing, this.euclidSwings[i] ?? 0);
      this.euclidSwings[i] = normalized;
      if (i < this.euclidSequencers.length && this.euclidSequencers[i]) {
        this.euclidSequencers[i].swing = normalized;
      }
    });
  }

  /** Receive full step overrides from the UI (trigger toggles, probability, ratchet, expression, morph, distance). */
  setStepOverrides(overrides: DrumStepOverrides): void {
    this.stepOverrides = {
      triggerToggles: overrides.triggerToggles.map(m => new Map(m)),
      probability: overrides.probability,
      ratchet: overrides.ratchet,
      trigCondition: overrides.trigCondition ?? [null, null, null, null],
      expression: overrides.expression,
      pitch: overrides.pitch ?? [null, null, null, null],
      morph: overrides.morph,
      distance: overrides.distance,
      nudge: overrides.nudge ?? [null, null, null, null],
      slice: overrides.slice ?? [null, null, null, null],
      reverse: overrides.reverse ?? [null, null, null, null],
      expressionDirection: overrides.expressionDirection ?? [null, null, null, null],
      morphDirection: overrides.morphDirection ?? [null, null, null, null],
      distanceDirection: overrides.distanceDirection ?? [null, null, null, null],
      nudgeDirection: overrides.nudgeDirection ?? [null, null, null, null],
      pitchDirection: overrides.pitchDirection ?? [null, null, null, null],
      sliceDirection: overrides.sliceDirection ?? [null, null, null, null],
      reverseDirection: overrides.reverseDirection ?? [null, null, null, null],
      expressionRanges: overrides.expressionRanges ?? [null, null, null, null],
      morphRanges: overrides.morphRanges ?? [null, null, null, null],
      distanceRanges: overrides.distanceRanges ?? [null, null, null, null],
    };
    this.expressionSubLaneRanges = [...(overrides.expressionRanges ?? [null, null, null, null])];
    this.morphSubLaneRanges = [...(overrides.morphRanges ?? [null, null, null, null])];
    this.distanceSubLaneRanges = [...(overrides.distanceRanges ?? [null, null, null, null])];
  }

  /** Set per-lane sub-lane enabled state from the UI. */
  setEuclidSubLaneEnabled(states: Record<string, boolean>[]): void {
    this.subLaneEnabled = states.map(s => ({ ...s }));
  }

  captureEuclidPresetHome(): void {
    if (this.euclidSequencers.length === 0) {
      this.pendingEuclidPresetHomeCapture = true;
      return;
    }
    this.pendingEuclidPresetHomeCapture = false;
    for (let laneIndex = 0; laneIndex < this.euclidSequencers.length; laneIndex += 1) {
      const sequencer = this.euclidSequencers[laneIndex];
      if (!sequencer) continue;
      this.applyEuclidOverridesToSequencer(sequencer, laneIndex);
      sequencer.evolve.home = captureHomeSnapshot(sequencer);
      this.captureEuclidLaneRangeHome(laneIndex);
    }
  }

  captureEuclidLaneHome(laneIndex: number, pitchSettings?: SequencerPitchSettings | null, pitchState?: { steps?: number; direction?: LaneDirection; scaleQuantize?: boolean } | null): void {
    if (this.euclidSequencers.length === 0) {
      this.pendingEuclidPresetHomeCapture = true;
      return;
    }
    const index = Math.max(0, Math.min(this.euclidSequencers.length - 1, Math.trunc(laneIndex)));
    const sequencer = this.euclidSequencers[index];
    if (!sequencer) return;
    this.applyEuclidOverridesToSequencer(sequencer, index);
    if (pitchSettings) {
      sequencer.pitch.mode = pitchSettings.mode;
      sequencer.pitch.root = pitchSettings.root;
      sequencer.pitch.scale = pitchSettings.scale;
    }
    if (typeof pitchState?.steps === 'number' && Number.isFinite(pitchState.steps)) {
      const steps = Math.max(1, Math.min(EUCLIDEAN_STEP_MAX, Math.round(pitchState.steps)));
      if (sequencer.pitch.offsets.length !== steps) {
        const offsets = sequencer.pitch.offsets.slice(0, steps);
        const fallback = offsets[offsets.length - 1] ?? 0;
        while (offsets.length < steps) offsets.push(fallback);
        sequencer.pitch.offsets = offsets;
      }
      sequencer.pitch.steps = steps;
    }
    if (pitchState?.direction === 'forward' || pitchState?.direction === 'reverse' || pitchState?.direction === 'pingpong') {
      sequencer.pitch.direction = pitchState.direction;
    }
    if (typeof pitchState?.scaleQuantize === 'boolean') sequencer.pitch.scaleQuantize = false;
    sequencer.evolve.home = captureHomeSnapshot(sequencer);
    this.captureEuclidLaneRangeHome(index);
  }

  private applyEuclidOverridesToSequencer(sequencer: SequencerState, laneIndex: number): void {
    const laneNumber = laneIndex + 1;
    const state = this.params as unknown as Record<string, unknown>;
    const boundedInt = (key: string, fallback: number, min: number, max: number) => {
      const value = state[key];
      const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
      return Math.max(min, Math.min(max, numeric));
    };
    const unit = (key: string, fallback: number) => {
      const value = state[key];
      return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
    };
    const fallbackPattern = defaultDrumEuclidPattern(laneIndex);
    const patternParams = resolveDrumEuclidPatternParams(
      typeof state[`drumEuclid${laneNumber}Preset`] === 'string' ? String(state[`drumEuclid${laneNumber}Preset`]) : 'custom',
      boundedInt(`drumEuclid${laneNumber}Steps`, fallbackPattern.steps, 1, 64),
      boundedInt(`drumEuclid${laneNumber}Hits`, fallbackPattern.hits, 0, 64),
      boundedInt(`drumEuclid${laneNumber}Rotation`, fallbackPattern.rotation, 0, 63),
    );
    const ov = this.stepOverrides;
    const enabled = this.subLaneEnabled[laneIndex] ?? {};
    sequencer.swing = this.euclidSwings[laneIndex] ?? sequencer.swing;
    sequencer.trigger.steps = patternParams.steps;
    sequencer.trigger.hits = patternParams.hits;
    sequencer.trigger.rotation = patternParams.rotation;
    const laneMidVelocity = (unit(`drumEuclid${laneNumber}VelocityMin`, 0.6) + unit(`drumEuclid${laneNumber}VelocityMax`, 1)) * 0.5;
    if (sequencer.expression.velocities.length !== patternParams.steps) sequencer.expression.velocities = new Array(patternParams.steps).fill(laneMidVelocity);
    sequencer.trigger.probability = ov.probability[laneIndex] ?? new Array(patternParams.steps).fill(1);
    sequencer.trigger.ratchet = ov.ratchet[laneIndex] ?? new Array(patternParams.steps).fill(1);
    sequencer.trigger.trigCondition = ov.trigCondition[laneIndex] ?? new Array(patternParams.steps).fill([1, 1] as [number, number]);
    if (enabled.expression === true && ov.expression[laneIndex]) { sequencer.expression.velocities = ov.expression[laneIndex]!; sequencer.expression.steps = ov.expression[laneIndex]!.length; sequencer.expression.enabled = true; } else sequencer.expression.enabled = false;
    if (enabled.morph === true && ov.morph[laneIndex]) { sequencer.morph.values = ov.morph[laneIndex]!; sequencer.morph.steps = ov.morph[laneIndex]!.length; sequencer.morph.enabled = true; } else sequencer.morph.enabled = false;
    if (enabled.distance === true && ov.distance[laneIndex]) { sequencer.distance.values = ov.distance[laneIndex]!; sequencer.distance.steps = ov.distance[laneIndex]!.length; sequencer.distance.enabled = true; } else sequencer.distance.enabled = false;
    if (enabled.nudge === true && ov.nudge[laneIndex]) { sequencer.nudge.values = ov.nudge[laneIndex]!; sequencer.nudge.steps = ov.nudge[laneIndex]!.length; sequencer.nudge.enabled = true; } else sequencer.nudge.enabled = false;
    if (enabled.pitch === true && ov.pitch[laneIndex]) { sequencer.pitch.offsets = ov.pitch[laneIndex]!; sequencer.pitch.steps = ov.pitch[laneIndex]!.length; sequencer.pitch.enabled = true; } else sequencer.pitch.enabled = false;
    if (enabled.slice === true && ov.slice[laneIndex]) { sequencer.slice.values = ov.slice[laneIndex]!; sequencer.slice.steps = ov.slice[laneIndex]!.length; sequencer.slice.enabled = true; } else sequencer.slice.enabled = false;
    if (enabled.reverse === true && ov.reverse[laneIndex]) { sequencer.reverse.values = ov.reverse[laneIndex]!; sequencer.reverse.steps = ov.reverse[laneIndex]!.length; sequencer.reverse.enabled = true; } else sequencer.reverse.enabled = false;
    sequencer.expression.direction = ov.expressionDirection[laneIndex] ?? sequencer.expression.direction;
    sequencer.morph.direction = ov.morphDirection[laneIndex] ?? sequencer.morph.direction;
    sequencer.distance.direction = ov.distanceDirection[laneIndex] ?? sequencer.distance.direction;
    sequencer.nudge.direction = ov.nudgeDirection[laneIndex] ?? sequencer.nudge.direction;
    sequencer.pitch.direction = ov.pitchDirection[laneIndex] ?? sequencer.pitch.direction;
    sequencer.slice.direction = ov.sliceDirection[laneIndex] ?? sequencer.slice.direction;
    sequencer.reverse.direction = ov.reverseDirection[laneIndex] ?? sequencer.reverse.direction;
    const basePattern = this.getCachedEuclideanPattern(patternParams.steps, patternParams.hits, patternParams.rotation);
    const toggles = ov.triggerToggles[laneIndex];
    sequencer.trigger.pattern = toggles && toggles.size > 0
      ? basePattern.map((value, step) => toggles.has(step) ? toggles.get(step)! : value)
      : basePattern;
  }
  
  /**
   * Update all delay-related parameters
   */
  private updateDelayParams(params: SliderState, now: number, smoothTime: number): void {
    const bpm = getSharedSequencerBpm(params);
    const sharedDelayActive = !!this.sharedDelayInput && !!this.sharedDelayMasterSend;
    
    // Update delay times based on note divisions and BPM
    if (this.delayLeftNode) {
      const timeL = noteToSeconds(params.drumDelayNoteL ?? '1/8d', bpm);
      this.delayLeftNode.delayTime.setTargetAtTime(timeL, now, smoothTime);
    }
    if (this.delayRightNode) {
      const timeR = noteToSeconds(params.drumDelayNoteR ?? '1/4', bpm);
      this.delayRightNode.delayTime.setTargetAtTime(timeR, now, smoothTime);
    }
    
    // Update feedback
    const feedback = params.drumDelayFeedback ?? 0.4;
    if (this.delayFeedbackL) {
      this.delayFeedbackL.gain.setTargetAtTime(feedback, now, smoothTime);
    }
    if (this.delayFeedbackR) {
      this.delayFeedbackR.gain.setTargetAtTime(feedback, now, smoothTime);
    }
    
    // Update filter
    const filterFreq = this.calculateDelayFilterFreq(params.drumDelayFilter ?? 0.5);
    if (this.delayFilterL) {
      this.delayFilterL.frequency.setTargetAtTime(filterFreq, now, smoothTime);
    }
    if (this.delayFilterR) {
      this.delayFilterR.frequency.setTargetAtTime(filterFreq, now, smoothTime);
    }
    
    if (sharedDelayActive && this.sharedDelayMasterSend) {
      const sendLevel = params.drumDelayASend ?? 1;
      this.sharedDelayMasterSend.gain.setTargetAtTime(sendLevel, now, smoothTime);
      this.delayWetGain?.gain.setTargetAtTime(0, now, smoothTime);
      this.delayFeedbackL?.gain.setTargetAtTime(0, now, smoothTime);
      this.delayFeedbackR?.gain.setTargetAtTime(0, now, smoothTime);
    } else if (this.delayWetGain) {
      const wetLevel = (params.drumDelayEnabled ?? false) ? (params.drumDelayMix ?? 0.3) : 0;
      this.delayWetGain.gain.setTargetAtTime(wetLevel, now, smoothTime);
    }
    
    // Update per-voice delay sends
    const voiceTypes: DrumVoiceType[] = ['sub', 'kick', 'click', 'beepHi', 'beepLo', 'noise', 'membrane'];
    for (const voice of voiceTypes) {
      const sendNode = this.delaySends[voice];
      if (sendNode) {
        const sendKey = `drum${voice.charAt(0).toUpperCase() + voice.slice(1)}DelaySend` as keyof SliderState;
        const sendLevel = (params[sendKey] as number) ?? 0;
        sendNode.gain.setTargetAtTime(sendLevel, now, smoothTime);
      }
    }
  }

  start(): void {
    if (!this.params.drumEnabled) return;

    if (this.params.drumEuclidMasterEnabled) {
      this.startEuclidScheduler();
    }
  }

  private rampGainToZero(node: GainNode | null | undefined, now: number, endTime: number): void {
    const param = node?.gain;
    if (!param) return;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(0, endTime);
  }

  softStop(fadeSeconds = 0.18): void {
    if (this.euclidScheduleTimer) {
      clearTimeout(this.euclidScheduleTimer);
      this.euclidScheduleTimer = null;
    }
    this.clearEuclidVisualTimers(true);
    this.prevLaneEnabled = makeDrumEuclidLaneArray(() => false);
    resetSequencerResumeRuntimeState(this.resumeRuntime);
    this.euclidSequencers = [];
    this.onStepPositionChange?.(makeDrumEuclidLaneArray(() => 0), makeDrumEuclidLaneArray(() => 0));

    const now = this.ctx.currentTime;
    const endTime = now + Math.max(0.01, fadeSeconds);
    this.rampGainToZero(this.masterGain, now, endTime);
    this.rampGainToZero(this.reverbSend, now, endTime);
    this.rampGainToZero(this.sharedDelayMasterSend, now, endTime);
    for (const sendNode of Object.values(this.delaySends)) {
      this.rampGainToZero(sendNode, now, endTime);
    }
  }
  
  stop(): void {
    this.stopEuclidScheduler();
  }
  
  // ═══════════════════════════════════════════════════════════════════════════
  // PER-HIT VARIATION & DISTANCE HELPERS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Compute correlated per-hit micro-variation jitter multipliers.
   * Uses triangular distribution (rng()+rng()-1) so most hits cluster near nominal
   * with occasional larger deviations, mimicking natural percussion.
   * A single bipolar offset drives all multipliers in a correlated "distance" model:
   * positive = closer/brighter/snappier, negative = farther/darker/softer.
   */
  private computeVariation(variation: number): {
    vLevel: number; vDecay: number; vPitch: number;
    vBright: number; vAttack: number; vExcite: number;
  } {
    if (variation < 0.001) {
      return { vLevel: 1, vDecay: 1, vPitch: 1, vBright: 1, vAttack: 1, vExcite: 1 };
    }
    const offset = (this.rng() + this.rng() - 1) * variation;
    return {
      vLevel:   1 + offset * 0.60,         // ±60% amplitude
      vDecay:   1 + offset * 0.40,         // ±40% decay time
      vPitch:   1 + offset * 0.02,         // ±2% (~32 cents)
      vBright:  1 + offset * 0.80,         // ±80% filter cutoff / Q
      vAttack:  1 / (1 + offset * 0.60),   // inverse — louder hits = shorter attack
      vExcite:  1 + offset * 0.80,         // ±80% excitation burst length
    };
  }

  /**
   * Apply "distance" macro — a static dampening that darkens, softens, and smooths
   * Strike-position macro: 0.0 = dead center, 0.5 = neutral, 1.0 = edge of head.
   * Bipolar model matching prototype option2:
   * Center: more body/fundamental, longer decay, darker, rounder attack
   * Edge:   thinner, shorter decay, brighter, sharper attack, more overtones
   * Returns multiplier struct that stacks with the voice's existing parameters.
   */
  private computeDistance(distance: number): {
    dLevel: number; dDecay: number; dBright: number;
    dAttack: number; dTransient: number; dBody: number; t: number;
  } {
    const t = (distance - 0.5) * 2;  // -1 (center) to +1 (edge), 0 = neutral
    if (Math.abs(t) < 0.01) {
      return { dLevel: 1, dDecay: 1, dBright: 1, dAttack: 1, dTransient: 1, dBody: 1, t: 0 };
    }

    // Logarithmic brightness curve: log-compression prevents runaway
    const dBright = t >= 0
      ? 1 + Math.log2(1 + t) * 1.1
      : 1 / (1 + Math.log2(1 + Math.abs(t)) * 3.5);

    return {
      dLevel:     1 - t * 0.4,
      dDecay:     t >= 0 ? 1 - t * 0.8 : 1 + Math.abs(t) * 7.0,
      dBright,
      dAttack:    t >= 0 ? 1 - t * 0.55 : 1 + Math.abs(t) * 1.0,
      dTransient: 1 + t * 0.85,
      dBody:      t >= 0 ? 1 - t * 0.6 : 1 + Math.abs(t) * 1.2,
      t,
    };
  }

  // ── Centralized cl/ed (center-loosen / edge-dampen) coefficients ──
  // Per-voice parameter modifiers for strike-position Distance macro.
  private static readonly CL_ED: Record<string, Record<string, [number, number, 'mul' | 'add']>> = {
    sub:      { drive: [-0.6, 0.4, 'mul'] },
    kick:     { pitchDecay: [0.8, -0.35, 'mul'], tail: [0.3, -0.15, 'add'] },
    click:    { resonance: [0.8, -0.5, 'mul'] },
    beepHi:   { bright: [0.6, 0.4, 'add'], shimmer: [0.4, 0, 'add'], feedback: [0.3, 0, 'add'] },
    beepLo:   { modalQ: [0.7, -0.5, 'mul'], modalGain: [0.5, 0, 'mul'] },
    noise:    { bright: [0.7, -0.7, 'add'], formant: [0.35, 0, 'add'], density: [0.4, -0.5, 'mul'] },
    membrane: { tension: [0.3, 0, 'add'], wireMix: [0.3, -0.2, 'add'], wireDecay: [0.35, 0, 'add'] },
  };

  /** Apply center-loosen / edge-dampen modifier to a value based on distance t. */
  private clEd(val: number, t: number, cfg: [number, number, 'mul' | 'add']): number {
    const cl = Math.max(0, -t), ed = Math.max(0, t);
    const [c, e, mode] = cfg;
    return mode === 'mul' ? val * (1 + cl * c) * (1 + ed * e) : val + cl * c + ed * e;
  }

  private getClEdConfig(voice: keyof typeof DrumSynth.CL_ED, param: string): [number, number, 'mul' | 'add'] {
    const voiceConfig = DrumSynth.CL_ED[voice];
    const config = voiceConfig?.[param];
    if (!config) {
      throw new Error(`Missing CL_ED config for ${voice}.${param}`);
    }
    return config;
  }

  /**
   * Sample a random value from a S&H range for any param key.
   * Returns the sampled value, or undefined if no range is set.
   */
  private sampleSHParam(key: string, voice: DrumVoiceType): number | undefined {
    const range = this.paramSHRanges.get(key);
    if (!range) return undefined;
    const value = range.min + Math.random() * (range.max - range.min);
    if (this.onParamSHTrigger) {
      const normalizedPos = range.max > range.min
        ? (value - range.min) / (range.max - range.min)
        : 0.5;
      this.onParamSHTrigger(voice, key, normalizedPos);
    }
    return value;
  }

  private sampleTriggerMorphValue(voice: DrumVoiceType): number | undefined {
    const range = this.morphRanges[voice];
    if (this.triggerMorphOverride !== null) {
      return this.triggerMorphOverride;
    }
    if (!range) return undefined;
    const morphValue = range.min + Math.random() * (range.max - range.min);
    if (this.onMorphTrigger) {
      const normalizedPos = range.max > range.min
        ? (morphValue - range.min) / (range.max - range.min)
        : 0.5;
      this.onMorphTrigger(voice, normalizedPos);
    }
    return morphValue;
  }

  private sampleTriggerDistanceValue(voice: DrumVoiceType): number | undefined {
    if (this.triggerDistanceOverride !== null) return this.triggerDistanceOverride;
    return this.sampleSHParam(DrumSynth.DISTANCE_PARAM_KEY[voice], voice);
  }

  private sampleGenericTriggerParamOverrides(
    voice: DrumVoiceType,
    mode: 'full' | 'worklet',
  ): Record<string, number> {
    const prefix = DrumSynth.VOICE_PARAM_PREFIX[voice];
    const distanceKey = DrumSynth.DISTANCE_PARAM_KEY[voice];
    const variationKey = DrumSynth.VARIATION_PARAM_KEY[voice];
    const overrides: Record<string, number> = {};

    for (const key of this.paramSHRanges.keys()) {
      if (!key.startsWith(prefix) || key === distanceKey || key === variationKey) continue;
      const sampled = this.sampleSHParam(key, voice);
      if (sampled === undefined) continue;
      if (mode === 'worklet') {
        const rest = key.slice(prefix.length);
        if (!rest) continue;
        const paramName = rest.charAt(0).toLowerCase() + rest.slice(1);
        overrides[paramName] = sampled;
      } else {
        overrides[key] = sampled;
      }
    }

    return overrides;
  }

  /**
   * Resolve per-trigger distance value:
   * 1. triggerDistanceOverride (from sub-lane sequencer)
   * 2. S&H range random sample (generic paramSHRanges)
   * 3. fallback value from params/morphed
   */
  private resolveDistance(voice: DrumVoiceType, _distKey: string, fallback: number): number {
    return this.sampleTriggerDistanceValue(voice) ?? fallback;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VOICE TRIGGER METHODS
  // ═══════════════════════════════════════════════════════════════════════════
  
  private static readonly VOICE_TYPE_INDEX: Record<DrumVoiceType, number> = {
    sub: 0, kick: 1, click: 2, beepHi: 3, beepLo: 4, noise: 5, membrane: 6,
  };

  triggerVoice(voice: DrumVoiceType, velocity: number = 0.8, time?: number): void {
    const t = time ?? this.ctx.currentTime;

    // WASM path: forward trigger + overrides to drum worklet
    if (this.wasmReady && this.wasmNode) {
      const port = this.wasmNode.port;
      const sampleOffset = Math.max(0, Math.round((t - this.ctx.currentTime) * this.ctx.sampleRate));
      const morphValue = this.sampleTriggerMorphValue(voice);
      const distanceValue = this.sampleTriggerDistanceValue(voice);
      const sampledVoiceParams = this.sampleGenericTriggerParamOverrides(voice, 'worklet');
      if (Object.keys(sampledVoiceParams).length > 0) {
        port.postMessage({ type: 'params', voice, params: sampledVoiceParams });
      }
      // Send per-trigger overrides
      if (morphValue !== undefined || distanceValue !== undefined ||
          this.triggerPitchOverride !== null || this.triggerRatchetDecayCap < Infinity ||
          this.triggerRatchetAttackCap < Infinity) {
        port.postMessage({
          type: 'overrides',
          morph: morphValue,
          distance: distanceValue,
          pitch: this.triggerPitchOverride,
          ratchetDecayCap: this.triggerRatchetDecayCap < Infinity ? this.triggerRatchetDecayCap : undefined,
          ratchetAttackCap: this.triggerRatchetAttackCap < Infinity ? this.triggerRatchetAttackCap : undefined,
        });
      }
      port.postMessage({
        type: 'trigger',
        voiceType: DrumSynth.VOICE_TYPE_INDEX[voice],
        velocity,
        sampleOffset,
      });
      // UI notification still needed
      if (this.onDrumTrigger) this.onDrumTrigger(voice, velocity);
      return;
    }

    // ── Voice pool management: evict expired, steal oldest if at capacity ──
    const pool = this.voicePools[voice];
    const maxPoly = DrumSynth.VOICE_POOL_MAX[voice];
    const now = this.ctx.currentTime;

    // Remove expired entries
    for (let i = pool.length - 1; i >= 0; i--) {
      const pooledVoice = pool[i];
      if (!pooledVoice) continue;
      if (pooledVoice.endTime <= now) {
        try { pooledVoice.outGain.disconnect(); } catch { /* already disconnected */ }
        pool.splice(i, 1);
      }
    }

    // Steal oldest if at capacity — fast-fade to avoid click
    while (pool.length >= maxPoly) {
      const oldest = pool.shift();
      if (oldest?.outGain) {
        try {
          oldest.outGain.gain.cancelScheduledValues(now);
          oldest.outGain.gain.setValueAtTime(oldest.outGain.gain.value, now);
          oldest.outGain.gain.linearRampToValueAtTime(0, now + 0.005);
          // Schedule disconnect after fade completes
          const g = oldest.outGain;
          setTimeout(() => { try { g.disconnect(); } catch { /* ok */ } }, 50);
        } catch { /* ok */ }
      }
    }

    // Create wrapper gain for pool tracking (trigger outputs connect to this)
    const poolGain = this.ctx.createGain();
    poolGain.gain.value = 1;
    poolGain.connect(this.voiceBusGains[voice] ?? this.preFaderBus);
    this.triggerTarget = poolGain;

    const entry = { outGain: poolGain, endTime: now + 12 }; // default 12s, updated below
    pool.push(entry);

    switch (voice) {
      case 'sub':
        this.triggerSub(velocity, t);
        break;
      case 'kick':
        this.triggerKick(velocity, t);
        break;
      case 'click':
        this.triggerClick(velocity, t);
        break;
      case 'beepHi':
        this.triggerBeepHi(velocity, t);
        break;
      case 'beepLo':
        this.triggerBeepLo(velocity, t);
        break;
      case 'noise':
        this.triggerNoise(velocity, t);
        break;
      case 'membrane':
        this.triggerMembrane(velocity, t);
        break;
    }

    // Update pool entry endTime from the latest transient node group (just registered by the trigger method)
    const lastGroup = this.transientNodeGroups[this.transientNodeGroups.length - 1];
    if (lastGroup) {
      entry.endTime = lastGroup.expiresAt;
    }
    
    // Notify UI
    if (this.onDrumTrigger) {
      this.onDrumTrigger(voice, velocity, t);
    }
  }
  
  // ─── Phase 1b helpers: centralized morph, envelope, and routing ───

  /**
   * Resolve per-trigger morph and merge any generic sampled drum-param overrides
   * for this voice before the trigger method reads its params.
   */
  private resolveMorph(voice: DrumVoiceType): Record<string, unknown> {
    const morphValue = this.sampleTriggerMorphValue(voice);
    const morphed = (morphValue !== undefined)
      ? getMorphedParams(this.params, voice, morphValue)
      : {};
    const sampledParams = this.sampleGenericTriggerParamOverrides(voice, 'full');
    return { ...morphed, ...sampledParams };
  }

  /**
   * Standard Attack–Decay amplitude envelope (attack check at 0.5 ms).
   * Covers ~14 identical instances across trigger methods.
   */
  private applyADEnvelope(
    gain: GainNode, time: number, attack: number, peak: number, decay: number,
  ): void {
    if (attack > 0.0005) {
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(peak, time + attack);
      gain.gain.exponentialRampToValueAtTime(0.001, time + attack + decay);
    } else {
      gain.gain.setValueAtTime(peak, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + decay);
    }
  }

  /**
   * Route an audio node to triggerTarget, optionally to reverbSend, and to
   * the voice-specific delay send (if wired).
   */
  private routeOutput(
    node: AudioNode, voice: DrumVoiceType, reverb = true,
  ): void {
    node.connect(this.triggerTarget);
    if (reverb) node.connect(this.reverbSend);
    if (this.delaySends[voice]) node.connect(this.delaySends[voice]!);
  }

  /**
   * Voice 1: Sub - Deep sine/triangle pulse with drive and sub-octave
   * New params: shape, pitchEnv, pitchDecay, drive, sub
   */
  private triggerSub(velocity: number, time: number): void {
    const p = this.params;
    
    // Per-trigger morph randomization
    const morphed = this.resolveMorph('sub');
    
    // Use morphed values if available, otherwise fall back to direct params
    const freq = (morphed.drumSubFreq as number) ?? p.drumSubFreq;
    const decay = (morphed.drumSubDecay as number) ?? p.drumSubDecay;
    const level = (morphed.drumSubLevel as number) ?? p.drumSubLevel;
    const tone = (morphed.drumSubTone as number) ?? p.drumSubTone;
    const shape = (morphed.drumSubShape as number) ?? p.drumSubShape ?? 0;
    const pitchEnv = (morphed.drumSubPitchEnv as number) ?? p.drumSubPitchEnv ?? 0;
    const pitchDecayTime = (morphed.drumSubPitchDecay as number) ?? p.drumSubPitchDecay ?? 50;
    const driveRaw = (morphed.drumSubDrive as number) ?? p.drumSubDrive ?? 0;
    const subOctave = (morphed.drumSubSub as number) ?? p.drumSubSub ?? 0;
    const attack = ((morphed.drumSubAttack as number) ?? p.drumSubAttack ?? 0) / 1000;
    const variation = this.sampleSHParam('drumSubVariation', 'sub') ?? (morphed.drumSubVariation as number) ?? p.drumSubVariation ?? 0;
    const distance = this.resolveDistance('sub', 'drumSubDistance', (morphed.drumSubDistance as number) ?? p.drumSubDistance ?? 0.5);
    
    // Per-hit micro-variation (correlated jitter) + distance macro (strike-position)
    const v = this.computeVariation(variation);
    const d = this.computeDistance(distance);
    // Center: less drive saturation; Edge: more drive harmonics
    const drive = this.clEd(driveRaw, d.t, this.getClEdConfig('sub', 'drive'));
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    // Wave shape: 0 = sine, 0.5 = triangle, 1 = saw-like
    if (shape < 0.33) {
      osc.type = 'sine';
    } else if (shape < 0.66) {
      osc.type = 'triangle';
    } else {
      osc.type = 'sawtooth';
    }
    
    // Pitch envelope (variation: slight pitch jitter)
    const effFreq = freq * v.vPitch * this.getPitchTuningRatio();
    const startFreq = effFreq * Math.pow(2, pitchEnv / 12);
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(effFreq, time + pitchDecayTime / 1000);
    
    // Add subtle harmonics based on tone parameter
    // Distance reduces tone brightness
    const effTone = tone * d.dBright;
    let osc2: OscillatorNode | null = null;
    let gain2: GainNode | null = null;
    if (effTone > 0.05) {
      osc2 = this.ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = effFreq * 2; // Octave up
      gain2 = this.ctx.createGain();
      gain2.gain.value = effTone * 0.3 * velocity * level * v.vLevel * d.dLevel;
    }
    
    // Sub-octave oscillator for extra weight
    let subOsc: OscillatorNode | null = null;
    let subGain: GainNode | null = null;
    if (subOctave > 0.05) {
      subOsc = this.ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = effFreq / 2; // Octave down
      subGain = this.ctx.createGain();
      subGain.gain.value = subOctave * 0.5 * velocity * level * v.vLevel * d.dLevel;
    }
    
    // Waveshaper for drive/saturation
    const effDrive = drive;
    let waveshaper: WaveShaperNode | null = null;
    if (effDrive > 0.05) {
      waveshaper = this.ctx.createWaveShaper();
      const driveAmount = effDrive * 10;
      waveshaper.curve = this.getWaveshaperCurve(driveAmount);
      waveshaper.oversample = '2x';
    }
    
    // Envelope: attack ramp + exponential decay
    // Variation and distance affect level, decay time, and attack softness
    const outputLevel = velocity * level * v.vLevel * d.dLevel;
    const decayTime = Math.min((decay / 1000) * v.vDecay * d.dDecay, this.triggerRatchetDecayCap);
    const effAttack = Math.min(Math.max(0.0001, attack * v.vAttack * d.dAttack), this.triggerRatchetAttackCap);
    this.applyADEnvelope(gain, time, effAttack, outputLevel, decayTime);
    
    const envDuration = effAttack + decayTime;
    
    // Connect chain
    if (waveshaper) {
      osc.connect(waveshaper);
      waveshaper.connect(gain);
    } else {
      osc.connect(gain);
    }
    this.routeOutput(gain, 'sub');
    
    osc.start(time);
    osc.stop(time + envDuration + 0.01);
    
    if (osc2 && gain2) {
      this.applyADEnvelope(gain2, time, effAttack, effTone * 0.3 * velocity * level * v.vLevel * d.dLevel, decayTime * 0.7);
      osc2.connect(gain2);
      this.routeOutput(gain2, 'sub', false);
      osc2.start(time);
      osc2.stop(time + envDuration + 0.01);
    }
    
    if (subOsc && subGain) {
      this.applyADEnvelope(subGain, time, effAttack, subOctave * 0.5 * velocity * level * v.vLevel * d.dLevel, decayTime * 1.2);
      subOsc.connect(subGain);
      this.routeOutput(subGain, 'sub', false);
      subOsc.start(time);
      subOsc.stop(time + envDuration + 0.02);
    }

    // Track all transient nodes for cleanup on dispose
    this.trackTransientNodes(envDuration + 0.5, osc, gain, waveshaper, osc2, gain2, subOsc, subGain);
  }

  /**
   * New params: body, punch, tail, tone
   */
  private triggerKick(velocity: number, time: number): void {
    const p = this.params;
    
    // Per-trigger morph randomization
    const morphed = this.resolveMorph('kick');
    
    // Use morphed values if available
    const freq = (morphed.drumKickFreq as number) ?? p.drumKickFreq;
    const pitchEnv = (morphed.drumKickPitchEnv as number) ?? p.drumKickPitchEnv;
    const pitchDecayRaw = ((morphed.drumKickPitchDecay as number) ?? p.drumKickPitchDecay) / 1000;
    const decay = ((morphed.drumKickDecay as number) ?? p.drumKickDecay) / 1000;
    const level = (morphed.drumKickLevel as number) ?? p.drumKickLevel;
    const click = (morphed.drumKickClick as number) ?? p.drumKickClick;
    const bodyRaw = (morphed.drumKickBody as number) ?? p.drumKickBody ?? 0.5;
    const punch = (morphed.drumKickPunch as number) ?? p.drumKickPunch ?? 0.5;
    const tailRaw = (morphed.drumKickTail as number) ?? p.drumKickTail ?? 0;
    const tone = (morphed.drumKickTone as number) ?? p.drumKickTone ?? 0;
    const attack = ((morphed.drumKickAttack as number) ?? p.drumKickAttack ?? 0) / 1000;
    const variation = this.sampleSHParam('drumKickVariation', 'kick') ?? (morphed.drumKickVariation as number) ?? p.drumKickVariation ?? 0;
    const distance = this.resolveDistance('kick', 'drumKickDistance', (morphed.drumKickDistance as number) ?? p.drumKickDistance ?? 0.5);
    
    // Per-hit micro-variation + distance macro (strike-position)
    const v = this.computeVariation(variation);
    const d = this.computeDistance(distance);
    // Center: pitch sweep extends; Edge: tighter sweep
    const pitchDecay = Math.min(0.5, this.clEd(Math.max(0.01, pitchDecayRaw), d.t, this.getClEdConfig('kick', 'pitchDecay')));
    // Center: more body resonance; Edge: thinner
    const body = bodyRaw * d.dBody;
    // Center: more sub sustain tail; Edge: tighter
    const tail = Math.max(0, this.clEd(tailRaw, d.t, this.getClEdConfig('kick', 'tail')));
    const effAttack = Math.min(Math.max(0.0001, attack * v.vAttack * d.dAttack), this.triggerRatchetAttackCap);
    const effDecay = Math.min(decay * v.vDecay * d.dDecay, this.triggerRatchetDecayCap);
    const effFreq = freq * v.vPitch * this.getPitchTuningRatio();
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.type = 'sine';
    
    // Pitch envelope: start high, sweep down to base frequency
    const effPunch = punch * d.dTransient;
    const punchMultiplier = 0.5 + effPunch * 1.5;
    const startFreq = effFreq * Math.pow(2, (pitchEnv * punchMultiplier) / 12);
    
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(effFreq, time + pitchDecay);
    
    // Click transient (high-frequency burst for attack) — distance reduces click
    const effClick = click * d.dTransient * v.vBright;
    let clickOsc: OscillatorNode | null = null;
    let clickGain: GainNode | null = null;
    if (effClick > 0.05) {
      clickOsc = this.ctx.createOscillator();
      clickOsc.type = 'triangle';
      clickOsc.frequency.value = (3000 + effPunch * 2000) * d.dBright;
      clickGain = this.ctx.createGain();
      const clickLevel = effClick * velocity * level * 0.5 * v.vLevel * d.dLevel;
      clickGain.gain.setValueAtTime(clickLevel, time);
      clickGain.gain.exponentialRampToValueAtTime(0.001, time + 0.005);
    }
    
    // Body layer - adds mid-frequency content
    let bodyOsc: OscillatorNode | null = null;
    let bodyGain: GainNode | null = null;
    let bodyFilter: BiquadFilterNode | null = null;
    if (body > 0.1) {
      bodyOsc = this.ctx.createOscillator();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.value = effFreq * 1.5;
      bodyFilter = this.ctx.createBiquadFilter();
      bodyFilter.type = 'lowpass';
      bodyFilter.frequency.value = effFreq * 4 * d.dBright;
      bodyGain = this.ctx.createGain();
      const bodyLevel = body * velocity * level * 0.4 * v.vLevel * d.dLevel;
      bodyGain.gain.setValueAtTime(bodyLevel, time);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, time + effDecay * 0.6);
    }
    
    // Tail layer - adds sustain/room feel
    let tailSource: AudioBufferSourceNode | null = null;
    let tailFilter: BiquadFilterNode | null = null;
    let tailGain: GainNode | null = null;
    if (tail > 0.1 && this.noiseBuffer) {
      tailSource = this.ctx.createBufferSource();
      tailSource.buffer = this.noiseBuffer;
      tailFilter = this.ctx.createBiquadFilter();
      tailFilter.type = 'lowpass';
      tailFilter.frequency.value = effFreq * 2 * d.dBright;
      tailFilter.Q.value = 2;
      tailGain = this.ctx.createGain();
      const tailLevel = tail * velocity * level * 0.2 * v.vLevel * d.dLevel;
      tailGain.gain.setValueAtTime(0, time);
      tailGain.gain.linearRampToValueAtTime(tailLevel, time + effDecay * 0.1);
      tailGain.gain.exponentialRampToValueAtTime(0.001, time + effDecay * 1.5);
    }
    
    // Tone adds harmonic distortion (distance reduces)
    const effTone = tone * d.dBright;
    let waveshaper: WaveShaperNode | null = null;
    if (effTone > 0.05) {
      waveshaper = this.ctx.createWaveShaper();
      const driveAmount = effTone * 5;
      waveshaper.curve = this.getWaveshaperCurve(driveAmount);
    }
    
    // Amplitude envelope
    const outputLevel = velocity * level * v.vLevel * d.dLevel;
    this.applyADEnvelope(gain, time, effAttack, outputLevel, effDecay);
    
    const kickEnvDuration = effAttack + effDecay;
    
    // Connect main chain
    if (waveshaper) {
      osc.connect(waveshaper);
      waveshaper.connect(gain);
    } else {
      osc.connect(gain);
    }
    this.routeOutput(gain, 'kick');
    
    osc.start(time);
    osc.stop(time + kickEnvDuration + 0.01);
    
    if (clickOsc && clickGain) {
      clickOsc.connect(clickGain);
      this.routeOutput(clickGain, 'kick', false);
      clickOsc.start(time);
      clickOsc.stop(time + 0.01);
    }
    
    if (bodyOsc && bodyFilter && bodyGain) {
      bodyOsc.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      this.routeOutput(bodyGain, 'kick', false);
      bodyOsc.start(time);
      bodyOsc.stop(time + kickEnvDuration + 0.01);
    }
    
    if (tailSource && tailFilter && tailGain) {
      tailSource.connect(tailFilter);
      tailFilter.connect(tailGain);
      this.routeOutput(tailGain, 'kick');
      tailSource.start(time);
      tailSource.stop(time + kickEnvDuration * 1.5 + 0.01);
    }

    // Track all transient nodes for cleanup on dispose
    this.trackTransientNodes(kickEnvDuration * 1.5 + 0.5, osc, gain, waveshaper, clickOsc, clickGain, bodyOsc, bodyFilter, bodyGain, tailSource, tailFilter, tailGain);
  }

  /**
   * New params: pitch, pitchEnv, mode, grainCount, grainSpread, stereoWidth
   */
  private triggerClick(velocity: number, time: number): void {
    const p = this.params;
    
    if (!this.noiseBuffer) return;
    
    // Per-trigger morph randomization
    const morphed = this.resolveMorph('click');
    
    // Use morphed values if available
    const decay = ((morphed.drumClickDecay as number) ?? p.drumClickDecay) / 1000;
    const filterFreq = (morphed.drumClickFilter as number) ?? p.drumClickFilter;
    const tone = (morphed.drumClickTone as number) ?? p.drumClickTone;
    const level = (morphed.drumClickLevel as number) ?? p.drumClickLevel;
    const resonance = (morphed.drumClickResonance as number) ?? p.drumClickResonance;
    const pitch = (morphed.drumClickPitch as number) ?? p.drumClickPitch ?? 2000;
    const pitchEnv = (morphed.drumClickPitchEnv as number) ?? p.drumClickPitchEnv ?? 0;
    const mode = (morphed.drumClickMode as string) ?? p.drumClickMode ?? 'impulse';
    const grainCount = (morphed.drumClickGrainCount as number) ?? p.drumClickGrainCount ?? 1;
    const grainSpread = (morphed.drumClickGrainSpread as number) ?? p.drumClickGrainSpread ?? 0;
    const stereoWidth = (morphed.drumClickStereoWidth as number) ?? p.drumClickStereoWidth ?? 0;
    const exciterColor = (morphed.drumClickExciterColor as number) ?? p.drumClickExciterColor ?? 0;
    const attack = ((morphed.drumClickAttack as number) ?? p.drumClickAttack ?? 0) / 1000;
    const variation = this.sampleSHParam('drumClickVariation', 'click') ?? (morphed.drumClickVariation as number) ?? p.drumClickVariation ?? 0;
    const distance = this.resolveDistance('click', 'drumClickDistance', (morphed.drumClickDistance as number) ?? p.drumClickDistance ?? 0.5);
    
    // Per-hit micro-variation + distance macro (strike-position)
    const v = this.computeVariation(variation);
    const d = this.computeDistance(distance);
    
    const outputLevel = Math.min(1, velocity * level * v.vLevel * d.dLevel);
    const effDecay = Math.min(decay * v.vDecay * d.dDecay, this.triggerRatchetDecayCap);
    const effFilterFreq = filterFreq * v.vBright * d.dBright;
    const effResonance = this.clEd(resonance * v.vBright, d.t, this.getClEdConfig('click', 'resonance'));
    const effAttack = Math.min(Math.max(0.0001, attack * v.vAttack * d.dAttack), this.triggerRatchetAttackCap);
    const effTone = tone * d.dBright;
    const effPitch = pitch * v.vPitch * this.getPitchTuningRatio();
    
    // Continuous exciter color mode: crossfade between impulse (0) and noise (1)
    // This overrides the discrete mode switch when exciterColor is active
    if (exciterColor > 0.01 && mode !== 'granular') {
      this.triggerClickContinuous(time, outputLevel, effDecay, effFilterFreq, effResonance, effTone, effPitch, pitchEnv, exciterColor, effAttack);
      return;
    }
    
    // Different synthesis modes (discrete, original behavior)
    switch (mode) {
      case 'impulse':
        this.triggerClickImpulse(time, outputLevel, effDecay, effFilterFreq, effResonance, effTone, effAttack);
        break;
      case 'noise':
        this.triggerClickNoise(time, outputLevel, effDecay, effFilterFreq, effResonance, effTone, effAttack);
        break;
      case 'tonal':
        this.triggerClickTonal(time, outputLevel, effDecay, effPitch, pitchEnv, effFilterFreq, effAttack);
        break;
      case 'granular':
        this.triggerClickGranular(time, outputLevel, effDecay, grainCount, grainSpread, effFilterFreq, stereoWidth, effAttack);
        break;
      default:
        this.triggerClickImpulse(time, outputLevel, effDecay, effFilterFreq, effResonance, effTone, effAttack);
    }
  }
  
  /** Click mode: Impulse - very short sharp transient */
  private triggerClickImpulse(
    time: number, level: number, decay: number, 
    filterFreq: number, resonance: number, tone: number, attack: number
  ): void {
    if (!this.noiseBuffer) return;
    
    const source = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    
    source.buffer = this.noiseBuffer;
    
    // Highpass filter for sharp digital character
    filter.type = 'highpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 0.5 + resonance * 15;
    
    // Shorter decay for impulse feel
    const actualDecay = decay * (0.1 + tone * 0.2);
    
    this.applyADEnvelope(gain, time, attack, level, actualDecay);
    
    source.connect(filter);
    filter.connect(gain);
    this.routeOutput(gain, 'click');
    
    source.start(time);
    source.stop(time + attack + actualDecay + 0.01);

    this.trackTransientNodes(attack + actualDecay + 0.5, source, filter, gain);
  }
  
  /** Click mode: Noise - longer filtered noise burst */
  private triggerClickNoise(
    time: number, level: number, decay: number,
    filterFreq: number, resonance: number, tone: number, attack: number
  ): void {
    if (!this.noiseBuffer) return;
    
    const source = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    
    source.buffer = this.noiseBuffer;
    
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1 + resonance * 10;
    
    const actualDecay = decay * (0.5 + tone * 0.5);
    
    this.applyADEnvelope(gain, time, attack, level, actualDecay);
    
    source.connect(filter);
    filter.connect(gain);
    this.routeOutput(gain, 'click');
    
    source.start(time);
    source.stop(time + attack + actualDecay + 0.01);

    this.trackTransientNodes(attack + actualDecay + 0.5, source, filter, gain);
  }
  
  /** Click mode: Tonal - pitched sine click with pitch envelope */
  private triggerClickTonal(
    time: number, level: number, decay: number,
    pitch: number, pitchEnv: number, filterFreq: number, attack: number
  ): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    
    osc.type = 'sine';
    
    // Apply pitch envelope
    const startPitch = pitch * Math.pow(2, pitchEnv / 12);
    osc.frequency.setValueAtTime(startPitch, time);
    osc.frequency.exponentialRampToValueAtTime(pitch, time + decay * 0.3);
    
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    
    this.applyADEnvelope(gain, time, attack, level, decay);
    
    osc.connect(filter);
    filter.connect(gain);
    this.routeOutput(gain, 'click');
    
    osc.start(time);
    osc.stop(time + attack + decay + 0.01);

    this.trackTransientNodes(attack + decay + 0.5, osc, filter, gain);
  }
  
  /** Click mode: Granular - multiple micro-hits spread in time */
  private triggerClickGranular(
    time: number, level: number, decay: number,
    grainCount: number, grainSpread: number, filterFreq: number, stereoWidth: number, attack: number
  ): void {
    if (!this.noiseBuffer) return;
    
    const spreadTime = grainSpread / 1000;
    const grainLevel = level / Math.sqrt(grainCount);
    
    for (let i = 0; i < grainCount; i++) {
      const grainTime = time + this.rng() * spreadTime;
      const grainDecay = decay * (0.5 + this.rng() * 0.5);
      
      const source = this.ctx.createBufferSource();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      const panner = this.ctx.createStereoPanner();
      
      source.buffer = this.noiseBuffer;
      
      filter.type = 'highpass';
      filter.frequency.value = filterFreq * (0.8 + this.rng() * 0.4);
      filter.Q.value = 2;
      
      // Stereo spread
      panner.pan.value = (this.rng() * 2 - 1) * stereoWidth;
      
      this.applyADEnvelope(gain, grainTime, attack, grainLevel, grainDecay);
      
      source.connect(filter);
      filter.connect(gain);
      gain.connect(panner);
      this.routeOutput(panner, 'click');
      
      source.start(grainTime);
      source.stop(grainTime + attack + grainDecay + 0.01);

      this.trackTransientNodes(spreadTime + attack + decay + 0.5, source, filter, gain, panner);
    }
  }

  /**
   * Click mode: Continuous exciter — crossfades between impulse noise (0)
   * through tonal click (0.5) to filtered noise burst (1.0).
   * Replaces discrete mode switching with a single continuous control.
   */
  private triggerClickContinuous(
    time: number, level: number, decay: number,
    filterFreq: number, resonance: number, tone: number,
    pitch: number, pitchEnv: number, color: number, attack: number
  ): void {
    if (!this.noiseBuffer) return;
    
    // Impulse layer (sharp transient noise, dominant when color ~0)
    const impulseLevel = Math.max(0, 1 - color * 2); // 1→0 over color 0→0.5
    
    // Tonal layer (pitched sine click, peaks at color ~0.5)
    const tonalLevel = 1 - Math.abs(color - 0.5) * 2; // peaks at 0.5
    
    // Noise layer (filtered noise burst, dominant when color ~1)
    const noiseLevel = Math.max(0, (color - 0.5) * 2); // 0→1 over color 0.5→1
    
    // === Impulse component ===
    if (impulseLevel > 0.01) {
      const src = this.ctx.createBufferSource();
      const hp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      src.buffer = this.noiseBuffer;
      hp.type = 'highpass';
      hp.frequency.value = filterFreq;
      hp.Q.value = 0.5 + resonance * 15;
      const impDecay = decay * (0.1 + tone * 0.2);
      this.applyADEnvelope(g, time, attack, level * impulseLevel, impDecay);
      src.connect(hp);
      hp.connect(g);
      this.routeOutput(g, 'click');
      src.start(time);
      src.stop(time + attack + impDecay + 0.01);
      this.trackTransientNodes(attack + impDecay + 0.5, src, hp, g);
    }
    
    // === Tonal component ===
    if (tonalLevel > 0.01) {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const startPitch = pitch * Math.pow(2, pitchEnv / 12);
      osc.frequency.setValueAtTime(startPitch, time);
      osc.frequency.exponentialRampToValueAtTime(pitch, time + decay * 0.3);
      lp.type = 'lowpass';
      lp.frequency.value = filterFreq;
      this.applyADEnvelope(g, time, attack, level * tonalLevel, decay);
      osc.connect(lp);
      lp.connect(g);
      this.routeOutput(g, 'click');
      osc.start(time);
      osc.stop(time + attack + decay + 0.01);
      this.trackTransientNodes(attack + decay + 0.5, osc, lp, g);
    }
    
    // === Noise component ===
    if (noiseLevel > 0.01) {
      const src = this.ctx.createBufferSource();
      const bp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      src.buffer = this.noiseBuffer;
      bp.type = 'bandpass';
      bp.frequency.value = filterFreq;
      bp.Q.value = 1 + resonance * 10;
      const nDecay = decay * (0.5 + tone * 0.5);
      this.applyADEnvelope(g, time, attack, level * noiseLevel, nDecay);
      src.connect(bp);
      bp.connect(g);
      this.routeOutput(g, 'click');
      src.start(time);
      src.stop(time + attack + nDecay + 0.01);
      this.trackTransientNodes(attack + nDecay + 0.5, src, bp, g);
    }
  }

  /**
   * New params: inharmonic, partials, shimmer, shimmerRate, brightness
   */
  private triggerBeepHi(velocity: number, time: number): void {
    const p = this.params;
    
    // Per-trigger morph randomization
    const morphed = this.resolveMorph('beepHi');
    
    // Use morphed values if available
    const freq = (morphed.drumBeepHiFreq as number) ?? p.drumBeepHiFreq;
    const attack = ((morphed.drumBeepHiAttack as number) ?? p.drumBeepHiAttack) / 1000;
    const decay = ((morphed.drumBeepHiDecay as number) ?? p.drumBeepHiDecay) / 1000;
    const level = (morphed.drumBeepHiLevel as number) ?? p.drumBeepHiLevel;
    const tone = (morphed.drumBeepHiTone as number) ?? p.drumBeepHiTone;
    const inharmonic = (morphed.drumBeepHiInharmonic as number) ?? p.drumBeepHiInharmonic ?? 0;
    const partials = (morphed.drumBeepHiPartials as number) ?? p.drumBeepHiPartials ?? 1;
    const shimmer = (morphed.drumBeepHiShimmer as number) ?? p.drumBeepHiShimmer ?? 0;
    const shimmerRate = (morphed.drumBeepHiShimmerRate as number) ?? p.drumBeepHiShimmerRate ?? 4;
    const brightness = (morphed.drumBeepHiBrightness as number) ?? p.drumBeepHiBrightness ?? 0.5;
    const feedback = (morphed.drumBeepHiFeedback as number) ?? p.drumBeepHiFeedback ?? 0;
    const modEnvDecay = (morphed.drumBeepHiModEnvDecay as number) ?? p.drumBeepHiModEnvDecay ?? 0;
    const noiseInMod = (morphed.drumBeepHiNoiseInMod as number) ?? p.drumBeepHiNoiseInMod ?? 0;
    const modRatio = (morphed.drumBeepHiModRatio as number) ?? p.drumBeepHiModRatio ?? 2;
    const modRatioFine = (morphed.drumBeepHiModRatioFine as number) ?? p.drumBeepHiModRatioFine ?? 0.01;
    const modPhase = (morphed.drumBeepHiModPhase as number) ?? p.drumBeepHiModPhase ?? 0;
    const modEnvEnd = (morphed.drumBeepHiModEnvEnd as number) ?? p.drumBeepHiModEnvEnd ?? 0.2;
    const noiseDecay = (morphed.drumBeepHiNoiseDecay as number) ?? p.drumBeepHiNoiseDecay ?? 0;
    const variation = this.sampleSHParam('drumBeepHiVariation', 'beepHi') ?? (morphed.drumBeepHiVariation as number) ?? p.drumBeepHiVariation ?? 0;
    const distance = this.resolveDistance('beepHi', 'drumBeepHiDistance', (morphed.drumBeepHiDistance as number) ?? p.drumBeepHiDistance ?? 0.5);
    
    // Per-hit micro-variation + distance macro
    // BeepHi is high-frequency/metallic — distance affects it more aggressively
    // than lower voices (HF content rolls off faster with distance in real acoustics)
    const v = this.computeVariation(variation);
    const d = this.computeDistance(distance);
    // CL_ED brightness: center=warmer, edge=brighter
    const dBrightHi = this.clEd(1, d.t, this.getClEdConfig('beepHi', 'bright'));
    const dLevelHi = d.dLevel * d.dBody;
    const effFreq = freq * v.vPitch * this.getPitchTuningRatio();
    const effDecay = Math.min(decay * v.vDecay * d.dDecay, this.triggerRatchetDecayCap);
    const effAttack = Math.min(Math.max(0.0001, attack * v.vAttack * d.dAttack), this.triggerRatchetAttackCap);
    const effBrightness = brightness * dBrightHi;
    // CL_ED shimmer + feedback
    const effShimmer = this.clEd(shimmer, d.t, this.getClEdConfig('beepHi', 'shimmer'));
    const effFeedback = this.clEd(feedback, d.t, this.getClEdConfig('beepHi', 'feedback'));
    
    const outputLevel = Math.min(1, velocity * level * v.vLevel * dLevelHi);
    const numPartials = Math.max(1, Math.round(partials));
    
    // Create oscillators for each partial
    const oscillators: OscillatorNode[] = [];
    const gains: GainNode[] = [];
    
    // Main output gain
    const mainGain = this.ctx.createGain();
    this.routeOutput(mainGain, 'beepHi');
    
    // Brightness filter (distance applies)
    const brightnessFilter = this.ctx.createBiquadFilter();
    brightnessFilter.type = 'lowpass';
    brightnessFilter.frequency.value = effFreq * (1 + effBrightness * 4);
    brightnessFilter.connect(mainGain);
    
    // LFO for shimmer (variation jitters rate)
    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;
    if (shimmer > 0.01) {
      lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = shimmerRate * v.vBright; // subtle rate jitter
      lfoGain = this.ctx.createGain();
      lfoGain.gain.value = effShimmer * 0.3 * outputLevel;
      lfo.connect(lfoGain);
      lfoGain.connect(mainGain.gain);
    }
    
    for (let i = 0; i < numPartials; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.type = 'sine';
      
      // Calculate partial frequency with inharmonicity
      // Inharmonic = 0: harmonic series (1, 2, 3, 4...)
      // Inharmonic = 1: detuned/bell-like (1, 2.1, 3.3, 4.7...)
      const harmonicRatio = i + 1;
      const inharmonicOffset = Math.pow(harmonicRatio, 1 + inharmonic * 0.5) - harmonicRatio;
      const partialFreq = effFreq * (harmonicRatio + inharmonicOffset * inharmonic);
      
      osc.frequency.value = partialFreq;
      
      // Level falls off for higher partials
      const partialLevel = outputLevel / numPartials / Math.pow(harmonicRatio, 0.5);
      
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(Math.max(0.0001, partialLevel), time + effAttack);
      gain.gain.exponentialRampToValueAtTime(0.001, time + effAttack + effDecay);
      
      osc.connect(gain);
      gain.connect(brightnessFilter);
      
      oscillators.push(osc);
      gains.push(gain);
    }
    
    // FM modulation for metallic character (from original tone param)
    // Enhanced with: feedback, mod index envelope, noise injection
    // Distance reduces FM depth aggressively (less metallic at distance)
    const effTone = tone * dBrightHi;
    let modOsc: OscillatorNode | null = null;
    let modGain: GainNode | null = null;
    let feedbackDelay: DelayNode | null = null;
    let feedbackGain: GainNode | null = null;
    let noiseSource: AudioBufferSourceNode | null = null;
    let noiseGain: GainNode | null = null;
    let modEnvGain: GainNode | null = null;
    if (effTone > 0.1) {
      modOsc = this.ctx.createOscillator();
      // User-controlled FM ratio (coarse integer + fine detune)
      const effectiveRatio = modRatio + modRatioFine;
      modOsc.frequency.value = effFreq * effectiveRatio;
      
      // Mod phase: apply start phase offset via custom PeriodicWave
      // Phase rotation: sin(x + phi) = cos(phi)*sin(x) + sin(phi)*cos(x)
      if (modPhase > 0.001) {
        const phi = modPhase * 2 * Math.PI;
        // PeriodicWave: real[] = cosine coefficients, imag[] = sine coefficients
        const real = new Float32Array([0, Math.sin(phi)]);
        const imag = new Float32Array([0, Math.cos(phi)]);
        const wave = this.ctx.createPeriodicWave(real, imag, { disableNormalization: false });
        modOsc.setPeriodicWave(wave);
      } else {
        modOsc.type = 'sine';
      }
      
      // FM feedback: modulator output feeds back into its own frequency
      // Bipolar: positive = saw-like harmonics, negative = square-like
      if (Math.abs(feedback) > 0.01) {
        feedbackDelay = this.ctx.createDelay(0.01);
        feedbackDelay.delayTime.value = 1 / (effFreq * effectiveRatio); // One cycle delay
        feedbackGain = this.ctx.createGain();
        feedbackGain.gain.value = effFeedback * effFreq * 0.5;
        modOsc.connect(feedbackDelay);
        feedbackDelay.connect(feedbackGain);
        feedbackGain.connect(modOsc.frequency);
      }
      
      // Base mod gain (static level)
      const baseModDepth = effTone * effFreq * 0.3;
      
      // Mod index envelope: controls how mod depth decays over time
      // ADE contour: Attack→peak, then Decay→End level (modEnvEnd controls sustain)
      if (modEnvDecay > 0.01) {
        // modEnvDecay 0..1 maps to fast (5ms) to slow (300ms) envelope
        const envDuration = 0.005 + modEnvDecay * 0.295;
        modEnvGain = this.ctx.createGain();
        // Start at full mod depth, decay to end level (ADE sustain)
        const peakMod = baseModDepth * (1 + modEnvDecay * 4);
        const sustainMod = Math.max(baseModDepth * modEnvEnd, 0.01);
        modEnvGain.gain.setValueAtTime(peakMod, time);
        modEnvGain.gain.exponentialRampToValueAtTime(
          sustainMod, time + envDuration
        );
        modOsc.connect(modEnvGain);
        const carrierOsc = oscillators[0];
        if (carrierOsc) {
          modEnvGain.connect(carrierOsc.frequency);
        }
      } else {
        // Static mod depth (original behavior)
        modGain = this.ctx.createGain();
        modGain.gain.value = baseModDepth;
        modOsc.connect(modGain);
        const carrierOsc = oscillators[0];
        if (carrierOsc) {
          modGain.connect(carrierOsc.frequency);
        }
      }
      
      // Noise injection into FM modulator path
      // Separate noiseDecay param: 0=instant snap, 1=slow fade matching note decay
      if (noiseInMod > 0.01 && oscillators.length > 0) {
        const noiseBuffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.05, this.ctx.sampleRate);
        const noiseData = noiseBuffer.getChannelData(0);
        for (let i = 0; i < noiseData.length; i++) {
          noiseData[i] = (Math.random() * 2 - 1);
        }
        noiseSource = this.ctx.createBufferSource();
        noiseSource.buffer = noiseBuffer;
        noiseGain = this.ctx.createGain();
        // Noise adds to carrier frequency modulation
        const noiseDepth = noiseInMod * effFreq * 0.5;
        // noiseDecay: 0 = instant snap to 0, 1 = full note decay
        const noiseDur = 0.005 + noiseDecay * (effAttack + effDecay * 0.8);
        noiseGain.gain.setValueAtTime(noiseDepth, time);
        noiseGain.gain.exponentialRampToValueAtTime(0.01, time + noiseDur);
        noiseSource.connect(noiseGain);
        const carrierOsc = oscillators[0];
        if (carrierOsc) {
          noiseGain.connect(carrierOsc.frequency);
        }
      }
    }
    
    // Start all oscillators
    oscillators.forEach(osc => {
      osc.start(time);
      osc.stop(time + effAttack + effDecay + 0.01);
    });
    
    if (lfo) {
      lfo.start(time);
      lfo.stop(time + effAttack + effDecay + 0.01);
    }
    
    if (modOsc) {
      modOsc.start(time);
      modOsc.stop(time + effAttack + effDecay + 0.01);
    }
    
    if (noiseSource) {
      noiseSource.start(time);
      noiseSource.stop(time + effAttack + effDecay + 0.01);
    }

    // Track all transient nodes for cleanup on dispose
    this.trackTransientNodes(effAttack + effDecay + 0.5, mainGain, brightnessFilter, lfo, lfoGain, modOsc, modGain, modEnvGain, feedbackDelay, feedbackGain, noiseSource, noiseGain, ...oscillators, ...gains);
  }
  
  /**
   * Voice 5: Beep Lo - Pitched blip with Karplus-Strong pluck option
   * New params: pitchEnv, pitchDecay, body, pluck, pluckDamp
   */
  private triggerBeepLo(velocity: number, time: number): void {
    const p = this.params;
    
    // Per-trigger morph randomization
    const morphed = this.resolveMorph('beepLo');
    
    // Use morphed values if available
    const freq = (morphed.drumBeepLoFreq as number) ?? p.drumBeepLoFreq;
    const attack = ((morphed.drumBeepLoAttack as number) ?? p.drumBeepLoAttack) / 1000;
    const decay = ((morphed.drumBeepLoDecay as number) ?? p.drumBeepLoDecay) / 1000;
    const level = (morphed.drumBeepLoLevel as number) ?? p.drumBeepLoLevel;
    const tone = (morphed.drumBeepLoTone as number) ?? p.drumBeepLoTone;
    const pitchEnv = (morphed.drumBeepLoPitchEnv as number) ?? p.drumBeepLoPitchEnv ?? 0;
    const pitchDecayTime = ((morphed.drumBeepLoPitchDecay as number) ?? p.drumBeepLoPitchDecay ?? 50) / 1000;
    const body = (morphed.drumBeepLoBody as number) ?? p.drumBeepLoBody ?? 0.3;
    const pluck = (morphed.drumBeepLoPluck as number) ?? p.drumBeepLoPluck ?? 0;
    const pluckDamp = (morphed.drumBeepLoPluckDamp as number) ?? p.drumBeepLoPluckDamp ?? 0.5;
    const modal = (morphed.drumBeepLoModal as number) ?? p.drumBeepLoModal ?? 0;
    const modalQ = (morphed.drumBeepLoModalQ as number) ?? p.drumBeepLoModalQ ?? 10;
    const modalInharmonic = (morphed.drumBeepLoModalInharmonic as number) ?? p.drumBeepLoModalInharmonic ?? 0;
    const modalSpread = (morphed.drumBeepLoModalSpread as number) ?? p.drumBeepLoModalSpread ?? 0;
    const modalCut = (morphed.drumBeepLoModalCut as number) ?? p.drumBeepLoModalCut ?? 0;
    const oscGainTrim = (morphed.drumBeepLoOscGain as number) ?? p.drumBeepLoOscGain ?? 1;
    const modalGainTrim = (morphed.drumBeepLoModalGain as number) ?? p.drumBeepLoModalGain ?? 1;
    const variation = this.sampleSHParam('drumBeepLoVariation', 'beepLo') ?? (morphed.drumBeepLoVariation as number) ?? p.drumBeepLoVariation ?? 0;
    const distance = this.resolveDistance('beepLo', 'drumBeepLoDistance', (morphed.drumBeepLoDistance as number) ?? p.drumBeepLoDistance ?? 0.5);
    
    // Per-hit micro-variation + distance macro (strike-position)
    const v = this.computeVariation(variation);
    const d = this.computeDistance(distance);
    const effFreq = freq * v.vPitch * this.getPitchTuningRatio();
    const effDecay = Math.min(decay * v.vDecay * d.dDecay, this.triggerRatchetDecayCap);
    const effAttack = Math.min(Math.max(0.0001, attack * v.vAttack * d.dAttack), this.triggerRatchetAttackCap);
    // CL_ED: modalQ and modalGain
    const effModalQ = this.clEd(modalQ, d.t, this.getClEdConfig('beepLo', 'modalQ'));
    const effModalGainTrim = this.clEd(modalGainTrim, d.t, this.getClEdConfig('beepLo', 'modalGain'));
    
    const outputLevel = Math.min(1, velocity * level * v.vLevel * d.dLevel);
    
    // Equal-power crossfade between oscillator/pluck and modal resonator engines.
    const oscAmp = Math.cos(modal * Math.PI / 2) * oscGainTrim;
    const modalAmp = Math.sin(modal * Math.PI / 2) * effModalGainTrim;
    
    // ── Modal resonator engine (when modal > 0) ──
    if (modalAmp > 0.01) {
      // Pass variation excite jitter for burst length variation, and distance brightness
      this.triggerBeepLoModal(time, outputLevel * modalAmp, effFreq, effAttack, effDecay, effModalQ, modalInharmonic, body, modalSpread, modalCut, v.vExcite, d.dBright);
    }
    
    // ── Oscillator / Pluck engine (when modal < 1) ──
    if (oscAmp < 0.01) return; // fully modal, skip osc path
    
    const oscLevel = outputLevel * oscAmp;
    
    // If pluck is high, use Karplus-Strong synthesis
    if (pluck > 0.3) {
      this.triggerBeepLoPluck(time, oscLevel, effFreq, effDecay, pluck, pluckDamp * d.dBright, body);
      return;
    }
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    // Blend between sine and square based on tone (distance darkens)
    const effTone = tone * d.dBright;
    osc.type = effTone > 0.5 ? 'square' : 'sine';
    
    // Pitch envelope
    const startFreq = effFreq * Math.pow(2, pitchEnv / 12);
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(effFreq, time + pitchDecayTime);
    
    // If using square, filter to soften harmonics (distance reduces filter cutoff)
    let filter: BiquadFilterNode | null = null;
    if (effTone > 0.5) {
      filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = effFreq * 4 * d.dBright;
      filter.Q.value = 0.7;
    }
    
    // Body resonance filter (variation jitters Q)
    let bodyFilter: BiquadFilterNode | null = null;
    if (body > 0.1) {
      bodyFilter = this.ctx.createBiquadFilter();
      bodyFilter.type = 'peaking';
      bodyFilter.frequency.value = effFreq * 1.5;
      bodyFilter.Q.value = (2 + body * 5) * v.vBright;
      bodyFilter.gain.value = body * 6;
    }
    
    // Attack/decay envelope
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(oscLevel, time + effAttack);
    gain.gain.exponentialRampToValueAtTime(0.001, time + effAttack + effDecay);
    
    // Connect chain
    let lastNode: AudioNode = osc;
    if (filter) {
      lastNode.connect(filter);
      lastNode = filter;
    }
    if (bodyFilter) {
      lastNode.connect(bodyFilter);
      lastNode = bodyFilter;
    }
    lastNode.connect(gain);
    this.routeOutput(gain, 'beepLo');
    
    osc.start(time);
    osc.stop(time + effAttack + effDecay + 0.01);

    // Track all transient nodes for cleanup on dispose
    this.trackTransientNodes(effAttack + effDecay + 0.5, osc, gain, filter, bodyFilter);
  }
  
  /**
   * Karplus-Strong pluck synthesis for BeepLo
   * Creates string-like tones using filtered noise delay
   */
  private triggerBeepLoPluck(
    time: number, level: number, freq: number,
    decay: number, pluck: number, pluckDamp: number, body: number
  ): void {
    if (!this.noiseBuffer) return;
    
    // For Web Audio Karplus-Strong, we create a short noise burst
    // followed by a filtered delay line. Since Web Audio doesn't
    // have feedback delays easily, we'll approximate with filtered noise
    // and resonant filter combination.
    
    const source = this.ctx.createBufferSource();
    const exciteGain = this.ctx.createGain();
    const bodyFilter = this.ctx.createBiquadFilter();
    const dampFilter = this.ctx.createBiquadFilter();
    const outputGain = this.ctx.createGain();
    
    // Short noise burst as excitation
    source.buffer = this.noiseBuffer;
    
    // Very short burst
    const exciteTime = 0.005;
    exciteGain.gain.setValueAtTime(level * pluck, time);
    exciteGain.gain.exponentialRampToValueAtTime(0.001, time + exciteTime);
    
    // Body resonance - creates the pitched character
    bodyFilter.type = 'bandpass';
    bodyFilter.frequency.value = freq;
    bodyFilter.Q.value = 50 + body * 150; // High Q for resonance
    
    // Damping filter - controls how quickly highs die out
    dampFilter.type = 'lowpass';
    dampFilter.frequency.value = freq * (2 + (1 - pluckDamp) * 4);
    
    // Output envelope
    outputGain.gain.setValueAtTime(level, time);
    outputGain.gain.exponentialRampToValueAtTime(0.001, time + decay);
    
    // Add a sine oscillator at the fundamental for purity
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    oscGain.gain.setValueAtTime(level * (1 - pluck) * 0.5, time);
    oscGain.gain.exponentialRampToValueAtTime(0.001, time + decay);
    
    // Connect
    source.connect(exciteGain);
    exciteGain.connect(bodyFilter);
    bodyFilter.connect(dampFilter);
    dampFilter.connect(outputGain);
    this.routeOutput(outputGain, 'beepLo');
    
    osc.connect(oscGain);
    this.routeOutput(oscGain, 'beepLo');
    
    source.start(time);
    source.stop(time + exciteTime + 0.01);
    osc.start(time);
    osc.stop(time + decay + 0.01);

    // Track all transient nodes for cleanup on dispose
    this.trackTransientNodes(decay + 0.5, source, exciteGain, bodyFilter, dampFilter, outputGain, osc, oscGain);
  }
  
  /**
   * Modal resonator bank synthesis for BeepLo
   * Excites a bank of tuned bandpass resonators with noise burst —
   * like physical modelling of struck bars, bells, or plates.
   * @param inharmonic - 0: harmonic series, 1: metallic/bell-like ratios
   */
  private triggerBeepLoModal(
    time: number, level: number, freq: number,
    _attack: number, decay: number,
    modalQ: number, inharmonic: number, body: number,
    spread: number, cut: number,
    exciteJitter: number = 1, brightnessMult: number = 1
  ): void {
    if (!this.noiseBuffer) return;
    
    const numModes = 6; // Number of resonant modes
    const outputGain = this.ctx.createGain();
    // Modal synthesis is impulse-excited — the burst IS the attack.
    // No attack ramp: envelope starts at peak and decays immediately.
    // Level is pre-scaled by equal-power crossfade + gain trim in caller.
    const modalLevel = level;
    outputGain.gain.setValueAtTime(modalLevel, time);
    outputGain.gain.exponentialRampToValueAtTime(0.001, time + decay);
    
    this.routeOutput(outputGain, 'beepLo');
    
    // Short noise burst excitation — amplitude boosted to compensate for
    // bandpass resonators only passing narrow frequency bands of broadband noise.
    // Without this, the modal bank is ~30-40 dB quieter than a direct oscillator.
    // exciteJitter scales burst duration (variation randomness), brightnessMult dampens HF (distance)
    const exciteBoost = 40;
    const burstLength = 0.005 * exciteJitter;
    const exciteBuffer = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * burstLength), this.ctx.sampleRate);
    const exciteData = exciteBuffer.getChannelData(0);
    for (let i = 0; i < exciteData.length; i++) {
      const t = i / exciteData.length;
      exciteData[i] = (Math.random() * 2 - 1) * (1 - t) * exciteBoost;
    }
    const exciteSource = this.ctx.createBufferSource();
    exciteSource.buffer = exciteBuffer;
    
    const resonators: BiquadFilterNode[] = [];
    const modeGains: GainNode[] = [];
    
    // Bell/metallic partial ratios (approximation of common inharmonic patterns)
    // Harmonic: 1, 2, 3, 4, 5, 6
    // Bell-like: 1, 2.0, 3.0, 4.2, 5.4, 6.8 (Chladni-inspired)
    const harmonicRatios = [1, 2, 3, 4, 5, 6];
    const bellRatios = [1, 2.0, 3.0, 4.2, 5.4, 6.8];
    
    for (let i = 0; i < numModes; i++) {
      const harmonic = harmonicRatios[i] ?? harmonicRatios[harmonicRatios.length - 1] ?? 1;
      const bell = bellRatios[i] ?? bellRatios[bellRatios.length - 1] ?? harmonic;
      const baseRatio = harmonic + (bell - harmonic) * inharmonic;
      
      // Spread/warp: distort partial distribution
      // spread < 0 = compress (logarithmic), spread > 0 = expand (exponential)
      let ratio: number;
      if (Math.abs(spread) > 0.01) {
        const maxRatio = harmonicRatios[numModes - 1] ?? harmonicRatios[harmonicRatios.length - 1] ?? 1;
        const normalized = baseRatio / maxRatio; // 0..1
        if (spread > 0) {
          // Exponential expansion — push partials apart
          ratio = maxRatio * Math.pow(normalized, 1 - spread * 0.7);
        } else {
          // Logarithmic compression — pull partials together
          ratio = maxRatio * Math.pow(normalized, 1 + Math.abs(spread) * 2);
        }
        ratio = Math.max(ratio, 0.5); // Don't allow sub-fundamental
      } else {
        ratio = baseRatio;
      }
      
      const modeFreq = Math.min(freq * ratio, 18000); // Cap at Nyquist-ish
      
      const resonator = this.ctx.createBiquadFilter();
      resonator.type = 'bandpass';
      resonator.frequency.value = modeFreq;
      // Higher modes get less Q (decay faster) like real metal
      // brightnessMult dampens upper modes more aggressively (distance effect)
      const modeQScale = i === 0 ? 1 : brightnessMult;
      resonator.Q.value = modalQ * (1 - i * 0.1) * modeQScale;
      
      const modeGain = this.ctx.createGain();
      // Higher modes are quieter, shaped by body
      // brightnessMult reduces upper mode amplitudes (distance HF roll-off)
      const brightAtten = i === 0 ? 1 : Math.pow(brightnessMult, 0.5 + i * 0.3);
      let modeLevel = brightAtten / (numModes * Math.pow(i + 1, 0.3 + body * 0.5));
      
      // Cut/tilt: attenuate upper or lower partials
      // cut > 0: reduce LOW partials (accentuate highs), cut < 0: reduce HIGH partials
      if (Math.abs(cut) > 0.01) {
        const normalizedIdx = i / (numModes - 1); // 0..1
        if (cut > 0) {
          // Cut lows — attenuate early partials
          modeLevel *= Math.pow(normalizedIdx, cut * 1.5);
        } else {
          // Cut highs — attenuate later partials  
          modeLevel *= Math.pow(1 - normalizedIdx, Math.abs(cut) * 1.5);
        }
      }
      
      modeGain.gain.value = modeLevel;
      
      exciteSource.connect(resonator);
      resonator.connect(modeGain);
      modeGain.connect(outputGain);
      
      resonators.push(resonator);
      modeGains.push(modeGain);
    }
    
    exciteSource.start(time);
    exciteSource.stop(time + burstLength + 0.001);
    
    this.trackTransientNodes(decay + 0.5, exciteSource, outputGain, ...resonators, ...modeGains);
  }
  
  /**
   * Voice 6: Noise - Filtered noise with formant, breath, filter envelope
   * New params: formant, breath, filterEnv, filterEnvDecay, density, colorLFO
   */
  private triggerNoise(velocity: number, time: number): void {
    const p = this.params;
    
    if (!this.noiseBuffer) return;
    
    // Per-trigger morph randomization (MUST be before v/d computation)
    const morphed = this.resolveMorph('noise');

    // Per-hit variation & distance (now correctly uses morphed values)
    const v = this.computeVariation(this.sampleSHParam('drumNoiseVariation', 'noise') ?? (morphed.drumNoiseVariation as number) ?? p.drumNoiseVariation ?? 0);
    const d = this.computeDistance(this.resolveDistance('noise', 'drumNoiseDistance', (morphed.drumNoiseDistance as number) ?? p.drumNoiseDistance ?? 0.5));
    
    // Use morphed values if available, then apply variation/distance
    // CL_ED brightness modifier for noise filter
    const noiseBright = this.clEd(1, d.t, this.getClEdConfig('noise', 'bright'));
    const filterFreqBase = (morphed.drumNoiseFilterFreq as number) ?? p.drumNoiseFilterFreq;
    const filterFreq = Math.max(20, Math.min(20000, filterFreqBase * v.vBright * d.dBright * noiseBright));
    const filterQBase = (morphed.drumNoiseFilterQ as number) ?? p.drumNoiseFilterQ;
    const filterQ = filterQBase * v.vBright;
    const filterType = (morphed.drumNoiseFilterType as BiquadFilterType) ?? p.drumNoiseFilterType;
    const decay = Math.min(((morphed.drumNoiseDecay as number) ?? p.drumNoiseDecay) / 1000 * v.vDecay * d.dDecay, this.triggerRatchetDecayCap);
    const level = (morphed.drumNoiseLevel as number) ?? p.drumNoiseLevel;
    const attack = Math.min(((morphed.drumNoiseAttack as number) ?? p.drumNoiseAttack) / 1000 * v.vAttack * d.dAttack, this.triggerRatchetAttackCap);
    const formantRaw = (morphed.drumNoiseFormant as number) ?? p.drumNoiseFormant ?? 0;
    const formant = this.clEd(formantRaw, d.t, this.getClEdConfig('noise', 'formant'));
    const breath = (morphed.drumNoiseBreath as number) ?? p.drumNoiseBreath ?? 0;
    const filterEnv = (morphed.drumNoiseFilterEnv as number) ?? p.drumNoiseFilterEnv ?? 0;
    const filterEnvDecay = ((morphed.drumNoiseFilterEnvDecay as number) ?? p.drumNoiseFilterEnvDecay ?? 100) / 1000;
    const densityRaw = ((morphed.drumNoiseDensity as number) ?? p.drumNoiseDensity ?? 1) * d.dTransient;
    const density = this.clEd(densityRaw, d.t, this.getClEdConfig('noise', 'density'));
    const colorLFO = (morphed.drumNoiseColorLFO as number) ?? p.drumNoiseColorLFO ?? 0;
    const particleSize = ((morphed.drumNoiseParticleSize as number) ?? p.drumNoiseParticleSize ?? 5) / 1000;
    const particleRandom = (morphed.drumNoiseParticleRandom as number) ?? p.drumNoiseParticleRandom ?? 0;
    const particleRandomRate = (morphed.drumNoiseParticleRandomRate as number) ?? p.drumNoiseParticleRandomRate ?? 0.5;
    const ratchetCount = Math.round((morphed.drumNoiseRatchetCount as number) ?? p.drumNoiseRatchetCount ?? 0);
    const ratchetTime = ((morphed.drumNoiseRatchetTime as number) ?? p.drumNoiseRatchetTime ?? 30) / 1000;
    
    const outputLevel = Math.min(1, velocity * level * v.vLevel * d.dLevel);
    
    // Create noise source
    const source = this.ctx.createBufferSource();
    const mainFilter = this.ctx.createBiquadFilter();
    const outputGain = this.ctx.createGain();
    
    source.buffer = this.noiseBuffer;
    source.loop = true; // Loop the noise buffer for long attack/decay times
    
    // Main filter with envelope
    mainFilter.type = filterType;
    mainFilter.Q.value = filterQ;
    
    // Filter envelope (will be re-scheduled at mainTime if ratcheting)
    let filterEnvAmount = filterEnv * filterFreq;
    let startFilterFreq = Math.max(20, Math.min(20000, filterFreq + filterEnvAmount));
    // Temporarily set; will be overridden after ratchet timing is resolved
    mainFilter.frequency.value = filterFreq;
    mainFilter.Q.value = filterQ;
    
    // Formant filter bank (vowel-like resonances)
    let formantFilters: BiquadFilterNode[] = [];
    let formantGain: GainNode | null = null;
    if (formant > 0.05) {
      formantGain = this.ctx.createGain();
      formantGain.gain.value = formant;
      
      // Simplified formant frequencies (like an "a" vowel), darkened by distance
      const formantFreqs = [700, 1200, 2500].map(f => Math.min(20000, f * d.dBright));
      formantFilters = formantFreqs.map((freq) => {
        const f = this.ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = freq;
        f.Q.value = 5 + formant * 10;
        return f;
      });
    }
    
    // Breath texture (modulated amplitude)
    let breathLFO: OscillatorNode | null = null;
    let breathLFOGain: GainNode | null = null;
    if (breath > 0.05) {
      breathLFO = this.ctx.createOscillator();
      breathLFO.type = 'sine';
      breathLFO.frequency.value = 8 + Math.random() * 4;
      breathLFOGain = this.ctx.createGain();
      breathLFOGain.gain.value = breath * 0.3 * outputLevel;
      breathLFO.connect(breathLFOGain);
      breathLFOGain.connect(outputGain.gain);
    }
    
    // Color LFO (filter modulation)
    let colorLFONode: OscillatorNode | null = null;
    let colorLFOGain: GainNode | null = null;
    if (colorLFO > 0.01) {
      colorLFONode = this.ctx.createOscillator();
      colorLFONode.type = 'sine';
      colorLFONode.frequency.value = colorLFO;
      colorLFOGain = this.ctx.createGain();
      colorLFOGain.gain.value = filterFreq * 0.3; // filterFreq already dampened by distance
      colorLFONode.connect(colorLFOGain);
      colorLFOGain.connect(mainFilter.frequency);
    }
    
    // Ratchet envelope (clap-like repeated bursts before main envelope)
    const ratchetAllNodes: AudioNode[] = [];
    if (ratchetCount > 0) {
      for (let r = 0; r < ratchetCount; r++) {
        const rSrc = this.ctx.createBufferSource();
        rSrc.buffer = this.noiseBuffer;
        rSrc.loop = true;
        
        // Each ratchet gets own filter for isolation (uses already-dampened filterFreq)
        const rFilter = this.ctx.createBiquadFilter();
        rFilter.type = filterType;
        rFilter.frequency.value = filterFreq;
        rFilter.Q.value = filterQ;
        
        const rGain = this.ctx.createGain();
        const rTime = time + r * ratchetTime;
        const rLevel = outputLevel * Math.pow(0.65, ratchetCount - r); // crescendo into main hit
        const rDur = Math.min(ratchetTime * 0.8, 0.03); // short burst, leave gap
        
        rGain.gain.setValueAtTime(0, rTime);
        rGain.gain.linearRampToValueAtTime(rLevel, rTime + 0.001);
        rGain.gain.exponentialRampToValueAtTime(0.001, rTime + rDur);
        
        rSrc.connect(rFilter);
        rFilter.connect(rGain);
        this.routeOutput(rGain, 'noise');
        
        rSrc.start(rTime);
        rSrc.stop(rTime + rDur + 0.002);
        ratchetAllNodes.push(rSrc, rFilter, rGain);
      }
    }
    
    // Offset main hit by ratchet duration
    const mainTime = ratchetCount > 0 ? time + ratchetCount * ratchetTime : time;
    const totalEndTime = mainTime + attack + decay;
    
    // Apply filter envelope at mainTime
    mainFilter.frequency.setValueAtTime(startFilterFreq, mainTime);
    mainFilter.frequency.exponentialRampToValueAtTime(
      Math.max(20, filterFreq), 
      mainTime + filterEnvDecay
    );
    
    // Amplitude envelope
    outputGain.gain.setValueAtTime(0, mainTime);
    outputGain.gain.linearRampToValueAtTime(Math.max(0.0001, outputLevel), mainTime + attack);
    outputGain.gain.exponentialRampToValueAtTime(0.001, totalEndTime);
    
    // Connect main chain
    source.connect(mainFilter);
    mainFilter.connect(outputGain);
    
    // Add formant layer
    if (formantFilters.length > 0 && formantGain) {
      const formantMix = this.ctx.createGain();
      formantMix.gain.value = 1 / formantFilters.length;
      
      formantFilters.forEach(f => {
        source.connect(f);
        f.connect(formantMix);
      });
      formantMix.connect(formantGain);
      formantGain.connect(outputGain);
    }
    
    this.routeOutput(outputGain, 'noise');
    
    // Handle density — pulsar particle mode for sparse textures
    let sparseOsc: OscillatorNode | null = null;
    let sparseOscGain: GainNode | null = null;
    let sparseGain: GainNode | null = null;
    const particleGrains: AudioBufferSourceNode[] = [];
    const particleGainNodes: GainNode[] = [];
    if (density < 0.9) {
      if (density < 0.4) {
        // Pulsar particle mode: schedule individual noise grains
        // Low density = fewer particles, high particle size = longer grains
        const totalDuration = attack + decay;
        const baseGrainDur = Math.max(0.001, particleSize);
        const numGrains = Math.max(1, Math.round(density * 40 * totalDuration / baseGrainDur));
        
        // Disconnect the continuous source from outputGain (we'll use grains instead)
        mainFilter.disconnect();
        
        // Particle randomization: randomRate controls how often randomization resets
        // particleRandom controls the intensity of pitch/time jitter
        const randResetInterval = particleRandomRate > 0.01 ? (1.0 - particleRandomRate) * 0.5 + 0.01 : 999;
        let lastRandPitch = 1.0;
        let lastRandTime = 0;
        
        for (let g = 0; g < numGrains; g++) {
          // Apply particle randomization to grain duration
          let grainDuration = baseGrainDur;
          if (particleRandom > 0.01) {
            const grainProgress = g / numGrains;
            // Reset random values periodically based on randomRate
            if (grainProgress - lastRandTime >= randResetInterval || g === 0) {
              lastRandPitch = 1.0 + (Math.random() * 2 - 1) * particleRandom * 0.5;
              lastRandTime = grainProgress;
            }
            // Jitter grain duration
            grainDuration = baseGrainDur * (1 + (Math.random() * 2 - 1) * particleRandom * 0.3);
            grainDuration = Math.max(0.001, grainDuration);
          }
          
          // Create per-grain Hann-windowed noise buffer
          const grainBuffer = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * grainDuration), this.ctx.sampleRate);
          const grainData = grainBuffer.getChannelData(0);
          for (let i = 0; i < grainData.length; i++) {
            const t = i / grainData.length;
            const win = 0.5 * (1 - Math.cos(2 * Math.PI * t));
            grainData[i] = (Math.random() * 2 - 1) * win;
          }
          
          // Time scatter: base position + random jitter influenced by particleRandom
          const baseTime = mainTime + (g / numGrains) * totalDuration;
          const timeJitter = particleRandom > 0.01
            ? (Math.random() * 2 - 1) * particleRandom * grainDuration * 2
            : Math.random() * grainDuration;
          const grainTime = Math.max(mainTime, Math.min(baseTime + timeJitter, mainTime + totalDuration - grainDuration));
          
          const grain = this.ctx.createBufferSource();
          grain.buffer = grainBuffer;
          // Apply pitch randomization via playback rate
          if (particleRandom > 0.01) {
            grain.playbackRate.value = lastRandPitch;
          }
          
          const gGain = this.ctx.createGain();
          // Envelope follows main envelope at grain time
          const envPos = (grainTime - mainTime) / totalDuration;
          const envLevel = envPos < (attack / totalDuration)
            ? envPos / (attack / totalDuration) * outputLevel
            : outputLevel * Math.exp(-3 * (envPos - attack / totalDuration));
          gGain.gain.value = envLevel;
          
          grain.connect(mainFilter);
          mainFilter.connect(gGain);
          this.routeOutput(gGain, 'noise');
          
          grain.start(grainTime);
          grain.stop(grainTime + grainDuration + 0.001);
          particleGrains.push(grain);
          particleGainNodes.push(gGain);
        }
      } else {
        // Medium density: square-wave gating (original behavior)
        sparseGain = this.ctx.createGain();
        sparseOsc = this.ctx.createOscillator();
        sparseOsc.type = 'square';
        sparseOsc.frequency.value = 20 + density * 80;
        sparseOscGain = this.ctx.createGain();
        sparseOscGain.gain.value = 0.5;
        sparseOsc.connect(sparseOscGain);
        sparseOscGain.connect(sparseGain.gain);
        sparseGain.gain.value = 0.5;
        
        // Insert into chain
        mainFilter.disconnect();
        mainFilter.connect(sparseGain);
        sparseGain.connect(outputGain);
        
        sparseOsc.start(mainTime);
        sparseOsc.stop(totalEndTime + 0.01);
      }
    }
    
    source.start(mainTime);
    source.stop(totalEndTime + 0.01);
    
    if (breathLFO) {
      breathLFO.start(mainTime);
      breathLFO.stop(totalEndTime + 0.01);
    }
    
    if (colorLFONode) {
      colorLFONode.start(mainTime);
      colorLFONode.stop(totalEndTime + 0.01);
    }

    // Track all transient nodes for cleanup on dispose
    this.trackTransientNodes(totalEndTime - time + 0.5, source, mainFilter, outputGain, formantGain, breathLFO, breathLFOGain, colorLFONode, colorLFOGain, sparseOsc, sparseOscGain, sparseGain, ...formantFilters, ...particleGrains, ...particleGainNodes, ...ratchetAllNodes);
  }

  /**
   * Voice 7: Membrane - physical modeled drum head with optional wire buzz
   */
  private triggerMembrane(velocity: number, time: number): void {
    const p = this.params;
    if (!this.noiseBuffer) return;

    // Per-trigger morph randomization (MUST be before v/d computation)
    const morphed = this.resolveMorph('membrane');

    // Per-hit variation & distance (now correctly uses morphed values)
    const v = this.computeVariation(this.sampleSHParam('drumMembraneVariation', 'membrane') ?? (morphed.drumMembraneVariation as number) ?? p.drumMembraneVariation ?? 0);
    const d = this.computeDistance(this.resolveDistance('membrane', 'drumMembraneDistance', (morphed.drumMembraneDistance as number) ?? p.drumMembraneDistance ?? 0.5));

    const excType = (morphed.drumMembraneExciter as SliderState['drumMembraneExciter']) ?? p.drumMembraneExciter;
    const excPos = (morphed.drumMembraneExcPos as number) ?? p.drumMembraneExcPos;
    const excBright = ((morphed.drumMembraneExcBright as number) ?? p.drumMembraneExcBright) * v.vBright * d.dBright;
    const excDur = Math.max(0.0005, (((morphed.drumMembraneExcDur as number) ?? p.drumMembraneExcDur) / 1000));
    const sizeHz = Math.max(30, ((morphed.drumMembraneSize as number) ?? p.drumMembraneSize) * v.vPitch * this.getPitchTuningRatio());
    const tensionRaw = Math.min(1, Math.max(0, (morphed.drumMembraneStiffness as number) ?? p.drumMembraneStiffness));
    const tension = Math.min(1, this.clEd(tensionRaw, d.t, this.getClEdConfig('membrane', 'tension')));
    const damping = Math.min(1, Math.max(0, (morphed.drumMembraneDamping as number) ?? p.drumMembraneDamping));
    const material = (morphed.drumMembraneMaterial as SliderState['drumMembraneMaterial']) ?? p.drumMembraneMaterial;
    const nonlin = Math.min(1, Math.max(0, (morphed.drumMembraneNonlin as number) ?? p.drumMembraneNonlin));
    const wireMixRaw = Math.max(0, Math.min(1, (morphed.drumMembraneWireMix as number) ?? p.drumMembraneWireMix));
    const wireMix = Math.max(0, this.clEd(wireMixRaw, d.t, this.getClEdConfig('membrane', 'wireMix')));
    const wireDens = Math.max(0, Math.min(1, (morphed.drumMembraneWireDensity as number) ?? p.drumMembraneWireDensity));
    const wireTone = Math.max(0, Math.min(1, (morphed.drumMembraneWireTone as number) ?? p.drumMembraneWireTone));
    const wireDecayRaw = Math.max(0, Math.min(1, (morphed.drumMembraneWireDecay as number) ?? p.drumMembraneWireDecay));
    const wireDecay = Math.min(1, this.clEd(wireDecayRaw, d.t, this.getClEdConfig('membrane', 'wireDecay')));
    const body = Math.max(0, Math.min(1, (morphed.drumMembraneBody as number) ?? p.drumMembraneBody));
    const ring = Math.max(0, Math.min(1, (morphed.drumMembraneRing as number) ?? p.drumMembraneRing));
    const overtones = Math.max(1, Math.min(8, Math.round((morphed.drumMembraneOvertones as number) ?? p.drumMembraneOvertones)));
    const pitchEnvSt = (morphed.drumMembranePitchEnv as number) ?? p.drumMembranePitchEnv;
    const pitchDecay = Math.max(0.005, (((morphed.drumMembranePitchDecay as number) ?? p.drumMembranePitchDecay) / 1000));
    const attack = Math.min((((morphed.drumMembraneAttack as number) ?? p.drumMembraneAttack) / 1000) * v.vAttack * d.dAttack, this.triggerRatchetAttackCap);
    const decay = Math.min(12, (((morphed.drumMembraneDecay as number) ?? p.drumMembraneDecay) / 1000) * v.vDecay * d.dDecay, this.triggerRatchetDecayCap);
    const level = Math.min(1, ((morphed.drumMembraneLevel as number) ?? p.drumMembraneLevel) * velocity * v.vLevel * d.dLevel);

    const materialTable: Record<SliderState['drumMembraneMaterial'], { inharm: number; damp: number; bright: number }> = {
      skin: { inharm: 0, damp: 1.0, bright: 1.0 },
      metal: { inharm: 0.3, damp: 0.5, bright: 1.5 },
      wood: { inharm: 0.15, damp: 1.3, bright: 0.7 },
      glass: { inharm: 0.4, damp: 0.3, bright: 2.0 },
      plastic: { inharm: 0.1, damp: 0.8, bright: 1.2 },
    };
    const materialMod = materialTable[material];
    const envDur = attack + decay;

    // Master output (no global amp envelope or saturation — per-mode envelopes handle amplitude)
    const masterOut = this.ctx.createGain();
    masterOut.gain.value = 1.0;
    this.routeOutput(masterOut, 'membrane');

    // ── Exciter signal ──
    const excGain = this.ctx.createGain();
    excGain.gain.setValueAtTime(Math.max(0.0001, level * (0.5 + excBright * 0.5)), time);
    excGain.gain.exponentialRampToValueAtTime(0.001, time + excDur);

    const exciters: AudioNode[] = [excGain];

    if (excType === 'noise' || excType === 'brush') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = false;
      const ef = this.ctx.createBiquadFilter();
      ef.type = 'lowpass';
      ef.frequency.value = 2000 + excBright * 12000;
      if (excType === 'brush') { ef.frequency.value *= 0.6; ef.Q.value = 2; }
      src.connect(ef);
      ef.connect(excGain);
      src.start(time);
      src.stop(time + excDur + 0.01);
      exciters.push(src, ef);
    } else if (excType === 'mallet') {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = sizeHz * 2;
      osc.connect(excGain);
      osc.start(time);
      osc.stop(time + excDur + 0.01);
      exciters.push(osc);
    } else if (excType === 'stick') {
      // Short bright click: triangle osc + noise click
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 3000 + excBright * 5000;
      osc.connect(excGain);
      osc.start(time);
      osc.stop(time + excDur + 0.01);
      exciters.push(osc);
      // Plus noise click
      const ns = this.ctx.createBufferSource();
      ns.buffer = this.noiseBuffer;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(Math.max(0.0001, level * 0.3), time);
      ng.gain.exponentialRampToValueAtTime(0.001, time + Math.min(excDur, 0.003));
      ns.connect(ng);
      ng.connect(excGain);
      ns.start(time);
      ns.stop(time + 0.005);
      exciters.push(ns, ng);
    } else {
      // impulse (default) — single-sample-ish click via very short noise
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hpf = this.ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 1000 + excBright * 8000;
      src.connect(hpf);
      hpf.connect(excGain);
      src.start(time);
      src.stop(time + excDur + 0.01);
      exciters.push(src, hpf);
    }

    // ── Membrane modes (bank of resonant bandpass filters simulating circular membrane) ──
    const modeRatios = [1.0, 1.59, 2.14, 2.30, 2.65, 2.92, 3.16, 3.50];
    const numModes = Math.min(overtones, modeRatios.length);
    const inharm = materialMod.inharm + nonlin * 0.2;
    const resonators: BiquadFilterNode[] = [];
    const modeGains: GainNode[] = [];

    for (let m = 0; m < numModes; m++) {
      const modeRatio = modeRatios[m] ?? modeRatios[modeRatios.length - 1] ?? 1;
      const rawRatio = modeRatio + inharm * (m * 0.08) * (Math.random() * 0.4 + 0.8);
      const scaleBlend = (morphed.drumMembraneScaleBlend as number) ?? p.drumMembraneScaleBlend ?? 0.3;
      const ratio = this.scaleAlignRatio(rawRatio, scaleBlend);
      // Position affects which modes are excited (center excites odd modes more)
      const posAmp = m === 0 ? 1.0 : (1.0 - Math.abs(excPos - 0.5) * (m % 2 === 0 ? 1.5 : 0.3));
      const modeFreq = sizeHz * ratio * (0.5 + tension * 1.0);
      const modeQ = (5 + ring * 40 + (1 - damping) * 30) * materialMod.damp / (1 + m * 0.3);
      const modeLevel = level * Math.max(0.05, posAmp) * body / (1 + m * 0.4) * materialMod.bright;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(18000, modeFreq * Math.pow(2, pitchEnvSt / 12)), time);
      bp.frequency.exponentialRampToValueAtTime(Math.max(20, modeFreq), time + pitchDecay);
      bp.Q.value = Math.max(1, modeQ);

      const mGain = this.ctx.createGain();
      this.applyADEnvelope(mGain, time, attack, Math.max(0.0001, modeLevel), decay / (1 + m * 0.15));

      excGain.connect(bp);
      bp.connect(mGain);
      mGain.connect(masterOut);
      resonators.push(bp);
      modeGains.push(mGain);
    }

    // ── Fundamental oscillator for body ──
    if (body > 0.1) {
      const bodyOsc = this.ctx.createOscillator();
      bodyOsc.type = 'sine';
      bodyOsc.frequency.setValueAtTime(sizeHz * Math.pow(2, pitchEnvSt / 12), time);
      bodyOsc.frequency.exponentialRampToValueAtTime(Math.max(20, sizeHz), time + pitchDecay);
      const bodyGain = this.ctx.createGain();
      this.applyADEnvelope(bodyGain, time, attack, Math.max(0.0001, level * body * 0.4), decay);
      bodyOsc.connect(bodyGain);
      bodyGain.connect(masterOut);
      bodyOsc.start(time);
      bodyOsc.stop(time + envDur + 0.05);
      exciters.push(bodyOsc, bodyGain);
    }

    // ── Wire Buzz (snare wires / rattle simulation) ──
    const wireNodes: AudioNode[] = [];
    if (wireMix > 0.01) {
      const wireNoise = this.ctx.createBufferSource();
      wireNoise.buffer = this.noiseBuffer;
      wireNoise.loop = true;

      // High-pass + bandpass to shape wire spectrum
      const wireHP = this.ctx.createBiquadFilter();
      wireHP.type = 'highpass';
      wireHP.frequency.value = 1500 + wireTone * 4000;

      const wireBP = this.ctx.createBiquadFilter();
      wireBP.type = 'bandpass';
      wireBP.frequency.value = 3000 + wireTone * 6000;
      wireBP.Q.value = 1 + wireDens * 4;

      // Modulate wire amplitude to simulate sympathetic buzzing
      const wireAmpGain = this.ctx.createGain();
      const wireLevel = level * wireMix * 0.5;
      const wireDec = decay * (0.3 + wireDecay * 1.4);
      if (attack > 0.0005) {
        wireAmpGain.gain.setValueAtTime(0, time);
        wireAmpGain.gain.linearRampToValueAtTime(Math.max(0.0001, wireLevel), time + attack + 0.002);
        wireAmpGain.gain.exponentialRampToValueAtTime(0.001, time + attack + wireDec);
      } else {
        wireAmpGain.gain.setValueAtTime(Math.max(0.0001, wireLevel), time + 0.001);
        wireAmpGain.gain.exponentialRampToValueAtTime(0.001, time + wireDec);
      }

      // Density: add AM modulation to create rattle texture
      if (wireDens > 0.3) {
        const rattleLfo = this.ctx.createOscillator();
        rattleLfo.type = 'square';
        rattleLfo.frequency.value = 100 + wireDens * 400;
        const rattleDepth = this.ctx.createGain();
        rattleDepth.gain.value = wireLevel * wireDens * 0.3;
        rattleLfo.connect(rattleDepth);
        rattleDepth.connect(wireAmpGain.gain);
        rattleLfo.start(time);
        rattleLfo.stop(time + envDur + 0.05);
        wireNodes.push(rattleLfo, rattleDepth);
      }

      wireNoise.connect(wireHP);
      wireHP.connect(wireBP);
      wireBP.connect(wireAmpGain);
      wireAmpGain.connect(masterOut);
      wireNoise.start(time);
      wireNoise.stop(time + envDur + 0.05);
      wireNodes.push(wireNoise, wireHP, wireBP, wireAmpGain);
    }

    this.trackTransientNodes(envDur + 0.5, masterOut, excGain, ...exciters, ...resonators, ...modeGains, ...wireNodes);
  }
  
  // ═══════════════════════════════════════════════════════════════════════════
  // EUCLIDEAN SCHEDULER
  // ═══════════════════════════════════════════════════════════════════════════
  
  private startEuclidScheduler(): void {
    if (this.euclidScheduleTimer) return;
    
    // Reset step counters
    this.euclidCurrentStep = makeDrumEuclidLaneArray(() => 0);
    this.euclidVisualHitCounts = makeDrumEuclidLaneArray(() => 0);
    this.clearEuclidVisualTimers();
    this.euclidGlobalStepCount = 0;
    this.trigConditionCounters = makeDrumEuclidLaneArray(() => []);
    this.prevLaneEnabled = makeDrumEuclidLaneArray(() => false);
    resetSequencerResumeRuntimeState(this.resumeRuntime);

    this.euclidLastScheduledAttack.fill(-Infinity);
    this.euclidSequencers = DRUM_EUCLID_LANE_INDICES.map((id) => {
      const sequencer = createSequencer(id, `drum-euclid-${id}`);
      sequencer.nextTime = 0; // Align to shared transport grid on first scheduler tick
      // Apply persisted clock div & swing (survives sequencer recreation)
      sequencer.clockDiv = this.euclidClockDivs[id] ?? sequencer.clockDiv;
      sequencer.swing = this.euclidSwings[id] ?? 0;
      return applyEuclidEvolveConfigToSequencer(
        sequencer,
        this.euclidEvolveConfigs[id] || defaultEvolveConfig(),
      );
    });
    if (this.pendingEuclidPresetHomeCapture) this.captureEuclidPresetHome();
    
    const scheduleEuclid = () => {
      try {
      if (!this.params.drumEnabled || !this.params.drumEuclidMasterEnabled) {
        this.stopEuclidScheduler();
        return;
      }
      
      const now = this.ctx.currentTime;
      const nowWallSec = Date.now() / 1000;
      const anchors = this.getTransportAnchors();

      const timeJumpThreshold = 0.5;
      
      // Calculate base beat duration from BPM
      const baseBPM = getSharedSequencerBpm(this.params);
      const tempo = this.params.drumEuclidTempo;
      const beatDuration = 60 / (baseBPM * tempo);

      const clockDivToSec = (clockDiv: string): number =>
        sequencerClockDivisionToSeconds(clockDiv, beatDuration);

      // Helper to build array of enabled voices for a lane
      // Supports both new boolean toggles and legacy single-target property
      const getEnabledVoices = (laneNum: 1 | 2 | 3 | 4 | 5 | 6): DrumVoiceType[] => {
        const voices: DrumVoiceType[] = [];
        const p = this.params as any; // Allow access to legacy properties
        
        // Check if new boolean properties exist, otherwise fall back to legacy Target
        const prefix = `drumEuclid${laneNum}Target`;
        const hasBooleanProps = p[`${prefix}Sub`] !== undefined;
        
        if (hasBooleanProps) {
          // New format: check each boolean toggle
          if (p[`${prefix}Sub`]) voices.push('sub');
          if (p[`${prefix}Kick`]) voices.push('kick');
          if (p[`${prefix}Click`]) voices.push('click');
          if (p[`${prefix}BeepHi`]) voices.push('beepHi');
          if (p[`${prefix}BeepLo`]) voices.push('beepLo');
          if (p[`${prefix}Noise`]) voices.push('noise');
          if (p[`${prefix}Membrane`]) voices.push('membrane');
        } else {
          // Legacy format: single target string
          const legacyTarget = p[`drumEuclid${laneNum}Target`] as DrumVoiceType | undefined;
          if (legacyTarget) voices.push(legacyTarget);
        }
        
        return voices;
      };

      // Get lane parameters with preset resolution
      const params = this.params as Record<string, any>;
      const laneNumbers = [1, 2, 3, 4, 5, 6] as const;
      const lanes = laneNumbers.map((laneNum) => {
        const prefix = `drumEuclid${laneNum}`;
        const defaults = defaultDrumEuclidPattern(laneNum - 1);
        return {
          enabled: true,
          muted: resolveSequencerLaneAudibility(params, 'drum', laneNum).muted,
          ...resolveDrumEuclidPatternParams(
            String(params[`${prefix}Preset`] ?? 'custom'),
            Number(params[`${prefix}Steps`] ?? defaults.steps),
            Number(params[`${prefix}Hits`] ?? defaults.hits),
            Number(params[`${prefix}Rotation`] ?? defaults.rotation),
          ),
          voices: getEnabledVoices(laneNum),
          prob: Number(params[`${prefix}Probability`] ?? 1),
          velMin: Number(params[`${prefix}VelocityMin`] ?? 1),
          velMax: Number(params[`${prefix}VelocityMax`] ?? 1),
          level: Number(params[`${prefix}Level`] ?? 0.8),
        };
      });
      
      // Schedule ahead ~100ms for timing accuracy
      const lookAhead = 0.1;
      const scheduleUntil = now + lookAhead;

      // Per-lane independent scheduling (supports polyrhythmic clock divisions)
      lanes.forEach((lane, laneIndex) => {
        const wasEnabled = this.prevLaneEnabled[laneIndex] ?? false;
        const justEnabled = lane.enabled && !wasEnabled;
        if (lane.voices.length === 0) {
          this.prevLaneEnabled[laneIndex] = false;
          return;
        }

        const sequencer = this.euclidSequencers[laneIndex];
        if (!sequencer) return;

        // Per-sequencer step duration from its own clock division
        const laneStepDuration = clockDivToSec(sequencer.clockDiv);
        const laneSwing = normalizeSequencerSwing(sequencer.swing);
        const { source: laneClockSource, join: joinPolicy } = this.euclidPartTiming[laneIndex]!;
        const isMutedAt = updateSequencerResumeRuntimeLane({
          state: this.resumeRuntime,
          laneIndex,
          requestedMuted: lane.muted,
          policy: sequencerResumeQuantizationForLane(this.params, 'drum', laneIndex + 1),
          now,
          nextBoundaryTime: (policy) => policy === 'nextBar'
            ? getNextBarBoundaryCtxTime(laneClockSource, this.params, anchors, nowWallSec, now)
            : getNextBeatGridCtxTime(
              laneClockSource,
              60 / Math.max(1, getEffectiveSequencerBpm(this.params)),
              anchors,
              nowWallSec,
              now,
            ),
        });
        if (justEnabled && joinPolicy === 'bar') {
          this.euclidCurrentStep[laneIndex] = 0;
          this.trigConditionCounters[laneIndex] = [];
          sequencer.stepIndex = 0;
          sequencer.hitCount = 0;
          sequencer.totalStepCount = 0;
          sequencer.nextTime = getNextBarBoundaryCtxTime(
            laneClockSource,
            this.params,
            anchors,
            nowWallSec,
            now,
          );
        } else if (justEnabled || sequencer.nextTime <= 0 || now - sequencer.nextTime > timeJumpThreshold) {
          sequencer.nextTime = getNextBeatGridCtxTime(
            laneClockSource,
            laneStepDuration,
            anchors,
            nowWallSec,
            now,
          );
        }

        this.applyEuclidOverridesToSequencer(sequencer, laneIndex);

        const sourceFlags: Record<DrumVoiceType, boolean> = {
          sub: false, kick: false, click: false,
          beepHi: false, beepLo: false, noise: false, membrane: false,
        };
        lane.voices.forEach((voice) => { sourceFlags[voice] = true; });
        sequencer.sources = sourceFlags;

        const ov = this.stepOverrides;
        const pattern = sequencer.trigger.pattern;

        // Advance this lane independently based on its own nextTime
        while (sequencer.nextTime < scheduleUntil) {
          const laneStep = sequencer.stepIndex % lane.steps;

          // Apply per-sequencer swing (delay offbeat steps)
          const swingOff = (sequencer.stepIndex % 2 === 1) ? laneStepDuration * laneSwing * 0.5 : 0;
          const scheduleTime = sequencer.nextTime + swingOff;
          const delayMs = Math.max(0, (scheduleTime - now) * 1000);

          // Evolve at bar boundaries
          sequencer.totalStepCount++;
          if (sequencer.stepIndex === 0 && sequencer.totalStepCount > 1) {
            // Double-gate on both the sequencer state and the persistent config
            const evolveEnabled = sequencer.evolve.enabled && (this.euclidEvolveConfigs[laneIndex]?.enabled ?? false);
            if (evolveEnabled) {
            const bar = Math.floor(sequencer.totalStepCount / lane.steps);
            const drumTension = getEffectiveTension(
              this.params.tension ?? 0.3,
              this.params.drumTensionMode ?? 'bypass',
              this.params.drumTensionValue ?? 0,
            );
            const dlLaneEnabled = this.subLaneEnabled[laneIndex] ?? {};
            const configEnabledSubs = this.euclidEvolveConfigs[laneIndex]?.enabledSubLanes;
            const drumEnabledSubs = DRUM_AUDIO_SUB_LANE_KEYS
              .filter(sl => dlLaneEnabled[sl] === true)
              .filter(sl => !configEnabledSubs || configEnabledSubs.includes(sl));
            const evolved = evolveSequencer(sequencer, bar, {
              effectiveTension: Math.max(0, drumTension),
              scaleIntervals: this.scaleIntervals,
              enabledSubLanes: drumEnabledSubs,
            });
            if (evolved !== sequencer) {
              Object.assign(sequencer, evolved);
              this.euclidSwings[laneIndex] = sequencer.swing;
              this.onEuclidEvolveTrigger?.(laneIndex);
              // Push evolved sub-lane values back to UI visualizer
              this.pushEvolvedOverridesToUI(laneIndex, sequencer);
            }
            }
          }

          // Check trigger pattern at the current trigger step
          if (pattern[laneStep]) {
            // Trig condition gate (Elektron-style n:N)
            const tcArr = ov.trigCondition?.[laneIndex] ?? null;
            const tc: [number, number] = (tcArr && tcArr[laneStep]) ? tcArr[laneStep] : [1, 1];
            // Ensure counter array is initialized for this lane
            const currentCounters = this.trigConditionCounters[laneIndex] ?? [];
            if (currentCounters.length < lane.steps) {
              this.trigConditionCounters[laneIndex] = new Array(lane.steps).fill(0);
            }
            const laneCounters = this.trigConditionCounters[laneIndex]!;
            // Increment visit counter for this step
            laneCounters[laneStep] = (laneCounters[laneStep] ?? 0) + 1;
            const visitCount = laneCounters[laneStep] ?? 1;
            // Gate: fire only when ((visitCount - 1) % N) + 1 === n
            const trigCondPassed = tc[1] <= 1 || (((visitCount - 1) % tc[1]) + 1 === tc[0]);

	            const stepProbability = Math.max(0, Math.min(1, sequencer.trigger.probability[laneStep] ?? 1));
	            if (trigCondPassed && this.rng() <= lane.prob * stepProbability) {
	              const exprRange = sequencer.expression.enabled ? this.expressionSubLaneRanges[laneIndex] : null;
	              const morphRange = sequencer.morph.enabled ? this.morphSubLaneRanges[laneIndex] : null;
	              const distanceRange = sequencer.distance.enabled ? this.distanceSubLaneRanges[laneIndex] : null;

	              // Velocity: use expression sub-lane sequence or a per-trigger random value
	              // when the lane is in range mode.
	              let velocitySource = 1.0;
	              if (sequencer.expression.enabled) {
	                if (exprRange) {
	                  velocitySource = exprRange.min + this.rng() * (exprRange.max - exprRange.min);
	                } else {
	                  const exprIndex = seqLaneIndex(sequencer.expression, sequencer.hitCount);
	                  velocitySource = sequencer.expression.velocities[exprIndex] ?? 1.0;
	                }
	              }
	              const velocity = Math.max(0, Math.min(1, velocitySource)) * lane.level;
	              const selectedVoice = seqPickVoice(sequencer) ?? lane.voices[Math.floor(this.rng() * lane.voices.length)];
	              if (!selectedVoice) continue;

	              // Compute per-trigger morph override from sub-lane data or range mode
	              if (morphRange) {
	                this.triggerMorphOverride = morphRange.min + this.rng() * (morphRange.max - morphRange.min);
	              } else if (sequencer.morph.enabled && sequencer.morph.values.length > 0) {
	                const morphIndex = seqLaneIndex(sequencer.morph, sequencer.hitCount);
	                this.triggerMorphOverride = sequencer.morph.values[morphIndex % sequencer.morph.values.length] ?? null;
	              } else {
	                this.triggerMorphOverride = null;
	              }

	              // Compute per-trigger distance override from sub-lane data or range mode
	              if (distanceRange) {
	                this.triggerDistanceOverride = distanceRange.min + this.rng() * (distanceRange.max - distanceRange.min);
	              } else if (sequencer.distance.enabled && sequencer.distance.values.length > 0) {
	                const distIndex = seqLaneIndex(sequencer.distance, sequencer.hitCount);
	                this.triggerDistanceOverride = sequencer.distance.values[distIndex % sequencer.distance.values.length] ?? null;
	              } else {
	                this.triggerDistanceOverride = null;
	              }

              // Compute per-trigger pitch override from sub-lane data (semitone offset for A=432 tuning)
              if (sequencer.pitch.enabled && sequencer.pitch.offsets.length > 0) {
                const pitchIndex = seqLaneIndex(sequencer.pitch, sequencer.hitCount);
                let rawPitch = sequencer.pitch.offsets[pitchIndex % sequencer.pitch.offsets.length] ?? null;
                this.triggerPitchOverride = rawPitch;
              } else {
                this.triggerPitchOverride = null;
              }

              // Ratchet: polyrhythmic, using its own length with the shared expression direction.
              const drRatchetArr = sequencer.trigger.ratchet;
              const drRatchetSteps = drRatchetArr?.length ?? 0;
              let ratchetVal = 1;
              if (drRatchetSteps > 0) {
                const ratchetIdx = seqLaneIndex({ enabled: true, steps: drRatchetSteps, direction: sequencer.expression.direction, _ppForward: true }, sequencer.hitCount);
                ratchetVal = clampSequencerRatchet(drRatchetArr[ratchetIdx % drRatchetSteps]);
              }
              const ratchet = ratchetVal;
              // Ratchet: N rapid retriggers within the step, each with tighter envelope
              const ratchetWindow = laneStepDuration / ratchet;
              for (let r = 0; r < ratchet; r++) {
                const rTime = scheduleTime + r * ratchetWindow;
                if (isMutedAt(rTime)) continue;
                this.triggerRatchetDecayCap = ratchet > 1 ? ratchetWindow * 0.8 : Infinity;
                this.triggerRatchetAttackCap = ratchet > 1 ? ratchetWindow * 0.15 : Infinity;
                this.triggerVoice(selectedVoice, velocity, rTime);
                this.euclidLastScheduledAttack[laneIndex] = Math.max(this.euclidLastScheduledAttack[laneIndex]!, rTime);
                this.triggerRatchetDecayCap = Infinity;
                this.triggerRatchetAttackCap = Infinity;
              }

              this.triggerMorphOverride = null;
              this.triggerDistanceOverride = null;
              this.triggerPitchOverride = null;
              sequencer.hitCount += 1;
            }
          }

          this.queueEuclidVisualStep(
            laneIndex,
            laneStep,
            sequencer.hitCount,
            delayMs,
          );

          // Advance trigger step
          sequencer.stepIndex = (sequencer.stepIndex + 1) % lane.steps;
          sequencer.nextTime += laneStepDuration;
        }

        this.prevLaneEnabled[laneIndex] = true;
      });

      // Global bar counter (use shortest lane step duration as reference)
      this.euclidGlobalStepCount += 1;
      
      // Schedule next iteration
      this.euclidScheduleTimer = window.setTimeout(scheduleEuclid, 50);
      } catch (err) {
        console.error('[DrumSynth] Scheduler error:', err);
        // Recover by rescheduling
        this.euclidScheduleTimer = window.setTimeout(scheduleEuclid, 100);
      }
    };
    
    scheduleEuclid();
  }
  
  private stopEuclidScheduler(): void {
    if (this.euclidScheduleTimer) {
      clearTimeout(this.euclidScheduleTimer);
      this.euclidScheduleTimer = null;
    }
    this.clearEuclidVisualTimers(true);
    this.prevLaneEnabled = makeDrumEuclidLaneArray(() => false);
    resetSequencerResumeRuntimeState(this.resumeRuntime);
    this.euclidSequencers = [];
    this.onStepPositionChange?.(makeDrumEuclidLaneArray(() => 0), makeDrumEuclidLaneArray(() => 0));

    // Release all active voice pool entries so sounds don't sustain past stop
    const now = this.ctx.currentTime;
    for (const voice of Object.keys(this.voicePools) as DrumVoiceType[]) {
      const pool = this.voicePools[voice];
      for (const entry of pool) {
        try {
          entry.outGain.gain.cancelScheduledValues(now);
          entry.outGain.gain.setValueAtTime(entry.outGain.gain.value, now);
          entry.outGain.gain.linearRampToValueAtTime(0, now + 0.01);
        } catch { /* already disconnected */ }
      }
      pool.length = 0;
    }
    // Tell WASM drum worklet to silence all voices
    if (this.wasmReady && this.wasmNode) {
      this.wasmNode.port.postMessage({ type: 'allNotesOff' });
    }
  }
  
  // ═══════════════════════════════════════════════════════════════════════════
  // CLEANUP
  // ═══════════════════════════════════════════════════════════════════════════
  
  dispose(): void {
    this.stop();

    // Stop transient node cleanup timer
    this.stopTransientCleanupTimer();

    // Force-disconnect all per-trigger transient nodes (oscillators, gains, filters, etc.)
    this.forceDisconnectAllTransientNodes();

    // Clear voice pools
    const voiceTypes: DrumVoiceType[] = ['sub', 'kick', 'click', 'beepHi', 'beepLo', 'noise', 'membrane'];
    for (const v of voiceTypes) {
      for (const entry of this.voicePools[v]) {
        try { entry.outGain.disconnect(); } catch { /* ok */ }
      }
      this.voicePools[v] = [];
    }

    this.euclidPatternCache.clear();
    this.waveshaperCurveCache.clear();

    for (const voice of voiceTypes) {
      const analyser = this.voiceAnalysers[voice];
      if (analyser) {
        try { this.voiceBusGains[voice]?.disconnect(analyser); } catch { /* ok */ }
        try { analyser.disconnect(); } catch { /* ok */ }
        delete this.voiceAnalysers[voice];
      }
      const bus = this.voiceBusGains[voice];
      if (bus) {
        try { bus.disconnect(); } catch { /* ok */ }
      }
      const sendNode = this.delaySends[voice];
      if (sendNode) {
        try {
          sendNode.disconnect();
        } catch {
          // ignore disconnect errors during dispose
        }
        this.delaySends[voice] = null;
      }
    }
    if (this.sharedDelayMasterSend) {
      try {
        this.sharedDelayMasterSend.disconnect();
      } catch {
        // ignore disconnect errors during dispose
      }
      this.sharedDelayMasterSend = null;
    }

    try { this.delayLeftNode?.disconnect(); } catch {}
    try { this.delayRightNode?.disconnect(); } catch {}
    try { this.delayFeedbackL?.disconnect(); } catch {}
    try { this.delayFeedbackR?.disconnect(); } catch {}
    try { this.delayFilterL?.disconnect(); } catch {}
    try { this.delayFilterR?.disconnect(); } catch {}
    try { this.delayMerger?.disconnect(); } catch {}
    try { this.delayWetGain?.disconnect(); } catch {}

    this.delayLeftNode = null;
    this.delayRightNode = null;
    this.delayFeedbackL = null;
    this.delayFeedbackR = null;
    this.delayFilterL = null;
    this.delayFilterR = null;
    this.delayMerger = null;
    this.delayWetGain = null;
    this.noiseBuffer = null;
    this.onDrumTrigger = null;
    this.onMorphTrigger = null;

    this.preFaderBus.disconnect();
    this.masterGain.disconnect();
    this.reverbSend.disconnect();
  }
}
