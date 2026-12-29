/**
 * Snowflake V2 — Main Hook (SVG Generator + Dynamic Arm Assignment)
 *
 * Arms are dynamically assigned from the top active engines.
 * Inactive engines don't get arms. Mirrors fill empty hex slots for symmetry.
 * Star interaction: pointer over/touch handle → opens FX send star.
 */

import { useMemo, useCallback, useState, useRef } from 'react';
import { quantize, type SliderMode, type SliderState } from '../state';
import {
  computeArmAssignments,
  getActiveEngineSignature,
  getRankedActiveEngineIds,
  type EngineGroupDef,
  type ArmAssignment,
} from './engineGroups';
import { computeArmMacros, type ArmMacros } from './macros';
import { buildArmParams } from './armParams';
import { generateSnowflake } from '../../snowflake/SnowflakeGenerator';
import type { SnowflakeParams, GeneratedSnowflake } from '../../snowflake/types';

export interface ArmSnowflake {
  engine: EngineGroupDef;
  normalizedLevel: number;
  macros: ArmMacros;
  params: SnowflakeParams;
  generated: GeneratedSnowflake;
  /** Which hex slot (0-5) this arm occupies */
  slot: number;
  /** Whether this is a faint mirror of another arm */
  isMirror: boolean;
}

export type StarDirection = 'reverb' | 'delayA' | 'delayB' | 'granular' | 'degrade';

export interface StarState {
  isOpen: boolean;
  activePoint: StarDirection | null;
}

export interface SnowflakeV2State {
  /** Per-arm generated snowflakes (dynamic — only active engines + mirrors) */
  arms: ArmSnowflake[];
  /** Which slot index is currently being level-dragged */
  draggingArm: number | null;
  /** Star visibility + active point per slot (always 6 entries) */
  stars: StarState[];
  /** Level drag callbacks */
  onLevelNodePointerEnter: (slot: number) => void;
  onLevelNodePointerLeave: (slot: number) => void;
  onLevelDragStart: (slot: number, e: React.PointerEvent) => void;
  onLevelDrag: (clientX: number, clientY: number, centerX: number, centerY: number, maxArmLength: number, scaleFactor: number) => void;
  onLevelDragEnd: () => void;
  onLevelKeyChange: (slot: number, normalizedLevel: number) => void;
  /** Star keyboard controls use the same send paths and hold the existing star open. */
  onStarFocus: (slot: number) => void;
  onStarClose: (slot: number) => void;
  onStarKeyChange: (slot: number, direction: StarDirection, value: number) => void;
  /** Star drag callbacks */
  onStarPointPointerDown: (slot: number, direction: StarDirection, clientX: number, clientY: number) => void;
  onStarDrag: (clientX: number, clientY: number, scaleFactor: number) => void;
  onStarDragEnd: () => void;
}

const AUTO_CLOSE_MS = 3000;
const RANGE_EPSILON = 0.000001;
const LEVEL_DRAG_REACH_SPAN = 0.56;

let persistedAssignmentSignature: string | null = null;
let persistedAssignmentOrder: string[] = [];

type DualRange = {
  min: number;
  max: number;
};

type RangeMacro = {
  key: keyof SliderState;
  sourceRange: DualRange;
  minValue: number;
  maxValue: number;
};

type SnowflakeV2Options = {
  sliderModes?: Record<string, SliderMode>;
  dualSliderRanges?: Partial<Record<keyof SliderState, DualRange | undefined>>;
  onDualRangeChange?: (key: keyof SliderState, min: number, max: number) => void;
};

function getNormalizedLevel(engine: EngineGroupDef, state: SliderState): number {
  const value = state[engine.levelKey] as number;
  const range = engine.levelMax - engine.levelMin;
  if (range <= 0) return 0;
  return Math.max(0, Math.min(1, (value - engine.levelMin) / range));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeDualRange(range: DualRange, minValue: number, maxValue: number): DualRange {
  const min = clamp(Math.min(range.min, range.max), minValue, maxValue);
  const max = clamp(Math.max(range.min, range.max), minValue, maxValue);
  return { min, max };
}

/** Authored range projection for keyboard/ARIA and pointer start; separate from
 * the state value currently resolved by the running modulation engine. */
export function readSnowflakeDualControlRange(
  key: keyof SliderState,
  minValue: number,
  maxValue: number,
  sliderModes?: Record<string, SliderMode>,
  dualSliderRanges?: Partial<Record<keyof SliderState, DualRange | undefined>>,
): { minNorm: number; maxNorm: number; midNorm: number } | null {
  if ((sliderModes?.[String(key)] ?? 'single') === 'single' || maxValue <= minValue) return null;
  const range = dualSliderRanges?.[key];
  if (!range || !Number.isFinite(range.min) || !Number.isFinite(range.max)) return null;
  const normalized = normalizeDualRange(range, minValue, maxValue);
  const span = maxValue - minValue;
  const minNorm = (normalized.min - minValue) / span;
  const maxNorm = (normalized.max - minValue) / span;
  return { minNorm, maxNorm, midNorm: (minNorm + maxNorm) * 0.5 };
}

function computeRangeMacro(sourceRange: DualRange, targetMidpoint: number, minValue: number, maxValue: number): DualRange {
  const source = normalizeDualRange(sourceRange, minValue, maxValue);
  const sourceWidth = source.max - source.min;
  if (sourceWidth <= RANGE_EPSILON) {
    const value = clamp(targetMidpoint, minValue, maxValue);
    return { min: value, max: value };
  }

  const sourceMidpoint = (source.min + source.max) * 0.5;
  const nextMidpoint = clamp(targetMidpoint, minValue, maxValue);

  if (nextMidpoint < sourceMidpoint) {
    const scale = clamp(
      (nextMidpoint - minValue) / Math.max(RANGE_EPSILON, sourceMidpoint - minValue),
      0,
      1,
    );
    return {
      min: minValue + (source.min - minValue) * scale,
      max: minValue + (source.max - minValue) * scale,
    };
  }

  const halfWidth = sourceWidth * 0.5;
  const shiftedMidpoint = clamp(nextMidpoint, minValue + halfWidth, maxValue - halfWidth);
  return {
    min: shiftedMidpoint - halfWidth,
    max: shiftedMidpoint + halfWidth,
  };
}

/**
 * Build a fingerprint string from the arm assignments to detect when the
 * set of active engines or their positions change.
 */
function getAssignmentsFingerprint(assignments: (ArmAssignment | null)[]): string {
  return assignments.map((a) => {
    if (!a) return 'x';
    const lv = ((a.normalizedLevel * 100) | 0);
    return `${a.engine.id}:${lv}:${a.isMirror ? 'm' : 'r'}`;
  }).join('|');
}

function refreshAssignmentLevels(
  assignments: (ArmAssignment | null)[],
  state: SliderState,
): (ArmAssignment | null)[] {
  return assignments.map((assignment) => {
    if (!assignment) return null;
    return {
      ...assignment,
      normalizedLevel: getNormalizedLevel(assignment.engine, state),
    };
  });
}

/**
 * Build a fine-grained fingerprint for a single engine's macro inputs.
 */
function getEngineFingerprint(engine: EngineGroupDef, state: SliderState): string {
  const lv = ((state[engine.levelKey] as number) * 100) | 0;
  const rv = ((state.reverbLevel as number) * 100) | 0;
  const rs = engine.sends.reverb ? ((state[engine.sends.reverb] as number) * 100) | 0 : 0;
  const gr = engine.sends.granular ? ((state[engine.sends.granular] as number) * 100) | 0 : 0;
  const da = engine.sends.delayA ? ((state[engine.sends.delayA] as number) * 100) | 0 : 0;
  const db = engine.sends.delayB ? ((state[engine.sends.delayB] as number) * 100) | 0 : 0;
  const dg = engine.sends.degrade ? ((state[engine.sends.degrade] as number) * 100) | 0 : 0;
  const rd = ((state.reverbDecay as number) * 20) | 0;
  const rdf = ((state.reverbDiffusion as number) * 20) | 0;
  const gm = state.granularV1Mode === 'granular' ? 1 : 0;
  return `${lv}.${rv}.${rs}.${gr}.${da}.${db}.${dg}.${rd}.${rdf}.${gm}`;
}

export function useSnowflakeV2(
  state: SliderState,
  onChange: (key: keyof SliderState, value: number) => void,
  options: SnowflakeV2Options = {},
): SnowflakeV2State {
  const {
    sliderModes,
    dualSliderRanges,
    onDualRangeChange,
  } = options;
  const [draggingArm, setDraggingArm] = useState<number | null>(null);
  const [stars, setStars] = useState<StarState[]>(() =>
    Array.from({ length: 6 }, () => ({ isOpen: false, activePoint: null }))
  );
  const armRenderCacheRef = useRef(new Map<string, {
    macros: ArmMacros;
    params: SnowflakeParams;
    generated: GeneratedSnowflake;
  }>());
  const rememberedRangesRef = useRef<Record<string, DualRange>>({});
  const dragStateRef = useRef<{
    slot: number;
    engine: EngineGroupDef | null;
    levelRangeMacro: RangeMacro | null;
    frozenAssignments: (ArmAssignment | null)[];
    startX: number;
    startY: number;
    startNormalizedLevel: number;
    confirmed: boolean;
  } | null>(null);

  // --- Dynamic arm assignment: rank once per active-set change, then keep slots stable while levels move ---
  const activeEngineSignature = getActiveEngineSignature(state);
  const frozenAssignmentSnapshot = dragStateRef.current?.frozenAssignments ?? null;
  const isLevelDragInProgress = frozenAssignmentSnapshot !== null;
  if (!isLevelDragInProgress && persistedAssignmentSignature !== activeEngineSignature) {
    persistedAssignmentSignature = activeEngineSignature;
    persistedAssignmentOrder = getRankedActiveEngineIds(state).slice(0, 6);
  }
  const assignedEngineOrder = persistedAssignmentOrder;
  const assignments = useMemo(() => {
    if (frozenAssignmentSnapshot) {
      return refreshAssignmentLevels(frozenAssignmentSnapshot, state);
    }
    return computeArmAssignments(state, assignedEngineOrder);
  }, [state, assignedEngineOrder, frozenAssignmentSnapshot]);

  // Build a combined fingerprint that includes assignment layout + per-engine state
  const combinedFp = useMemo(() => {
    const assignFp = getAssignmentsFingerprint(assignments);
    const engineFps = assignments
      .filter((a): a is ArmAssignment => a !== null)
      .map((a) => getEngineFingerprint(a.engine, state))
      .join(',');
    return `${assignFp}||${engineFps}`;
  }, [assignments, state]);

  // Generate arms from assignments — memoized on the combined fingerprint
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const arms: ArmSnowflake[] = useMemo(() => {
    const result: ArmSnowflake[] = [];
    for (let slot = 0; slot < 6; slot++) {
      const assignment = assignments[slot];
      if (!assignment) continue;

      const { engine, isMirror } = assignment;
      const renderCacheKey = `${engine.id}:${getEngineFingerprint(engine, state)}`;
      let renderState = armRenderCacheRef.current.get(renderCacheKey);
      if (!renderState) {
        const macros = computeArmMacros(engine, state);
        const seed = 10000 + engine.id.charCodeAt(0) * 137 + engine.id.charCodeAt(1) * 31;
        const params = buildArmParams(macros, engine, seed);
        const generated = generateSnowflake(params);
        renderState = { macros, params, generated };
        if (armRenderCacheRef.current.size > 256) armRenderCacheRef.current.clear();
        armRenderCacheRef.current.set(renderCacheKey, renderState);
      }
      const normalizedLevel = getNormalizedLevel(engine, state);

      result.push({ engine, normalizedLevel, ...renderState, slot, isMirror });
    }
    return result;
  }, [combinedFp]);

  // --- Level drag + Star open/auto-close timer ---
  const keyboardStarRef = useRef<number | null>(null);
  const closeTimersRef = useRef<Array<ReturnType<typeof setTimeout> | null>>(Array.from({ length: 6 }, () => null));
  const starDragRef = useRef<{
    slot: number;
    direction: StarDirection;
    key: keyof SliderState;
    range: RangeMacro | null;
    startX: number;
    startY: number;
    startValue: number;
  } | null>(null);

  // Keep a ref to current arms so callbacks can look up engines by slot
  const armsRef = useRef(arms);
  armsRef.current = arms;

  const getEngineForSlot = useCallback((slot: number): EngineGroupDef | null => {
    const arm = armsRef.current.find((a) => a.slot === slot);
    return arm?.engine ?? null;
  }, []);

  const getRangeMacro = useCallback((key: keyof SliderState, minValue: number, maxValue: number): RangeMacro | null => {
    if (!onDualRangeChange) return null;
    const keyString = String(key);
    const mode = sliderModes?.[keyString] ?? 'single';
    if (mode === 'single') return null;

    const currentRange = dualSliderRanges?.[key];
    if (!currentRange || !Number.isFinite(currentRange.min) || !Number.isFinite(currentRange.max)) return null;

    const normalized = normalizeDualRange(currentRange, minValue, maxValue);
    if (normalized.max - normalized.min > RANGE_EPSILON) {
      rememberedRangesRef.current[keyString] = normalized;
    }
    const sourceRange = normalized.max - normalized.min > RANGE_EPSILON
      ? normalized
      : rememberedRangesRef.current[keyString] ?? normalized;

    return { key, sourceRange, minValue, maxValue };
  }, [dualSliderRanges, onDualRangeChange, sliderModes]);

  const getLevelRangeMacro = useCallback((engine: EngineGroupDef | null): RangeMacro | null =>
    engine ? getRangeMacro(engine.levelKey, engine.levelMin, engine.levelMax) : null,
  [getRangeMacro]);

  const clearCloseTimer = useCallback((slot: number) => {
    const timer = closeTimersRef.current[slot];
    if (timer) { clearTimeout(timer); closeTimersRef.current[slot] = null; }
  }, []);

  const scheduleAutoClose = useCallback((slot: number) => {
    clearCloseTimer(slot);
    if (keyboardStarRef.current === slot) return;
    closeTimersRef.current[slot] = setTimeout(() => {
      setStars((prev) => prev.map((star, idx) =>
        idx === slot ? { isOpen: false, activePoint: null } : star
      ));
      closeTimersRef.current[slot] = null;
    }, AUTO_CLOSE_MS);
  }, [clearCloseTimer]);

  const openStarForSlot = useCallback((slot: number) => {
    clearCloseTimer(slot);
    setStars((prev) => prev.map((star, idx) => ({
      isOpen: idx === slot,
      activePoint: idx === slot ? star.activePoint : null,
    })));
  }, [clearCloseTimer]);

  const onLevelNodePointerEnter = useCallback((slot: number) => {
    if (keyboardStarRef.current !== null && keyboardStarRef.current !== slot) return;
    openStarForSlot(slot);
  }, [openStarForSlot]);

  const onStarFocus = useCallback((slot: number) => {
    keyboardStarRef.current = slot;
    openStarForSlot(slot);
  }, [openStarForSlot]);

  const onStarClose = useCallback((slot: number) => {
    if (keyboardStarRef.current === slot) keyboardStarRef.current = null;
    clearCloseTimer(slot);
    setStars(prev => prev.map((star, idx) => idx === slot ? { isOpen: false, activePoint: null } : star));
  }, [clearCloseTimer]);

  const onLevelNodePointerLeave = useCallback((slot: number) => {
    scheduleAutoClose(slot);
  }, [scheduleAutoClose]);

  const onLevelDragStart = useCallback((slot: number, e: React.PointerEvent) => {
    const rect = (e.currentTarget as SVGElement).ownerSVGElement?.getBoundingClientRect();
    const x = rect ? e.clientX - rect.left : e.clientX;
    const y = rect ? e.clientY - rect.top : e.clientY;
    const engine = getEngineForSlot(slot);
    dragStateRef.current = {
      slot,
      engine,
      levelRangeMacro: getLevelRangeMacro(engine),
      frozenAssignments: assignments.map((assignment) => assignment ? { ...assignment } : null),
      startX: x,
      startY: y,
      startNormalizedLevel: engine ? getNormalizedLevel(engine, state) : 0,
      confirmed: false,
    };

    if (keyboardStarRef.current !== slot) keyboardStarRef.current = null;
    openStarForSlot(slot);
  }, [assignments, openStarForSlot, getEngineForSlot, getLevelRangeMacro, state]);

  // Pointer and accessible keyboard controls commit through exactly the same range-aware path.
  const commitRangeValue = useCallback((key: keyof SliderState, value: number, range: RangeMacro | null) => {
    if (range && onDualRangeChange) {
      const nextRange = computeRangeMacro(range.sourceRange, value, range.minValue, range.maxValue);
      const nextMin = quantize(range.key, nextRange.min);
      const nextMax = quantize(range.key, nextRange.max);
      const sortedMin = Math.min(nextMin, nextMax);
      const sortedMax = Math.max(nextMin, nextMax);
      onDualRangeChange(range.key, sortedMin, sortedMax);
      onChange(range.key, quantize(range.key, (sortedMin + sortedMax) * 0.5));
      return;
    }
    onChange(key, value);
  }, [onChange, onDualRangeChange]);

  const commitLevel = useCallback((engine: EngineGroupDef, normalizedLevel: number, range: RangeMacro | null) => {
    const value = engine.levelMin + clamp(normalizedLevel, 0, 1) * (engine.levelMax - engine.levelMin);
    commitRangeValue(engine.levelKey, value, range);
  }, [commitRangeValue]);

  const onLevelKeyChange = useCallback((slot: number, normalizedLevel: number) => {
    const engine = getEngineForSlot(slot);
    if (engine) commitLevel(engine, normalizedLevel, getLevelRangeMacro(engine));
  }, [getEngineForSlot, getLevelRangeMacro, commitLevel]);

  const onLevelDrag = useCallback((
    clientX: number, clientY: number,
    centerX: number, centerY: number,
    maxArmLength: number, scaleFactor: number,
  ) => {
    const ds = dragStateRef.current;
    if (!ds) return;

    if (!ds.confirmed) {
      const dx = clientX - ds.startX;
      const dy = clientY - ds.startY;
      if (Math.sqrt(dx * dx + dy * dy) < 5) return;
      ds.confirmed = true;
      setDraggingArm(ds.slot);
    }

    const engine = ds.engine ?? getEngineForSlot(ds.slot);
    if (!engine) return;

    const dx = clientX - centerX;
    const dy = clientY - centerY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const innerGap = 30 * scaleFactor;
    if (maxArmLength <= 0) return;
    const startDistance = Math.sqrt(
      (ds.startX - centerX) * (ds.startX - centerX)
      + (ds.startY - centerY) * (ds.startY - centerY),
    );
    const startReach = (startDistance - innerGap) / maxArmLength;
    const reach = (distance - innerGap) / maxArmLength;
    const normalizedLevel = clamp(ds.startNormalizedLevel + (reach - startReach) / LEVEL_DRAG_REACH_SPAN, 0, 1);
    commitLevel(engine, normalizedLevel, ds.levelRangeMacro);
  }, [commitLevel, getEngineForSlot]);

  const onLevelDragEnd = useCallback(() => {
    if (dragStateRef.current) {
      scheduleAutoClose(dragStateRef.current.slot);
    }
    dragStateRef.current = null;
    setDraggingArm(null);
  }, [scheduleAutoClose]);

  const onStarPointPointerDown = useCallback((slot: number, direction: StarDirection, clientX: number, clientY: number) => {
    const engine = getEngineForSlot(slot);
    if (!engine) return;
    const sendKey = engine.sends[direction];
    if (!sendKey) return;

    clearCloseTimer(slot);
    const authoredRange = readSnowflakeDualControlRange(sendKey, 0, 1, sliderModes, dualSliderRanges);
    const startValue = authoredRange?.midNorm ?? clamp((state[sendKey] as number) ?? 0, 0, 1);
    // Keep the intended key and source range for this gesture even if a live
    // arm assignment or modulation projection changes during the drag.
    starDragRef.current = { slot, direction, key: sendKey, range: getRangeMacro(sendKey, 0, 1), startX: clientX, startY: clientY, startValue };
    setStars((prev) => prev.map((star, idx) =>
      idx === slot ? { isOpen: true, activePoint: direction } : star
    ));
  }, [clearCloseTimer, state, getEngineForSlot, getRangeMacro, sliderModes, dualSliderRanges]);

  const onStarKeyChange = useCallback((slot: number, direction: StarDirection, value: number) => {
    const key = getEngineForSlot(slot)?.sends[direction];
    if (key) commitRangeValue(key, clamp(value, 0, 1), getRangeMacro(key, 0, 1));
  }, [getEngineForSlot, getRangeMacro, commitRangeValue]);

  const onStarDrag = useCallback((clientX: number, clientY: number, scaleFactor: number) => {
    const drag = starDragRef.current;
    if (!drag) return;

    // Project pointer delta onto the star direction axis
    const dir = drag.direction === 'reverb' ? { x: 0, y: -1 }
      : drag.direction === 'delayB' ? { x: 0.9511, y: -0.309 }
      : drag.direction === 'granular' ? { x: 0.5878, y: 0.809 }
      : drag.direction === 'degrade' ? { x: -0.5878, y: 0.809 }
      : { x: -0.9511, y: -0.309 }; // delayA
    const deltaX = clientX - drag.startX;
    const deltaY = clientY - drag.startY;
    const projection = deltaX * dir.x + deltaY * dir.y;
    const sensitivity = Math.max(36, 64 * scaleFactor);
    const nextValue = Math.max(0, Math.min(1, drag.startValue + projection / sensitivity));
    commitRangeValue(drag.key, nextValue, drag.range);
  }, [commitRangeValue]);

  const onStarDragEnd = useCallback(() => {
    const drag = starDragRef.current;
    if (drag) {
      setStars((prev) => prev.map((star, idx) =>
        idx === drag.slot ? { ...star, activePoint: null } : star
      ));
      scheduleAutoClose(drag.slot);
    }
    starDragRef.current = null;
  }, [scheduleAutoClose]);

  return {
    arms,
    draggingArm,
    stars,
    onLevelNodePointerEnter,
    onLevelNodePointerLeave,
    onLevelDragStart,
    onLevelDrag,
    onLevelDragEnd,
    onLevelKeyChange,
    onStarFocus,
    onStarClose,
    onStarKeyChange,
    onStarPointPointerDown,
    onStarDrag,
    onStarDragEnd,
  };
}
