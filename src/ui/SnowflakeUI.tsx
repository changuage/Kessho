/**
 * Snowflake UI Component (Procedural Version)
 * 
 * Instant recursive branching snowflake - no particles, no worker.
 * Each arm's complexity is computed directly from its slider value.
 * Changes are immediate with no regeneration delay.
 */

import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { SliderState, SavedPreset, type SliderMode } from './state';
import { JourneyState, JourneyConfig, JourneyNode } from '../audio/journeyTypes';
import { PHRASE_LENGTH } from '../audio/harmony';
import { useSliderHelp } from './SliderHelpOverlay';
import type { PresetSummary } from '../presets/types';
import type { JourneyValidationResult } from '../presets/journeyPresetCodec';
import { isMobileDevice } from '../platform';
import { SnowflakePresetLoader } from './SnowflakePresetLoader';
import { useSnowflakeV2, ENGINE_GROUPS, type ArmSnowflake, type StarDirection } from './snowflakeV2';
import { readSnowflakeDualControlRange } from './snowflakeV2/useSnowflakeV2';
import {CutIcon,pigment} from './cutPaper/CutIcon';
import { branchSends, PaperBranch } from './snowflakeV2/PaperBranch';
import { PaperCentre, reverbRadius } from './snowflakeV2/PaperCentre';
import { projectFan } from './snowflakeV2/fanRouting';
import {bearing,fanLayout,reach} from './snowflakeV2/fan';
import { getRuntimeSliderPosition } from './runtimeSliderState';
import { getRuntimeValue } from './runtimeValueState';
import { useRuntimeProjectionVersion } from './runtimeProjectionState';
import { resolveEffectiveSliderValue } from './sliderSystem/effectiveValue';

import './cutPaper/globalSnowExact.css';

/** Set to true to enable V2 snowflake rendering. Flip to false to revert to V1. */
const SNOWFLAKE_V2_ENABLED = true;
function snowflakeKeyValue(key: string, value: number): number | undefined {
  switch (key) {
    case 'ArrowRight': case 'ArrowUp': return Math.min(1, value + .01);
    case 'ArrowLeft': case 'ArrowDown': return Math.max(0, value - .01);
    case 'PageUp': return Math.min(1, value + .1);
    case 'PageDown': return Math.max(0, value - .1);
    case 'Home': return 0;
    case 'End': return 1;
    default: return undefined;
  }
}
function snowflakeSliderKeys(event: React.KeyboardEvent<SVGCircleElement>, value: number, commit: (next: number) => void) {
  const next = snowflakeKeyValue(event.key, value);
  if (next === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  commit(next);
}


// Unicode symbols with text variation selector (U+FE0E) to prevent emoji rendering on mobile
const TEXT_SYMBOLS = {
  play: '▶\uFE0E',
  stop: '■\uFE0E',
  record: '●\uFE0E',
  hexagon: '⬡\uFE0E',
  sparkle: '☳\uFE0E',
  diamond: '⟡\uFE0E',
  visualizer: '\u06DE',
} as const;

// Format recording time as M:SS
function formatRecordingTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Re-export SavedPreset for backwards compatibility
export type { SavedPreset };

function PaperTransportIcon({kind}:{kind:'play'|'stop'|'visualizer'|'journey'|'advanced'|'sun'|'moon'}) {
 const content={
  play:<path d="M8 5L20 12 8 19Z" fill="currentColor"/>,
  stop:<path d="M7 7h10v10H7Z" fill="currentColor"/>,
  visualizer:<path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4"/>,
  journey:<path d="M12 3 21 12 12 21 3 12Z"/>,
  advanced:<path d="M3 5h9m4 0h5M3 12h4m4 0h10M3 19h12m4 0h2M12 2v6M7 9v6M15 16v6"/>,
  sun:<><circle cx="12" cy="12" r="4.3"/><path d="M12 1.8v3m0 14.4v3M1.8 12h3m14.4 0h3M4.7 4.7l2.1 2.1m10.4 10.4 2.1 2.1M4.7 19.3l2.1-2.1M17.2 6.8l2.1-2.1"/></>,
  moon:<path d="M20.5 15.3A9 9 0 0 1 8.7 3.5 9 9 0 1 0 20.5 15.3Z"/>,
 }[kind];
 return <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">{content}</svg>;
}

interface SnowflakeUIProps {
  state: SliderState;
  onChange: (key: keyof SliderState, value: number) => void;
  onShowAdvanced: () => void;
  onShowJourney?: () => void;
  onShowVisualizer?: () => void;
  onTogglePlay: () => void;
  onLoadPreset: (preset: SavedPreset) => boolean | void | Promise<boolean | void>;
  journeyPresets?: PresetSummary[];
  onLoadJourneyPreset?: (name: string) => void | Promise<void>;
  presets: SavedPreset[];
  isPlaying: boolean;
  // Recording display (read-only - recording controlled from Advanced UI)
  isRecording?: boolean;
  recordingDuration?: number;
  onStopRecording?: () => void;
  // Journey status bar (shown when journey is playing)
  journeyState?: JourneyState;
  journeyConfig?: JourneyConfig | null;
  isJourneyPlaying?: boolean;
  activeJourneyName?: string;
  journeyValidation?: JourneyValidationResult;
  sliderModes?: Record<string, SliderMode>;
  dualSliderRanges?: Partial<Record<keyof SliderState, { min: number; max: number } | undefined>>;
  onDualRangeChange?: (key: keyof SliderState, min: number, max: number) => void;
  presetName?: string;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

// Macro slider configuration
// 6 prongs starting from top, going clockwise: Reverb, Synth, Granular, Lead, Drum, Nature
// Length = level, Width/complexity = reverb send (except Reverb which has no send)
interface MacroSlider {
  key: keyof SliderState;           // Level parameter (controls prong length)
  reverbSendKey?: keyof SliderState; // Reverb send parameter (controls prong width/complexity)
  label: string;
  min: number;
  max: number;
  color: string;
}

const MACRO_SLIDERS: MacroSlider[] = [
  { key: 'reverbLevel', reverbSendKey: 'reverbDecay', label: 'Reverb', min: 0, max: 2, color: '#E8DCC4' },          // Warm cream - width = decay
  { key: 'synthLevel', reverbSendKey: 'pad1ReverbSend', label: 'Pad 1', min: 0, max: 1, color: '#C4724E' },         // Muted orange
  { key: 'granularLevel', reverbSendKey: 'granularReverbSend', label: 'Granular', min: 0, max: 4, color: '#7B9A6D' }, // Sage green
  { key: 'lead1Level', reverbSendKey: 'lead1ReverbSend', label: 'Lead', min: 0, max: 1, color: '#D4A520' },            // Mustard gold
  { key: 'drumLevel', reverbSendKey: 'drumReverbSend', label: 'Drum', min: 0, max: 1, color: '#8B5CF6' },            // Purple
  { key: 'natureLevel', reverbSendKey: 'natureReverbSend', label: 'Nature', min: 0, max: 1, color: '#A6B98A' },
];

const SNOWFLAKE_RUNTIME_KEYS: readonly (keyof SliderState)[] = Array.from(new Set<keyof SliderState>([
  'masterVolume',
  'tension',
  'reverbLevel',
  'reverbDecay',
  'reverbDiffusion',
  ...MACRO_SLIDERS.flatMap((slider) => [slider.key, slider.reverbSendKey]),
  ...ENGINE_GROUPS.flatMap((engine) => [
    engine.levelKey,
    engine.sends.delayA,
    engine.sends.delayB,
    engine.sends.granular,
    engine.sends.degrade,
    engine.sends.freeze,
    engine.sends.reverb,
  ]),
].filter((key): key is keyof SliderState => key !== null && key !== undefined)));

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function getSnowflakeRuntimeNumber(
  state: SliderState,
  key: keyof SliderState,
  sliderModes?: Record<string, SliderMode>,
  dualSliderRanges?: Partial<Record<keyof SliderState, { min: number; max: number } | undefined>>,
): number | null {
  const authored = state[key];
  if (typeof authored !== 'number' || !Number.isFinite(authored)) return null;

  const keyString = String(key);
  const liveValue = getRuntimeValue(keyString);
  const mode = sliderModes?.[keyString] ?? 'single';
  const runtimePosition = getRuntimeSliderPosition(keyString, mode);
  const range = (dualSliderRanges as Partial<Record<string, { min: number; max: number } | undefined>> | undefined)?.[keyString];
  return resolveEffectiveSliderValue({
    authoredValue: authored,
    mode,
    range: range ? [range.min, range.max] : undefined,
    runtimePosition,
    runtimeValue: liveValue,
  });
}

function resolveSnowflakeRuntimeState(
  state: SliderState,
  sliderModes?: Record<string, SliderMode>,
  dualSliderRanges?: Partial<Record<keyof SliderState, { min: number; max: number } | undefined>>,
): SliderState {
  if (!sliderModes && !dualSliderRanges) return state;

  let nextState: SliderState | null = null;
  for (const key of SNOWFLAKE_RUNTIME_KEYS) {
    const value = getSnowflakeRuntimeNumber(state, key, sliderModes, dualSliderRanges);
    if (value === null) continue;
    if (Math.abs(value - (state[key] as number)) <= 0.0005) continue;
    nextState ??= { ...state };
    (nextState as unknown as Record<string, number>)[String(key)] = value;
  }

  return nextState ?? state;
}

// Logarithmic scaling: lower values get more slider space
// Uses power curve: slider position = value^(1/curve), value = slider^curve
const LOG_CURVE = 2.5; // Higher = more space for lower values

// Convert actual value (min-max) to slider position (0-1) with log scaling
function valueToSliderPosition(value: number, min: number, max: number): number {
  const normalized = (value - min) / (max - min);
  return Math.pow(normalized, 1 / LOG_CURVE);
}

// Convert slider position (0-1) to actual value (min-max) with log scaling
function sliderPositionToValue(position: number, min: number, max: number): number {
  const curved = Math.pow(position, LOG_CURVE);
  return min + curved * (max - min);
}

function getSendValue(state: SliderState, key: keyof SliderState | null | undefined): number {
  if (!key) return 0;
  const value = state[key];
  return typeof value === 'number' ? value : 0;
}

// Get normalized arm values (0-1) from current state - with log scaling for display
// Returns { lengths, widths } where lengths are based on level and widths on reverb send
function getArmValues(state: SliderState): { lengths: number[], widths: number[] } {
  const lengths = MACRO_SLIDERS.map(slider => {
    const value = state[slider.key] as number;
    return Math.max(0, Math.min(1, valueToSliderPosition(value, slider.min, slider.max)));
  });
  
  const widths = MACRO_SLIDERS.map(slider => {
    if (!slider.reverbSendKey) return 0.3; // No width control, use base width
    const sendValue = state[slider.reverbSendKey] as number;
    const normalized = Math.max(0, Math.min(1, sendValue));
    // Apply exponential curve so lower values show more complexity
    // Drum gets very aggressive curve (0.1): 1% → 63%, 5% → 78%, 10% → 79%
    // Others use sqrt curve (0.5): 25% → 50%, 50% → 71%
    const exponent = slider.reverbSendKey === 'drumReverbSend' ? 0.1 : 0.5;
    return Math.pow(normalized, exponent);
  });
  
  return { lengths, widths };
}

// Seeded random for consistent branch patterns
function seededRandom(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

// Draw a single arm with recursive branching
// complexity (0-1) controls prong LENGTH (how far it extends)
// width (0-1) controls THICKNESS and branch density (reverb send amount)
// highlightColor (optional) - if provided, branches glow with this color
function drawArm(
  ctx: CanvasRenderingContext2D,
  complexity: number,  // 0-1, controls prong length and main structure
  width: number,       // 0-1, controls line thickness and branch density (reverb send)
  armIndex: number,
  maxLength: number,
  baseWidth: number,
  highlightColor?: string  // Optional highlight color for branches when dragging width
) {
  const rng = seededRandom(armIndex * 1000 + 42);
  
  // Width affects branch density and line thickness (reduced by ~20% for cleaner look)
  const widthMultiplier = 0.4 + width * 1.2; // 0.4x to 1.6x thickness
  const branchDensity = 0.2 + width * 0.6;   // 20-80% branch probability based on width
  
  // Complexity affects depth and length
  const maxDepth = Math.floor(1 + complexity * 3);  // 1-4 levels deep
  const branchProbability = branchDensity;
  
  // Main stem length scales with complexity (length)
  const stemLength = maxLength * (0.3 + complexity * 0.7);
  
  // Number of main shoots - more with higher width (reduced from 2-6 to 2-5)
  const numMainShoots = Math.floor(2 + width * 3);  // 2-5 main shoots based on width
  
  // Draw the main stem first - thickness based on width
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(stemLength, 0);
  ctx.strokeStyle = 'rgba(220, 235, 255, 0.95)';
  ctx.lineWidth = baseWidth * widthMultiplier;
  ctx.lineCap = 'round';
  ctx.stroke();
  
  // Draw main shoots along the stem
  for (let i = 0; i < numMainShoots; i++) {
    // Position along stem (evenly distributed, starting at 20%)
    const t = 0.2 + (i / numMainShoots) * 0.7;
    const shootX = stemLength * t;
    
    // Shoot length decreases toward the tip, also affected by width
    const shootLength = stemLength * (0.5 - t * 0.3) * (0.4 + width * 0.6);
    
    // Branch angle - steeper near base, flatter near tip
    const shootAngle = 0.8 - t * 0.3 + rng() * 0.2;  // ~45-30 degrees
    
    // Draw shoot on one side (mirroring happens at arm level)
    drawBranch(
      shootX, 0,
      shootAngle,
      shootLength,
      baseWidth * 0.7 * widthMultiplier,
      1
    );
  }
  
  // End crystal - size based on width (reduced by 20%)
  ctx.beginPath();
  ctx.arc(stemLength, 0, baseWidth * 0.5 * widthMultiplier, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(230, 245, 255, 0.9)';
  ctx.fill();
  
  function drawBranch(
    x: number, 
    y: number, 
    angle: number, 
    length: number, 
    branchWidth: number, 
    depth: number
  ) {
    if (depth > maxDepth || length < 4) return;
    
    // Calculate end point
    const endX = x + Math.cos(angle) * length;
    const endY = y + Math.sin(angle) * length;
    
    // Draw the branch line - use highlight color if provided
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    if (highlightColor) {
      // Highlighted: glow with the highlight color
      ctx.strokeStyle = highlightColor;
      ctx.shadowColor = highlightColor;
      ctx.shadowBlur = 8;
    } else {
      ctx.strokeStyle = `rgba(220, 235, 255, ${0.85 - depth * 0.12})`;
      ctx.shadowBlur = 0;
    }
    ctx.lineWidth = Math.max(1, branchWidth);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.shadowBlur = 0;  // Reset shadow
    
    // Add sub-branches based on width (reverb send controls complexity)
    if (depth < maxDepth) {
      const numBranches = Math.floor(1 + branchDensity * 2.5);  // 1-3 sub-branches based on reverb send
      
      for (let i = 0; i < numBranches; i++) {
        if (rng() > branchProbability) continue;
        
        // Position along the branch (25% to 85% of length)
        const t = 0.25 + rng() * 0.6;
        const branchX = x + Math.cos(angle) * length * t;
        const branchY = y + Math.sin(angle) * length * t;
        
        // Branch angle (40-70 degrees off parent)
        const branchAngle = 0.7 + rng() * 0.5;
        
        const subLength = length * (0.45 + rng() * 0.25);
        const subWidth = branchWidth * 0.65;
        
        // Sub-branch (same side as parent, creating feather pattern)
        drawBranch(
          branchX, branchY,
          angle + branchAngle,
          subLength,
          subWidth,
          depth + 1
        );
      }
    }
    
    // Tiny crystal at branch ends (reduced by 20%)
    if (depth >= maxDepth - 1 || length < 10) {
      ctx.beginPath();
      ctx.arc(endX, endY, branchWidth * 0.65, 0, Math.PI * 2);
      if (highlightColor) {
        ctx.fillStyle = highlightColor;
        ctx.shadowColor = highlightColor;
        ctx.shadowBlur = 6;
      } else {
        ctx.fillStyle = 'rgba(220, 240, 255, 0.8)';
      }
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
}

const SnowflakeUI: React.FC<SnowflakeUIProps> = ({ state, onChange, onShowAdvanced, onShowJourney, onShowVisualizer, onTogglePlay, onLoadPreset, journeyPresets = [], onLoadJourneyPreset, presets, isPlaying, isRecording, recordingDuration, onStopRecording, journeyState, journeyConfig, isJourneyPlaying, activeJourneyName, journeyValidation, sliderModes: modes, dualSliderRanges: ranges, onDualRangeChange, presetName, theme = 'dark', onToggleTheme }) => {
  const [loadingStatePreset, setLoadingStatePreset] = useState(false);
  const loadStatePreset = async (preset: SavedPreset) => {
    if (loadingStatePreset) return false;
    setLoadingStatePreset(true);
    try {
      return await onLoadPreset(preset);
    } finally {
      setLoadingStatePreset(false);
    }
  };
  const light=theme==='light';
  const snowInk='var(--cp-ink,'+(light?'#17283c':'#faefdf')+')';
  const snowPaper='var(--cp-paper,'+(light?'#faefdf':'#111c2a')+')';
  const snowSoft='var(--cp-soft,'+(light?'#425568':'#dbccba')+')';
  const snowLine='var(--cp-line,'+(light?'#17283c44':'#faefdf44')+')';
  const STATUS_COLORS={
    popup:snowPaper,popupBorder:snowLine,text:snowInk,textMuted:snowSoft,
    filledNode:light?'#416452':'#a2c2a8',morphingConnection:light?'#38667e':'#92bcd1',endConnection:snowSoft,
  };

  const { announceHelp } = useSliderHelp();
  const bindHelp = useCallback((helpKey: string) => ({
    onMouseEnter: () => announceHelp(helpKey),
    onPointerDown: () => announceHelp(helpKey),
    onFocus: () => announceHelp(helpKey),
  }), [announceHelp]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);  // Dragging prong handle (level)
  const [hovering, setHovering] = useState<number | null>(null);
  const [draggingWidth, setDraggingWidth] = useState<number | null>(null);  // Dragging prong body (reverb send)
  const [hoveringWidth, setHoveringWidth] = useState<number | null>(null);
  const dragStartXRef = useRef<number>(0);  // Track start X position for tangential drag
  const dragStartYRef = useRef<number>(0);  // Track start Y position for tangential drag
  const dragStartValueRef = useRef<number>(0);  // Track initial reverb send value
  const specialDragStartValueRef = useRef<number>(0);
  const specialDragStartYRef = useRef<number>(0);
  // Special drag states: 'hexagon' for tension, 'ring' for master volume, 'reverb' for global ornament.
  const [specialDrag, setSpecialDrag] = useState<'hexagon' | 'ring' | 'reverb' | null>(null);
  const [specialHover, setSpecialHover] = useState<'hexagon' | 'ring' | 'reverb' | null>(null);
  const [showControls, setShowControls] = useState(true);
  const [keyboardControlFocused, setKeyboardControlFocused] = useState(false);
  const focusedLevelRef = useRef<string | null>(null);
  const pendingStarFocusRef = useRef<string | null>(null);
  const snowControlsRef = useRef<HTMLDivElement>(null);
  const masterControlRef = useRef<SVGCircleElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  
  // Journey status bar expanded state
  const [statusBarExpanded, setStatusBarExpanded] = useState(false);
  
  // Auto-hide controls after inactivity
  const resetHideTimer = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      setShowControls(false);
    }, 3000); // Hide after 3 seconds of inactivity
  }, []);
  
  // Clear timer on unmount
  useEffect(() => {
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, []);
  
  // Start the hide timer initially
  useEffect(() => {
    resetHideTimer();
  }, [resetHideTimer]);

  // Responsive canvas size - smaller on mobile
  const [windowSize, setWindowSize] = useState({ width: typeof window !== 'undefined' ? window.innerWidth : 800, height: typeof window !== 'undefined' ? window.innerHeight : 600 });
  useEffect(() => {
    const handleResize = () => setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    // Set initial size
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const runtimeProjectionVersion = useRuntimeProjectionVersion(SNOWFLAKE_RUNTIME_KEYS as readonly string[]);
  const { values: snowflakeState, sliderModes, dualSliderRanges, locked } = useMemo(
    () => projectFan(resolveSnowflakeRuntimeState(state, modes, ranges), modes, ranges),
    [ranges, runtimeProjectionVersion, modes, state],
  );

  // --- Snowflake V2 hook (no-op when disabled, zero cost) ---
  const v2 = useSnowflakeV2(snowflakeState, onChange, {
    sliderModes,
    dualSliderRanges,
    onDualRangeChange,
  });
  
  // Calculate canvas size based on viewport - fully responsive
  // Mobile (width < 1024px): use 87.5% (25% larger for better touch targets)
  // Desktop: use original 70% of smaller dimension, capped at 550px
  const smallerDimension = Math.min(windowSize.width, windowSize.height - 100);
  const isMobile = windowSize.width < 1024;
  const disablePresetPopupBlur = isMobile || isMobileDevice();
  const canvasSize = isMobile 
    ? Math.max(250, Math.min(smallerDimension * 0.95, 650))
    : Math.max(250, Math.min(smallerDimension * 0.78, 650));
  const centerX = canvasSize / 2;
  const centerY = canvasSize / 2;
  
  // Scale factors for responsive sizing
  const scaleFactor = canvasSize / 600;
  
  // Fixed base values for reference (scaled)
  const baseHexRadius = 35 * scaleFactor;
  const outerRingRadius = 250 * scaleFactor;
  // In V2, master volume controls visual brightness/presence, not snowflake size.
  const masterPresence = clamp01(snowflakeState.masterVolume);
  const masterScale = SNOWFLAKE_V2_ENABLED ? 1 : masterPresence;
  
  // Tension controls inner hexagon size (0% = normal, 100% = 3x)
  const hexagonScale = 1 + snowflakeState.tension * 2;  // 1x to 3x
  
  const baseRadius = 35 * scaleFactor * hexagonScale;
  const maxProngLength = 160 * scaleFactor * masterScale;
  const maxArmLength = 220 * scaleFactor * masterScale;
  const v2ReverbLevel = clamp01(snowflakeState.reverbLevel);
  const showV2Controls = showControls || keyboardControlFocused || v2.draggingArm !== null || specialDrag !== null || v2.stars.some((star) => star.activePoint !== null);
  // A level set to zero can remove its real arm from the scene. Never transfer keyboard
  // focus to a newly assigned engine at the same slot; return it to the stable master control.
  useEffect(() => {
    if (!focusedLevelRef.current) return;
    if (v2.arms.some(arm => !arm.isMirror && arm.engine.id === focusedLevelRef.current)) return;
    focusedLevelRef.current = null;
    if (document.activeElement === document.body || !snowControlsRef.current?.contains(document.activeElement)) {
      masterControlRef.current?.focus();
    }
  }, [v2.arms]);
  useEffect(() => {
    const engine = pendingStarFocusRef.current;
    if (!engine) return;
    const target = snowControlsRef.current?.querySelector<SVGCircleElement>(`[data-snow-star="${engine}"] [role="slider"]`);
    if (target) { pendingStarFocusRef.current = null; target.focus(); }
  }, [v2.stars]);
  const selected=v2.arms.find(a=>!a.isMirror&&v2.stars[a.slot]?.isOpen);
  const fan=selected&&fanLayout(canvasSize,selected.slot,selected.normalizedLevel,selected.engine.sends);
  const cx=fan?.x??centerX,cy=fan?.y??centerY,zoom=fan?.s??scaleFactor;
  const masterX=centerX-Math.max(23,scaleFactor*31),masterSpan=canvasSize*.085;
  const base = reverbRadius(v2ReverbLevel);
  const armsBySlot = new Map(v2.arms.map(arm => [arm.slot, arm]));
  const tip=(a:ArmSnowflake,level=a.normalizedLevel)=>({
    x:cx+Math.cos(bearing(a.slot))*reach(level)*zoom,
    y:cy+Math.sin(bearing(a.slot))*reach(level)*zoom
  });
  const send=(a:ArmSnowflake,key:StarDirection)=>clamp01(getSendValue(snowflakeState,a.engine.sends[key]));
  const percent=(n:number)=>Math.round(n*100)+'%';
  const rangeText=(n:number,r:ReturnType<typeof readSnowflakeDualControlRange>)=>r?
    percent(n)+' midpoint, range '+percent(r.minNorm)+'–'+percent(r.maxNorm):percent(n);
  const label=(x:number,y:number,text:string)=><text x={x} y={y} fontSize={canvasSize<500?11:12}
    textAnchor="middle" fill={snowInk} stroke={snowPaper} strokeWidth={4} paintOrder="stroke"
    fontWeight="500" pointerEvents="none">{text}</text>;
  function startSpecial(e:React.PointerEvent<SVGCircleElement>,kind:'ring'|'reverb',value:number){
    if(!e.isPrimary)return;
    e.preventDefault();e.stopPropagation();
    specialDragStartYRef.current=e.clientY;specialDragStartValueRef.current=value;
    setSpecialDrag(kind);e.currentTarget.setPointerCapture(e.pointerId);resetHideTimer()
  }

  // Draw snowflake - runs on every state change, but it's fast!
  useEffect(() => {
    if (SNOWFLAKE_V2_ENABLED) return; // V2 uses its own render path below
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas with transparent background first
    ctx.clearRect(0, 0, canvasSize, canvasSize);
    
    // EXPERIMENTAL: Draw radial gradient background that fades to transparent at edges
    // Original was: ctx.fillStyle = '#060606'; ctx.fillRect(0, 0, canvasSize, canvasSize);
    const bgGradient = ctx.createRadialGradient(
      centerX, centerY, 0,
      centerX, centerY, canvasSize / 2
    );
    bgGradient.addColorStop(0, '#100f0e');      // Dark center
    bgGradient.addColorStop(0.7, '#100f0e');    // Stay solid until 70%
    bgGradient.addColorStop(0.85, 'rgba(16, 15, 14, 0.7)');  // Start fading
    bgGradient.addColorStop(0.92, 'rgba(16, 15, 14, 0.3)');  // More transparent
    bgGradient.addColorStop(1, 'rgba(16, 15, 14, 0)');       // Fully transparent at edge
    ctx.fillStyle = bgGradient;
    ctx.beginPath();
    ctx.arc(centerX, centerY, canvasSize / 2, 0, Math.PI * 2);
    ctx.fill();

    const { lengths: armLengths, widths: armWidths } = getArmValues(snowflakeState);

    // Only draw arms if master volume > 0
    if (masterScale > 0.01) {
      // Draw each arm
      ctx.save();
      ctx.translate(centerX, centerY);
    
    for (let arm = 0; arm < 6; arm++) {
      const slider = MACRO_SLIDERS[arm];
      if (!slider) continue;
      const length = armLengths[arm] ?? 0;    // Level controls length
      const width = armWidths[arm] ?? 0;       // Reverb send controls width/complexity
      const rotation = (arm * Math.PI * 2) / 6 - Math.PI / 2; // Start at top
      
      // Highlight branches when width is being dragged (tangential drag)
      const isWidthActive = draggingWidth === arm || hoveringWidth === arm;
      const highlightColor = isWidthActive ? slider.color : undefined;
      
      // Draw arm with 2-fold mirror symmetry (across the arm axis)
      for (const mirror of [1, -1]) {
        ctx.save();
        ctx.rotate(rotation);
        ctx.scale(1, mirror);
        
        // Start from edge of center hexagon
        ctx.translate(baseRadius * 0.7, 0);
        
        drawArm(ctx, length, width, arm, maxArmLength, 3, highlightColor);
        
        ctx.restore();
      }
    }
    
    ctx.restore();
    }

    // Draw center hexagon (size controlled by tension)
    ctx.save();
    ctx.translate(centerX, centerY);
    
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI * 2) / 6 - Math.PI / 2;
      const x = Math.cos(angle) * baseRadius * 0.7;
      const y = Math.sin(angle) * baseRadius * 0.7;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(210, 230, 255, 0.95)';
    ctx.fill();

    // Center icon - scale with hexagon
    const fontSize = Math.max(14, Math.min(40, 20 * hexagonScale * scaleFactor));
    ctx.font = `bold ${fontSize}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isPlaying ? '#3a70b9' : '#556';
    ctx.fillText(isPlaying ? '' : '', 0, 1);
    
    ctx.restore();

  }, [snowflakeState, isPlaying, centerX, centerY, canvasSize, scaleFactor, baseRadius, maxProngLength, maxArmLength, hexagonScale, draggingWidth, hoveringWidth]);

  // --- Snowflake V2: no canvas render needed (SVG-based) ---

  // Handle pointer events for prong dragging
  const handlePointerDown = useCallback((index: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(index);
    (e.target as Element).setPointerCapture(e.pointerId);
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    const dx = x - centerX;
    const dy = y - centerY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    // Handle center reverb drag (global ornament/reverb level)
    if (specialDrag === 'reverb') {
      const sensitivity = Math.max(90, 190 * scaleFactor);
      const normalizedReverb = Math.max(0, Math.min(1, specialDragStartValueRef.current - (e.clientY - specialDragStartYRef.current) / sensitivity));
      onChange('reverbLevel', normalizedReverb);
      return;
    }
    
    // Handle hexagon drag (tension)
    if (specialDrag === 'hexagon') {
      // Map distance to tension: smaller drag = 0, larger = 1
      // Hex radius ranges from baseHexRadius (tension=0) to baseHexRadius*3 (tension=1)
      const minRadius = baseHexRadius * 0.5;
      const maxRadius = baseHexRadius * 2.5;
      const normalizedTension = Math.max(0, Math.min(1, (distance - minRadius) / (maxRadius - minRadius)));
      onChange('tension', normalizedTension);
      return;
    }
    
    // Handle ring drag (master volume)
    if (specialDrag === 'ring') {
      const normalizedVolume=clamp01(specialDragStartValueRef.current+(specialDragStartYRef.current-e.clientY)/Math.max(90,190*scaleFactor));
      onChange('masterVolume', normalizedVolume);
      return;
    }
    
    // Handle width drag (reverb send) - tangential movement
    if (draggingWidth !== null) {
      const slider = MACRO_SLIDERS[draggingWidth];
      if (slider?.reverbSendKey) {
        // Calculate tangential movement (perpendicular to prong direction)
        const prongAngle = (draggingWidth * 60 - 90) * (Math.PI / 180);
        // Tangent is perpendicular to the prong direction
        const tangentX = -Math.sin(prongAngle);
        const tangentY = Math.cos(prongAngle);
        // Project movement onto tangent (using both X and Y deltas)
        const deltaX = x - dragStartXRef.current;
        const deltaY = y - dragStartYRef.current;
        const tangentMovement = deltaX * tangentX + deltaY * tangentY;
        // Scale: ~100 pixels = full range
        const sensitivity = 100;
        const normalizedValue = Math.max(0, Math.min(1, dragStartValueRef.current + tangentMovement / sensitivity));
        
        onChange(slider.reverbSendKey, normalizedValue);
      }
      return;
    }
    
    if (dragging === null) return;
    
    const slider = MACRO_SLIDERS[dragging];
    if (!slider) return;
    // Use scaled interaction radius (must match getProngPosition for consistent drag)
    const interactionBaseRadius = 35 * scaleFactor;
    const interactionMaxLength = 160 * scaleFactor;
    const normalizedDistance = Math.max(0, Math.min(1, (distance - interactionBaseRadius) / interactionMaxLength));
    // Apply logarithmic curve: slider position -> actual value
    const value = sliderPositionToValue(normalizedDistance, slider.min, slider.max);
    
    onChange(slider.key, value);
  }, [dragging, draggingWidth, specialDrag, onChange, centerX, centerY, baseHexRadius, outerRingRadius, scaleFactor]);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    setDragging(null);
    setDraggingWidth(null);
    setSpecialDrag(null);
    (e.target as Element).releasePointerCapture(e.pointerId);
  }, []);

  // Calculate prong positions (scaled for responsive display)
  const getProngPosition = (index: number, value: number) => {
    const angle = (index * 60 - 90) * (Math.PI / 180);
    const slider = MACRO_SLIDERS[index] ?? MACRO_SLIDERS[0]!;
    // Apply logarithmic scaling: actual value -> slider position
    const normalizedValue = valueToSliderPosition(value, slider.min, slider.max);
    // Use scaled interaction radius
    const interactionBaseRadius = 35 * scaleFactor;
    const interactionMaxLength = 160 * scaleFactor;
    const prongLength = interactionBaseRadius + normalizedValue * interactionMaxLength;
    
    return {
      x: centerX + Math.cos(angle) * prongLength,
      y: centerY + Math.sin(angle) * prongLength,
      angle,
      normalizedValue,
    };
  };
  
  // Scaled sizes for touch targets - use scaleFactor for responsive sizing
  const handleRadius = 14 * scaleFactor;
  const handleRadiusActive = 18 * scaleFactor;
  const labelFontSize = Math.max(9, 11 * scaleFactor);
  const labelHeight = 20 * scaleFactor;
  
  // Calculate button positions - halfway between canvas edge and screen edge
  const canvasTop = (windowSize.height - canvasSize) / 2;
  const canvasBottom = canvasTop + canvasSize;
  const topGap = canvasTop;
  const bottomGap = windowSize.height - canvasBottom;
  const playButtonTop = topGap / 2 - 22; // Center of top gap, offset by half button height
  const advancedButtonBottom = bottomGap / 2 - 22; // Center of bottom gap, offset by half of 44px button height

  return (
    <div className="snowflake-cut-paper" data-kessho-theme={theme} style={{...styles.container,background:snowPaper,color:snowInk}}>
      {/* Armed journey status bar */}
      {!isJourneyPlaying && activeJourneyName && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setStatusBarExpanded(!statusBarExpanded);
          }}
          style={{
            position: 'fixed',
            top: 8,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            background: STATUS_COLORS.popup,
            backdropFilter: 'blur(4px)',
            WebkitBackdropFilter: 'blur(4px)',
            border: `1px solid ${journeyValidation?.playable === false ? '#d8b36a' : STATUS_COLORS.popupBorder}`,
            borderRadius: statusBarExpanded ? 12 : 20,
            padding: statusBarExpanded ? '10px 14px' : '6px 14px',
            display: 'flex',
            flexDirection: statusBarExpanded ? 'column' : 'row',
            alignItems: statusBarExpanded ? 'stretch' : 'center',
            gap: statusBarExpanded ? 8 : 10,
            boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
            color: STATUS_COLORS.text,
            pointerEvents: 'auto',
            cursor: 'pointer',
            minWidth: statusBarExpanded ? 180 : undefined,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: journeyValidation?.playable === false ? '#d8b36a' : STATUS_COLORS.filledNode,
              boxShadow: `0 0 6px ${journeyValidation?.playable === false ? '#d8b36a' : STATUS_COLORS.filledNode}`,
            }} />
            <span style={{ fontSize: 10, fontWeight: 600, color: journeyValidation?.playable === false ? '#d8b36a' : STATUS_COLORS.filledNode }}>
              {journeyValidation?.playable === false ? 'Journey needs edit' : 'Journey armed'}
            </span>
            {!statusBarExpanded && (
              <span style={{ fontSize: 10, color: STATUS_COLORS.text, maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activeJourneyName}
              </span>
            )}
          </div>
          {statusBarExpanded && (
            <>
              <div style={{ fontSize: 12, color: STATUS_COLORS.text }}>{activeJourneyName}</div>
              {journeyValidation?.playable === false && (
                <div style={{ fontSize: 10, color: '#d8b36a', lineHeight: 1.35 }}>
                  {journeyValidation.issues.join(' · ')}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Journey status bar - expandable compact view */}
      {isJourneyPlaying && journeyState && journeyConfig && (() => {
        // Get current and next playing node info
        const currentNode = journeyConfig.nodes.find((n: JourneyNode) => n.id === journeyState.currentNodeId);
        const nextNode = journeyConfig.nodes.find((n: JourneyNode) => n.id === journeyState.nextNodeId);
        const plannedNode = journeyConfig.nodes.find((n: JourneyNode) => n.id === journeyState.plannedNextNodeId);
        
        // Calculate time remaining
        const phraseDuration = journeyState.resolvedPhraseDuration || currentNode?.phraseLength || 1;
        const morphDuration = journeyState.resolvedMorphDuration || 2;
        const phraseTimeTotal = phraseDuration * PHRASE_LENGTH;
        const phraseTimeRemaining = phraseTimeTotal * (1 - journeyState.phraseProgress);
        const morphTimeTotal = morphDuration * PHRASE_LENGTH;
        const morphTimeRemaining = morphTimeTotal * (1 - journeyState.morphProgress);
        
        const formatTime = (seconds: number) => {
          const mins = Math.floor(seconds / 60);
          const secs = Math.floor(seconds % 60);
          if (mins > 0) {
            return `${mins}:${secs.toString().padStart(2, '0')}`;
          }
          return `${secs}s`;
        };
        
        const isExpanded = statusBarExpanded;
        const isNextEnd = plannedNode?.position === 'center' || plannedNode?.presetId === '__CENTER__';
        const isNextSelf = plannedNode?.id === journeyState.currentNodeId;
        
        const getPhaseDisplay = () => {
          switch (journeyState.phase) {
            case 'playing': return 'Playing';
            case 'morphing': return 'Morphing';
            case 'self-loop': return 'Looping';
            case 'ending': return 'Ending';
            default: return journeyState.phase;
          }
        };
        
        return (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setStatusBarExpanded(!statusBarExpanded);
            }}
            onTouchEnd={(e) => {
              e.stopPropagation();
            }}
            style={{
              position: 'fixed',
              top: 8,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 1000,
              background: STATUS_COLORS.popup,
              backdropFilter: 'blur(4px)',
              WebkitBackdropFilter: 'blur(4px)',
              border: `1px solid ${STATUS_COLORS.popupBorder}`,
              borderRadius: isExpanded ? 12 : 20,
              padding: isExpanded ? '12px 16px' : '6px 14px',
              display: 'flex',
              flexDirection: isExpanded ? 'column' : 'row',
              alignItems: isExpanded ? 'stretch' : 'center',
              gap: isExpanded ? 10 : 10,
              boxShadow: `0 4px 16px rgba(0,0,0,0.3)`,
              fontFamily: "'Avenir', 'Avenir Next', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
              color: STATUS_COLORS.text,
              pointerEvents: 'auto',
              cursor: 'pointer',
              minWidth: isExpanded ? 180 : undefined,
              transition: 'all 0.2s ease',
            }}
          >
            {isExpanded ? (
              // === EXPANDED VIEW ===
              <>
                {/* Phase indicator header */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: journeyState.phase === 'morphing' 
                      ? STATUS_COLORS.morphingConnection 
                      : journeyState.phase === 'ending' 
                        ? STATUS_COLORS.endConnection 
                        : (currentNode?.color || STATUS_COLORS.filledNode),
                    boxShadow: `0 0 8px ${journeyState.phase === 'morphing' 
                      ? STATUS_COLORS.morphingConnection 
                      : journeyState.phase === 'ending' 
                        ? STATUS_COLORS.endConnection 
                        : (currentNode?.color || STATUS_COLORS.filledNode)}`,
                  }} />
                  <span style={{ 
                    fontSize: 11, 
                    fontWeight: 600, 
                    letterSpacing: '0.05em',
                    textTransform: 'uppercase',
                    color: journeyState.phase === 'morphing' 
                      ? STATUS_COLORS.morphingConnection 
                      : journeyState.phase === 'ending' 
                        ? STATUS_COLORS.endConnection 
                        : (currentNode?.color || STATUS_COLORS.filledNode),
                  }}>
                    {getPhaseDisplay()}
                  </span>
                </div>
                
                {/* Current preset */}
                {currentNode?.presetName && (
                  <div>
                    <div style={{ fontSize: 9, color: STATUS_COLORS.textMuted, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                      Current
                    </div>
                    <div style={{ 
                      fontSize: 12, 
                      fontWeight: 500,
                      color: currentNode.color || STATUS_COLORS.filledNode,
                    }}>
                      {currentNode.presetName}
                    </div>
                  </div>
                )}
                
                {/* Phrase progress (playing/self-loop) */}
                {(journeyState.phase === 'playing' || journeyState.phase === 'self-loop') && (
                  <div>
                    <div style={{ fontSize: 9, color: STATUS_COLORS.textMuted, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                      Phrase ({Math.round(journeyState.phraseProgress * 100)}%)
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ 
                        flex: 1,
                        height: 4, 
                        background: 'rgba(255,255,255,0.1)', 
                        borderRadius: 2,
                        overflow: 'hidden',
                      }}>
                        <div style={{ 
                          width: `${journeyState.phraseProgress * 100}%`, 
                          height: '100%', 
                          background: currentNode?.color || STATUS_COLORS.filledNode,
                          borderRadius: 2,
                        }} />
                      </div>
                      <span style={{ fontSize: 10, color: STATUS_COLORS.text, minWidth: 35, textAlign: 'right' }}>
                        {formatTime(phraseTimeRemaining)}
                      </span>
                    </div>
                  </div>
                )}
                
                {/* Morph progress */}
                {journeyState.phase === 'morphing' && nextNode && (
                  <div>
                    <div style={{ fontSize: 9, color: STATUS_COLORS.textMuted, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                      Morphing to
                    </div>
                    <div style={{ 
                      fontSize: 11, 
                      color: nextNode.color || STATUS_COLORS.filledNode,
                      marginBottom: 4,
                    }}>
                      {nextNode.presetName}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ 
                        flex: 1, 
                        height: 4, 
                        background: 'rgba(255,255,255,0.1)', 
                        borderRadius: 2,
                        overflow: 'hidden',
                      }}>
                        <div style={{ 
                          width: `${journeyState.morphProgress * 100}%`, 
                          height: '100%', 
                          background: STATUS_COLORS.morphingConnection,
                          borderRadius: 2,
                        }} />
                      </div>
                      <span style={{ fontSize: 10, color: STATUS_COLORS.text, minWidth: 35, textAlign: 'right' }}>
                        {formatTime(morphTimeRemaining)}
                      </span>
                    </div>
                  </div>
                )}
                
                {/* Ending progress */}
                {journeyState.phase === 'ending' && (
                  <div>
                    <div style={{ fontSize: 9, color: STATUS_COLORS.textMuted, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                      Fading out
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ 
                        flex: 1, 
                        height: 4, 
                        background: 'rgba(255,255,255,0.1)', 
                        borderRadius: 2,
                        overflow: 'hidden',
                      }}>
                        <div style={{ 
                          width: `${journeyState.morphProgress * 100}%`, 
                          height: '100%', 
                          background: STATUS_COLORS.endConnection,
                          borderRadius: 2,
                        }} />
                      </div>
                      <span style={{ fontSize: 10, color: STATUS_COLORS.text, minWidth: 35, textAlign: 'right' }}>
                        {formatTime(morphTimeRemaining)}
                      </span>
                    </div>
                  </div>
                )}
                
                {/* Next stop */}
                {(journeyState.phase === 'playing' || journeyState.phase === 'self-loop') && plannedNode && (
                  <div style={{ marginTop: 2, paddingTop: 6, borderTop: `1px solid ${STATUS_COLORS.popupBorder}` }}>
                    <div style={{ fontSize: 9, color: STATUS_COLORS.textMuted, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                      Next
                    </div>
                    <div style={{ 
                      fontSize: 11, 
                      color: isNextEnd ? STATUS_COLORS.endConnection : (isNextSelf ? currentNode?.color : plannedNode.color) || STATUS_COLORS.filledNode,
                    }}>
                      {isNextEnd ? '⬡ End' : (isNextSelf ? '↺ Self-loop' : plannedNode.presetName)}
                    </div>
                  </div>
                )}
              </>
            ) : (
              // === COMPACT VIEW ===
              <>
                {/* Phase dot */}
                <div style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: journeyState.phase === 'morphing' 
                    ? STATUS_COLORS.morphingConnection 
                    : journeyState.phase === 'ending' 
                      ? STATUS_COLORS.endConnection 
                      : (currentNode?.color || STATUS_COLORS.filledNode),
                  boxShadow: `0 0 6px ${journeyState.phase === 'morphing' 
                    ? STATUS_COLORS.morphingConnection 
                    : journeyState.phase === 'ending' 
                      ? STATUS_COLORS.endConnection 
                      : (currentNode?.color || STATUS_COLORS.filledNode)}`,
                }} />
                
                {/* Current/Morphing info with progress */}
                {journeyState.phase === 'morphing' && nextNode ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ 
                      fontSize: 10, 
                      color: currentNode?.color || STATUS_COLORS.textMuted,
                      maxWidth: 60,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {currentNode?.presetName || '?'}
                    </span>
                    <span style={{ fontSize: 9, color: STATUS_COLORS.textMuted }}>→</span>
                    <span style={{ 
                      fontSize: 10, 
                      color: nextNode.color || STATUS_COLORS.filledNode,
                      maxWidth: 60,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {nextNode.presetName || 'END'}
                    </span>
                    <div style={{ 
                      width: 40, 
                      height: 3, 
                      background: 'rgba(255,255,255,0.15)', 
                      borderRadius: 2,
                      overflow: 'hidden',
                    }}>
                      <div style={{ 
                        width: `${journeyState.morphProgress * 100}%`, 
                        height: '100%', 
                        background: STATUS_COLORS.morphingConnection,
                        borderRadius: 2,
                      }} />
                    </div>
                  </div>
                ) : journeyState.phase === 'ending' ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 10, color: STATUS_COLORS.endConnection }}>Ending</span>
                    <div style={{ 
                      width: 40, 
                      height: 3, 
                      background: 'rgba(255,255,255,0.15)', 
                      borderRadius: 2,
                      overflow: 'hidden',
                    }}>
                      <div style={{ 
                        width: `${journeyState.morphProgress * 100}%`, 
                        height: '100%', 
                        background: STATUS_COLORS.endConnection,
                        borderRadius: 2,
                      }} />
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ 
                      fontSize: 10, 
                      color: currentNode?.color || STATUS_COLORS.filledNode,
                      maxWidth: 80,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      fontWeight: 500,
                    }}>
                      {currentNode?.presetName || '?'}
                    </span>
                    <div style={{ 
                      width: 40, 
                      height: 3, 
                      background: 'rgba(255,255,255,0.15)', 
                      borderRadius: 2,
                      overflow: 'hidden',
                    }}>
                      <div style={{ 
                        width: `${journeyState.phraseProgress * 100}%`, 
                        height: '100%', 
                        background: currentNode?.color || STATUS_COLORS.filledNode,
                        borderRadius: 2,
                      }} />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}
      
      {/* Play button and Preset button - positioned between top edge and canvas */}
      <div style={{
        position: 'absolute',
        top: Math.max(10, playButtonTop),
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 1,
        display: 'flex',
        gap: '10px',
        alignItems: 'center',
      }}>
        <button 
          className="cp-snow-transport"
          aria-label={isPlaying?'Stop':'Play'}
          style={isPlaying ? styles.stopButton : styles.playButton} 
          onClick={onTogglePlay}
          {...bindHelp('appPlayToggle')}
        >
          <PaperTransportIcon kind={isPlaying?'stop':'play'}/>
        </button>
        {/* Preset button OR Recording indicator (when recording is active) */}
        {isRecording ? (
          <button 
            style={{
              ...styles.advancedButton,
              color: '#FF4444',
              position: 'relative',
            }} 
            onClick={onStopRecording}
            title={`Recording ${formatRecordingTime(recordingDuration || 0)} - Click to stop`}
          >
            <span style={{
              animation: 'pulse 1.5s ease-in-out infinite',
            }}>
              {TEXT_SYMBOLS.record}
            </span>
            <span style={{
              position: 'absolute',
              top: '-4px',
              right: '-8px',
              fontSize: '0.5rem',
              background: '#FF4444',
              color: 'white',
              padding: '1px 4px',
              borderRadius: '8px',
              fontWeight: 'bold',
            }}>
              {formatRecordingTime(recordingDuration || 0)}
            </span>
          </button>
        ) : (
          <SnowflakePresetLoader
            presets={presets}
            journeyPresets={journeyPresets}
            onLoadPreset={loadStatePreset}
            onLoadJourneyPreset={onLoadJourneyPreset}
            buttonLabel={presetName || 'Presets'}
            buttonStyle={{ ...styles.advancedButton, color: snowInk, width: 'auto', fontSize: '1rem', fontWeight: 500 }}
            popupTop={Math.max(58, playButtonTop + 50)}
            disableBlur={disablePresetPopupBlur}
          />
        )}
      </div>

      {/* Snowflake centered */}
      <div style={styles.snowflakeWrapper}>
      <div
        ref={snowControlsRef}
        style={styles.canvasContainer}
        onFocusCapture={() => { setKeyboardControlFocused(true); resetHideTimer(); }}
        onBlurCapture={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setKeyboardControlFocused(false); focusedLevelRef.current = null; resetHideTimer();
        }}
        onPointerMove={(e) => {
          if (SNOWFLAKE_V2_ENABLED) {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            v2.onStarDrag(e.clientX, e.clientY, scaleFactor);
            v2.onLevelDrag(e.clientX - rect.left, e.clientY - rect.top, centerX, centerY, maxArmLength, scaleFactor);
          }
          if (!SNOWFLAKE_V2_ENABLED || v2.draggingArm === null) {
            handlePointerMove(e);
          }
          resetHideTimer();
        }}
        onPointerCancel={() => {v2.onStarDragEnd();v2.onLevelDragEnd(true);setSpecialDrag(null)}}
        onPointerUp={(e) => {
          if (SNOWFLAKE_V2_ENABLED) {
            v2.onStarDragEnd();
            v2.onLevelDragEnd();
          }
          handlePointerUp(e);
        }}
        onPointerEnter={resetHideTimer}
        onPointerDown={resetHideTimer}
      >
        <canvas
          ref={canvasRef}
          width={canvasSize}
          height={canvasSize}
          style={styles.canvas}
        />
        
        {/* V2 SVG Snowflake Rendering (macro-driven, per-arm) */}
        {SNOWFLAKE_V2_ENABLED && (
          <svg
            width={canvasSize}
            height={canvasSize}
            className={isPlaying ? 'ks-running' : ''}
            style={{ position: 'absolute', inset: 0, overflow: 'visible', touchAction: 'none' }}
            onPointerDown={() => {
              if (selected) v2.onStarClose(selected.slot);
            }}
          >
            <g transform={`translate(${cx} ${cy}) scale(${zoom})`} pointerEvents="none">
              {Array.from({ length: 6 }, (_, slot) => {
                const arm = armsBySlot.get(slot);
                return (
                  <PaperBranch
                    key={slot}
                    slot={slot}
                    arm={arm}
                    dark={!light}
                    paper={snowPaper}
                    {...branchSends(arm?.engine, snowflakeState)}
                  />
                );
              })}
              <PaperCentre
                reverb={v2ReverbLevel}
                delayA={snowflakeState.delayAEnabled ? clamp01(snowflakeState.delayAMix) : 0}
                delayB={snowflakeState.granularDelayEnabled ? clamp01(snowflakeState.granularDelayMix) : 0}
                paper={snowPaper}
                dark={!light}
              />
            </g>
            {!selected && (
              <>
                <g transform={`translate(${cx} ${cy})`}>
                  <path
                    d={`M${masterX} ${-masterSpan} Q${masterX + masterSpan * 0.24} 0 ${masterX} ${masterSpan}`}
                    stroke={snowSoft}
                    strokeWidth={2}
                    fill="none"
                  />
                  <ellipse
                    cx={masterX + masterSpan * 0.48 * masterPresence * (1 - masterPresence)}
                    cy={masterSpan * (1 - 2 * masterPresence)}
                    rx={6}
                    ry={4}
                    fill={snowInk}
                  />
                  <circle
                    ref={masterControlRef}
                    cx={masterX}
                    cy={0}
                    r={Math.max(22, masterSpan)}
                    fill="transparent"
                    className="cp-snow-key-control"
                    role="slider"
                    tabIndex={0}
                    aria-label="Master volume"
                    aria-valuetext={percent(masterPresence)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(masterPresence * 100)}
                    style={{ cursor: 'ns-resize' }}
                    onKeyDown={(e) => snowflakeSliderKeys(e, masterPresence, (v) => onChange('masterVolume', v))}
                    onPointerEnter={() => setSpecialHover('ring')}
                    onPointerLeave={() => setSpecialHover(null)}
                    onPointerDown={(e) => startSpecial(e, 'ring', masterPresence)}
                  />
                  <text x={masterX - 10} y={4} textAnchor="end" fill={snowInk} fontSize={12} pointerEvents="none">
                    {specialHover === 'ring' || specialDrag === 'ring' ? percent(masterPresence) : 'Master'}
                  </text>
                </g>
                <circle
                  cx={cx}
                  cy={cy}
                  r={Math.max(24, base * zoom)}
                  fill="transparent"
                  style={{ cursor: 'ns-resize' }}
                  className="cp-snow-key-control"
                  role="slider"
                  tabIndex={0}
                  aria-label="Global reverb"
                  aria-valuetext={percent(v2ReverbLevel)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(v2ReverbLevel * 100)}
                  onKeyDown={(e) => snowflakeSliderKeys(e, v2ReverbLevel, (v) => onChange('reverbLevel', v))}
                  onPointerEnter={() => setSpecialHover('reverb')}
                  onPointerLeave={() => setSpecialHover(null)}
                  onPointerDown={(e) => startSpecial(e, 'reverb', v2ReverbLevel)}
                />
                {(specialHover === 'reverb' || specialDrag === 'reverb') &&
                  label(cx, cy + base * zoom + 16, 'Reverb ' + percent(v2ReverbLevel))}
              </>
            )}
            {v2.arms.map((arm) => {
              if (arm.isMirror) return null;
              const { slot, engine, normalizedLevel } = arm;
              const { x, y } = tip(arm);
              const active = v2.draggingArm === slot,
                open = selected === arm;
              const size = Math.max(24, 33 * zoom) * (active || open ? 1.18 : 1);
              const range = readSnowflakeDualControlRange(engine.levelKey, 0, 1, sliderModes, dualSliderRanges);
              const level = range?.midNorm ?? normalizedLevel;
              return (
                <g key={engine.id}>
                  {range && (
                    <line
                      x1={tip(arm, range.minNorm).x}
                      y1={tip(arm, range.minNorm).y}
                      x2={tip(arm, range.maxNorm).x}
                      y2={tip(arm, range.maxNorm).y}
                      stroke={pigment(engine.id, !light)}
                      strokeWidth={6}
                      strokeLinecap="round"
                    />
                  )}
                  <g transform={`translate(${x} ${y})`}>
                    <g
                      className="ks-tip"
                      data-tip-engine={normalizedLevel > 0 ? engine.id : undefined}
                      data-pigment={pigment(engine.id, !light)}
                      color={light ? '#243548' : '#ded7c9'}
                    >
                      <CutIcon id={engine.id} x={-size / 2} y={-size / 2} size={size} neutral={normalizedLevel === 0} />
                    </g>
                  </g>
                  <circle
                    cx={x}
                    cy={y}
                    r={22}
                    fill="transparent"
                    className="cp-snow-key-control"
                    data-snow-level={engine.id}
                    role="slider"
                    tabIndex={0}
                    aria-label={engine.label + ' level'}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(level * 100)}
                    aria-valuetext={rangeText(level, range)}
                    aria-description="Drag radially to set level. Tap or press Enter for sends."
                    onFocus={() => {
                      focusedLevelRef.current = engine.id;
                    }}
                    onBlur={() => {
                      focusedLevelRef.current = null;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        pendingStarFocusRef.current = engine.id;
                        v2.onStarFocus(slot);
                        return;
                      }
                      snowflakeSliderKeys(e, level, (v) => v2.onLevelKeyChange(slot, v));
                    }}
                    style={{ cursor: 'grab' }}
                    onPointerDown={(e) => {
                      if (!e.isPrimary) return;
                      e.stopPropagation();
                      e.preventDefault();
                      if (selected) {
                        v2.onStarClose(selected.slot);
                        if (open) return;
                      }
                      e.currentTarget.setPointerCapture(e.pointerId);
                      v2.onLevelDragStart(slot, e);
                    }}
                  />
                  {!selected &&
                    (active || showV2Controls) &&
                    label(
                      x,
                      y + (slot === 3 || slot === 2 || slot === 4 ? 1 : -1) * Math.min(29, canvasSize * 0.058),
                      engine.label + (active ? ' ' + percent(level) : ''),
                    )}
                </g>
              );
            })}
            {selected &&
              fan &&
              (() => {
                const { slot, engine } = selected,
                  origin = tip(selected),
                  active = v2.stars[slot]?.activePoint;
                const info = fan.points.find((p) => p.key === active);
                return (
                  <g data-snow-star={engine.id} transform={`translate(${origin.x} ${origin.y})`}>
                    <g className="ks-fan">
                      <g className="ks-fan-branches" pointerEvents="none">
                      {fan.points.map(({ key, dx, dy }) => (
                        <path
                          key={key}
                          fill={pigment(key, !light)}
                          pointerEvents="none"
                          transform={`rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
                          d={`M15 -1 Q50 -6 ${Math.hypot(dx, dy)} 0 Q50 ${2 + send(selected, key) * 9} 15 1Z`}
                        />
                      ))}
                      </g>
                      {fan.points.map((p) => {
                        const key = engine.sends[p.key]!;
                        const range = readSnowflakeDualControlRange(key, 0, 1, sliderModes, dualSliderRanges);
                        const value = send(selected, p.key),
                          control = range?.midNorm ?? value;
                        const reason = locked.get(key);
                        const color = pigment(p.key, !light);
                        return (
                          <g key={key} transform={`translate(${p.dx} ${p.dy})`}>
                            <circle r={21} fill={snowPaper} />
                            <circle r={17} fill="none" stroke={snowLine} strokeWidth={2} />
                            <circle
                              r={17}
                              fill="none"
                              stroke={color}
                              pathLength={100}
                              transform="rotate(-90)"
                              strokeDasharray={100 * value + ' 100'}
                              strokeWidth={active === p.key ? 4 : 3}
                            />
                            {range && (
                              <circle
                                r={21}
                                pathLength={100}
                                fill="none"
                                stroke={snowInk}
                                transform={`rotate(${range.minNorm * 360 - 90})`}
                                strokeDasharray={100 * (range.maxNorm - range.minNorm) + ' 100'}
                              />
                            )}
                            {reason && (
                              <>
                                <title>{reason}</title>
                                <path d="M-11 11L11 -11" stroke={snowInk} strokeWidth={2} />
                              </>
                            )}
                            <CutIcon neutral={!!reason} id={p.key} x={-12} y={-12} size={24} dark={!light} />
                            {label(0, 29, canvasSize < 500 ? p.short : p.label)}
                            <circle
                              r={22}
                              fill="transparent"
                              data-send-key={key}
                              className="cp-snow-key-control"
                              role="slider"
                              aria-disabled={!!reason}
                              tabIndex={0}
                              aria-label={engine.label + ' ' + p.label + ' send' + (reason ? ', ' + reason : '')}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.round(control * 100)}
                              aria-valuetext={reason ?? rangeText(control, range)}
                              style={{ cursor: reason ? 'not-allowed' : 'ns-resize' }}
                              onFocus={() => v2.onStarFocus(slot)}
                              onBlur={(e) => {
                                if (!e.currentTarget.closest('[data-snow-star]')?.contains(e.relatedTarget))
                                  v2.onStarClose(slot);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  snowControlsRef.current
                                    ?.querySelector<SVGCircleElement>(`[data-snow-level="${engine.id}"]`)
                                    ?.focus();
                                  v2.onStarClose(slot);
                                  return;
                                }
                                if (!reason) snowflakeSliderKeys(e, control, (v) => v2.onStarKeyChange(slot, p.key, v));
                              }}
                              onPointerDown={(e) => {
                                if (!e.isPrimary) return;
                                e.preventDefault();
                                e.stopPropagation();
                                e.currentTarget.setPointerCapture(e.pointerId);
                                if (!reason) v2.onStarPointPointerDown(slot, p.key, e.clientX, e.clientY);
                              }}
                            />
                          </g>
                        );
                      })}
                    </g>
                    {label(
                      cx - origin.x,
                      cy - origin.y + 4,
                      info
                        ? info.label + ' ' + percent(send(selected, info.key))
                        : engine.label + ' ' + percent(selected.normalizedLevel),
                    )}
                  </g>
                );
              })()}
          </svg>
        )}

        {/* V1 Interactive prong handles (legacy, disabled when V2 active) */}
        {!SNOWFLAKE_V2_ENABLED && <svg 
          width={canvasSize} 
          height={canvasSize} 
          style={{
            ...styles.svgOverlay,
            opacity: showControls || dragging !== null || specialDrag !== null ? 1 : 0,
            transition: 'opacity 0.5s ease-in-out',
          }}
        >
          {/* Soft halo glow behind the outer ring - EXPERIMENTAL, remove if not wanted */}
          <defs>
            <filter id="ringHaloBlur" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="12" />
            </filter>
          </defs>
          <circle
            cx={centerX}
            cy={centerY}
            r={outerRingRadius}
            fill="none"
            stroke="rgba(60,113,129,0.25)"
            strokeWidth={20}
            style={{ 
              filter: 'url(#ringHaloBlur)',
              pointerEvents: 'none',
            }}
          />
          
          {/* Outer ring for Master Volume */}
          <circle
            cx={centerX}
            cy={centerY}
            r={outerRingRadius}
            fill="none"
            stroke={specialHover === 'ring' || specialDrag === 'ring' ? '#3C7181' : 'rgba(60,113,129,0.35)'}
            strokeWidth={specialHover === 'ring' || specialDrag === 'ring' ? 8 : 4}
            style={{
              cursor: 'ew-resize',
              filter: specialHover === 'ring' || specialDrag === 'ring' ? 'drop-shadow(0 0 12px rgba(60,113,129,0.7))' : 'none',
              transition: 'all 0.15s ease-out',
              pointerEvents: 'stroke',
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSpecialDrag('ring');
              (e.target as Element).setPointerCapture(e.pointerId);
            }}
            onPointerEnter={() => setSpecialHover('ring')}
            onPointerLeave={() => setSpecialHover(null)}
          />
          
          {/* Master Volume label */}
          {(specialHover === 'ring' || specialDrag === 'ring') && (
            <g style={{ pointerEvents: 'none' }}>
              <rect x={centerX - 50 * scaleFactor} y={30 * scaleFactor} width={100 * scaleFactor} height={22 * scaleFactor} rx={4} fill="rgba(0,0,0,0.85)" stroke="#3C7181" />
              <text x={centerX} y={45 * scaleFactor} textAnchor="middle" fill="white" fontSize={11 * scaleFactor} fontWeight="bold">
                Volume: {Math.round(snowflakeState.masterVolume * 100)}%
              </text>
            </g>
          )}
          
          {/* Center hexagon for Tension */}
          <polygon
            points={Array.from({length: 6}, (_, i) => {
              const angle = (i * Math.PI * 2) / 6 - Math.PI / 2;
              const r = baseRadius * 0.7;
              return `${centerX + Math.cos(angle) * r},${centerY + Math.sin(angle) * r}`;
            }).join(' ')}
            fill={specialHover === 'hexagon' || specialDrag === 'hexagon' ? 'rgba(193,147,10,0.25)' : 'transparent'}
            stroke={specialHover === 'hexagon' || specialDrag === 'hexagon' ? '#C1930A' : 'rgba(244,233,213,0.4)'}
            strokeWidth={specialHover === 'hexagon' || specialDrag === 'hexagon' ? 3 : 2}
            style={{
              cursor: 'nesw-resize',
              filter: specialHover === 'hexagon' || specialDrag === 'hexagon' ? 'drop-shadow(0 0 10px rgba(193,147,10,0.7))' : 'none',
              transition: 'all 0.15s ease-out',
              pointerEvents: 'auto',
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSpecialDrag('hexagon');
              (e.target as Element).setPointerCapture(e.pointerId);
            }}
            onPointerEnter={() => setSpecialHover('hexagon')}
            onPointerLeave={() => setSpecialHover(null)}
          />
          
          {/* Tension label */}
          {(specialHover === 'hexagon' || specialDrag === 'hexagon') && (
            <g style={{ pointerEvents: 'none' }}>
              <rect x={centerX - 45 * scaleFactor} y={centerY + baseRadius + 8 * scaleFactor} width={90 * scaleFactor} height={22 * scaleFactor} rx={4} fill="rgba(0,0,0,0.85)" stroke="#C1930A" />
              <text x={centerX} y={centerY + baseRadius + 22 * scaleFactor} textAnchor="middle" fill="white" fontSize={11 * scaleFactor} fontWeight="bold">
                Tension: {Math.round(snowflakeState.tension * 100)}%
              </text>
            </g>
          )}
          
          {MACRO_SLIDERS.map((slider, index) => {
            const value = snowflakeState[slider.key] as number;
            const pos = getProngPosition(index, value);
            const isActive = dragging === index || hovering === index;
            const isWidthActive = draggingWidth === index || hoveringWidth === index;
            const hasReverbSend = !!slider.reverbSendKey;
            const reverbSendValue = hasReverbSend ? (snowflakeState[slider.reverbSendKey!] as number) : 0;
            const normalizedSendValue = reverbSendValue;
            
            return (
              <g key={index}>
                {/* Visible prong line */}
                <line
                  x1={centerX + Math.cos(pos.angle) * baseHexRadius}
                  y1={centerY + Math.sin(pos.angle) * baseHexRadius}
                  x2={pos.x}
                  y2={pos.y}
                  stroke={isWidthActive ? slider.color : (isActive ? slider.color : 'rgba(255,255,255,0.3)')}
                  strokeWidth={isWidthActive ? 8 : (isActive ? 3 : 2)}
                  strokeLinecap="round"
                  style={{ 
                    filter: isWidthActive ? `drop-shadow(0 0 12px ${slider.color})` : (isActive ? `drop-shadow(0 0 8px ${slider.color})` : 'none'),
                    transition: 'all 0.15s ease-out',
                    pointerEvents: 'none',
                  }}
                />
                {/* Wide invisible hit area for reverb send drag (4x wider) */}
                {hasReverbSend && (
                  <line
                    x1={centerX + Math.cos(pos.angle) * baseHexRadius}
                    y1={centerY + Math.sin(pos.angle) * baseHexRadius}
                    x2={pos.x}
                    y2={pos.y}
                    stroke="transparent"
                    strokeWidth={32 * scaleFactor}
                    strokeLinecap="round"
                    style={{ 
                      cursor: 'ew-resize',
                      pointerEvents: 'stroke',
                    }}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      // Store relative position (matching handlePointerMove calculation)
                      const rect = (e.currentTarget.closest('svg') as SVGElement)?.getBoundingClientRect();
                      if (rect) {
                        dragStartXRef.current = e.clientX - rect.left;
                        dragStartYRef.current = e.clientY - rect.top;
                      }
                      setDraggingWidth(index);
                      dragStartValueRef.current = normalizedSendValue;
                      (e.target as Element).setPointerCapture(e.pointerId);
                    }}
                    onPointerEnter={() => setHoveringWidth(index)}
                    onPointerLeave={() => setHoveringWidth(null)}
                  />
                )}
                
                {/* Width label - shown when hovering or dragging prong body */}
                {hasReverbSend && (isWidthActive) && (
                  <g style={{ pointerEvents: 'none' }}>
                    <rect 
                      x={pos.x - 40 * scaleFactor} 
                      y={pos.y + (pos.y > centerY ? -40 : 20) * scaleFactor} 
                      width={80 * scaleFactor} 
                      height={22 * scaleFactor} 
                      rx={4} 
                      fill="rgba(0,0,0,0.85)" 
                      stroke={slider.color} 
                    />
                    <text 
                      x={pos.x} 
                      y={pos.y + (pos.y > centerY ? -25 : 35) * scaleFactor} 
                      textAnchor="middle" 
                      fill="white" 
                      fontSize={10 * scaleFactor} 
                      fontWeight="bold"
                    >
                      {slider.reverbSendKey === 'reverbDecay'
                        ? `Decay: ${Math.round(reverbSendValue * 100)}%`
                        : `Verb: ${Math.round(reverbSendValue * 100)}%`}
                    </text>
                  </g>
                )}
                
                {/* Handle - larger touch target on mobile */}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={isActive ? handleRadiusActive : handleRadius}
                  fill={slider.color}
                  stroke="white"
                  strokeWidth={2}
                  style={{ 
                    cursor: 'grab',
                    filter: isActive ? `drop-shadow(0 0 12px ${slider.color})` : 'drop-shadow(0 2px 4px rgba(0,0,0,0.3))',
                    transition: 'all 0.15s ease-out',
                    pointerEvents: 'auto',
                  }}
                  onPointerDown={(e) => handlePointerDown(index, e)}
                  onPointerEnter={() => setHovering(index)}
                  onPointerLeave={() => setHovering(null)}
                />
                
                {/* Width crossbar - perpendicular line past the handle for reverb send control */}
                {hasReverbSend && (() => {
                  // Position the crossbar about 1.5 diameters away from the handle circle
                  const handleR = isActive ? handleRadiusActive : handleRadius;
                  const crossbarDistance = handleR * 3.75;  // ~1.5 diameter gap from edge
                  const crossbarCenterX = pos.x + Math.cos(pos.angle) * crossbarDistance;
                  const crossbarCenterY = pos.y + Math.sin(pos.angle) * crossbarDistance;
                  // Perpendicular direction (90 degrees from prong angle)
                  const perpX = -Math.sin(pos.angle);
                  const perpY = Math.cos(pos.angle);
                  // Crossbar length based on width value (shorter range)
                  const baseLength = 12 * scaleFactor;
                  const maxLength = 24 * scaleFactor;
                  const crossbarHalfLength = baseLength + normalizedSendValue * (maxLength - baseLength);
                  
                  return (
                    <>
                      {/* Visible crossbar line */}
                      <line
                        x1={crossbarCenterX - perpX * crossbarHalfLength}
                        y1={crossbarCenterY - perpY * crossbarHalfLength}
                        x2={crossbarCenterX + perpX * crossbarHalfLength}
                        y2={crossbarCenterY + perpY * crossbarHalfLength}
                        stroke={isWidthActive ? slider.color : `${slider.color}99`}
                        strokeWidth={isWidthActive ? 6 : 4}
                        strokeLinecap="round"
                        style={{ 
                          filter: isWidthActive ? `drop-shadow(0 0 8px ${slider.color})` : 'none',
                          transition: 'all 0.15s ease-out',
                          pointerEvents: 'none',
                        }}
                      />
                      {/* Wide invisible hit area for crossbar (easy to tap on mobile) */}
                      <line
                        x1={crossbarCenterX - perpX * (crossbarHalfLength + 10 * scaleFactor)}
                        y1={crossbarCenterY - perpY * (crossbarHalfLength + 10 * scaleFactor)}
                        x2={crossbarCenterX + perpX * (crossbarHalfLength + 10 * scaleFactor)}
                        y2={crossbarCenterY + perpY * (crossbarHalfLength + 10 * scaleFactor)}
                        stroke="transparent"
                        strokeWidth={28 * scaleFactor}
                        strokeLinecap="round"
                        style={{ 
                          cursor: 'ew-resize',
                          pointerEvents: 'stroke',
                        }}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = (e.currentTarget.closest('svg') as SVGElement)?.getBoundingClientRect();
                          if (rect) {
                            dragStartXRef.current = e.clientX - rect.left;
                            dragStartYRef.current = e.clientY - rect.top;
                          }
                          setDraggingWidth(index);
                          dragStartValueRef.current = normalizedSendValue;
                          (e.target as Element).setPointerCapture(e.pointerId);
                        }}
                        onPointerEnter={() => setHoveringWidth(index)}
                        onPointerLeave={() => setHoveringWidth(null)}
                      />
                      {/* End caps for visual clarity */}
                      <circle
                        cx={crossbarCenterX - perpX * crossbarHalfLength}
                        cy={crossbarCenterY - perpY * crossbarHalfLength}
                        r={3 * scaleFactor}
                        fill={isWidthActive ? slider.color : `${slider.color}99`}
                        style={{ pointerEvents: 'none' }}
                      />
                      <circle
                        cx={crossbarCenterX + perpX * crossbarHalfLength}
                        cy={crossbarCenterY + perpY * crossbarHalfLength}
                        r={3 * scaleFactor}
                        fill={isWidthActive ? slider.color : `${slider.color}99`}
                        style={{ pointerEvents: 'none' }}
                      />
                    </>
                  );
                })()}
                
                {/* Label */}
                <g style={{ pointerEvents: 'none' }}>
                  <text
                    x={pos.x}
                    y={pos.y + (pos.y > centerY ? labelHeight + labelFontSize : -labelHeight + labelFontSize * 0.3)}
                    textAnchor="middle"
                    fill="white"
                    fontSize={labelFontSize}
                    fontWeight="bold"
                    style={{ textShadow: '0 1px 3px rgba(0,0,0,0.8), 0 0 8px rgba(0,0,0,0.6)' }}
                  >
                    {slider.label}: {slider.max > 1 ? value.toFixed(1) : Math.round(value * 100) + '%'}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>}
      </div>
      </div>

      {/* Bottom navigation buttons */}
      <div
        style={{
          position: 'absolute',
          bottom: Math.max(10, advancedButtonBottom),
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          gap: '23px',
          alignItems: 'center',
        }}
      >
        {onToggleTheme && <button type="button" className="cp-snow-theme"
          style={styles.advancedButton} onClick={onToggleTheme} title={light?'Switch to dark theme':'Switch to light theme'}
          aria-label={light?'Switch to dark theme':'Switch to light theme'}><PaperTransportIcon kind={light?'moon':'sun'}/></button>}
        {onShowVisualizer && (
          <button
            style={{ ...styles.advancedButton, ...styles.visualizerButton }}
            onClick={onShowVisualizer}
            title="Visualizer Mode"
            aria-label="Visualizer Mode"
            {...bindHelp('appVisualizerView')}
          >
            <PaperTransportIcon kind="visualizer"/>
          </button>
        )}
        {onShowJourney && (
          <button
            style={styles.advancedButton}
            onClick={onShowJourney}
            title="Journey Mode"
            {...bindHelp('appJourneyView')}
          >
            <PaperTransportIcon kind="journey"/>
          </button>
        )}
        <button
          style={{ ...styles.advancedButton, ...styles.advancedModeButton }}
          disabled={loadingStatePreset}
          aria-busy={loadingStatePreset}
          onClick={onShowAdvanced}
          title="Advanced Mode"
          aria-label="Advanced Mode"
          {...bindHelp('appAdvancedView')}
        >
          <PaperTransportIcon kind="advanced"/>
        </button>
      </div>
    </div>
  );
};

const styles: { [key: string]: React.CSSProperties } = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100dvh',
    height: '100dvh',
    width: '100%',
    background: '#131311',
    backgroundAttachment: 'fixed',
    overflow: 'hidden',
    padding: 'calc(10px + env(safe-area-inset-top)) calc(5px + env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) calc(5px + env(safe-area-inset-left))',
    boxSizing: 'border-box',
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  snowflakeWrapper: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  canvasContainer: {
    position: 'relative',
    touchAction: 'none',
  },
  canvas: {
    borderRadius: '50%',
    boxShadow: 'none',
  },
  svgOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    pointerEvents: 'none',
  },
  playButton: {
    padding: '8px',
    fontSize: '1.32rem',
    fontWeight: 'bold',
    border: 'none',
    borderRadius: '50%',
    cursor: 'pointer',
    background: 'transparent',
    color: '#FFFFFF',
    transition: 'all 0.2s',
    textShadow: '0 2px 8px rgba(0,0,0,0.5)',
    width: '39px',
    height: '39px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopButton: {
    padding: '0',
    fontSize: '1.65rem',
    fontWeight: 'bold',
    border: 'none',
    borderRadius: '50%',
    cursor: 'pointer',
    background: 'transparent',
    color: '#ED5A24',
    transition: 'all 0.2s',
    textShadow: '0 2px 8px rgba(0,0,0,0.5)',
    width: '40px',
    height: '40px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    lineHeight: 0.8,
    paddingBottom: '5px',
  },
  advancedButton: {
    padding: '10px',
    fontSize: '1.58rem',
    fontWeight: 'bold',
    border: 'none',
    borderRadius: '50%',
    cursor: 'pointer',
    background: 'transparent',
    color: 'rgba(255,255,255,0.6)',
    transition: 'all 0.2s',
    textShadow: '0 2px 8px rgba(0,0,0,0.5)',
    width: '46px',
    height: '46px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  visualizerButton: {
    fontSize: '0.92rem',
    lineHeight: 1,
  },
  advancedModeButton: {
    fontSize: '1.38rem',
    fontWeight: 300,
    lineHeight: 1,
    textShadow: '0 2px 6px rgba(0,0,0,0.45)',
  },
};

export default SnowflakeUI;
