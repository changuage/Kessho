import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getCappedCanvasDpr, useAnimationVisibility } from '../hooks/useAnimationVisibility';
import { getMobileVisualMediaQuery } from '../hooks/mobileVisualPolicy';
import type { OrbitNoteConfig, OrbitRuntimeVisualState, OrbitSequencerConfig, OrbitSplineConfig } from './orbitSequencerTypes';
import {
  ORBIT_RADIUS_SCALE,
  cartesianToPolar,
  lineAngleOffset,
  orbitAuthoredPhaseFromVisual,
  orbitVisualPhase,
  polarToCartesian,
  rotateOrbitPoint,
  sampleBezierSpline,
  snapOrbitPhase,
  splineAngleAtRadius,
  type OrbitPoint,
  type OrbitSplineSample,
} from './orbitSequencerMath';

interface OrbitSequencerCanvasProps {
  config: OrbitSequencerConfig;
  color: string;
  selectedNoteId: string | null;
  active: boolean;
  runtimeVisualState?: OrbitRuntimeVisualState | null;
  playbackEditActive?: boolean;
  onSelectNote: (id: string | null) => void;
  onAddNote: (radiusNorm: number, phase: number) => void;
  onMoveNote: (id: string, radiusNorm: number, phase: number) => void;
  onUpdateSpline: (patch: Partial<OrbitSplineConfig>) => void;
}

interface RuntimeNote {
  id: string;
  angle: number;
  nativeAngle?: number;
  flash: number;
}

type DragState =
  | { type: 'note'; id: string }
  | { type: 'handle'; index: 0 | 1 | 2 }
  | null;

const HANDLE_KEYS = ['handle1', 'handle2', 'tip'] as const;
const HANDLE_HIT_RADIUS = 14;
const NOTE_HIT_RADIUS = 18;
const MAX_SPLINE_SAMPLE_CACHE_SIZE = 96;
const AUTHORED_VISUAL_GUARD_MS = 900;

type SplineSampleCacheKey = string;

const splineSampleCache = new Map<SplineSampleCacheKey, OrbitSplineSample[]>();

function splineCacheKey(
  spline: OrbitSplineConfig,
  steps: number,
  angle: number,
): SplineSampleCacheKey {
  return [
    steps,
    spline.handle1.x.toFixed(4),
    spline.handle1.y.toFixed(4),
    spline.handle2.x.toFixed(4),
    spline.handle2.y.toFixed(4),
    spline.tip.x.toFixed(4),
    spline.tip.y.toFixed(4),
    angle.toFixed(4),
  ].join(':');
}

function cachedSampleBezierSpline(
  spline: OrbitSplineConfig,
  steps: number,
  angle: number,
): OrbitSplineSample[] {
  const key = splineCacheKey(spline, steps, angle);
  const cached = splineSampleCache.get(key);
  if (cached) return cached;

  const samples = sampleBezierSpline(spline, steps, angle);
  splineSampleCache.set(key, samples);
  if (splineSampleCache.size > MAX_SPLINE_SAMPLE_CACHE_SIZE) {
    const firstKey = splineSampleCache.keys().next().value;
    if (firstKey) splineSampleCache.delete(firstKey);
  }
  return samples;
}

function splineVisualSignature(spline: OrbitSplineConfig): string {
  return [
    spline.handle1.x.toFixed(4),
    spline.handle1.y.toFixed(4),
    spline.handle2.x.toFixed(4),
    spline.handle2.y.toFixed(4),
    spline.tip.x.toFixed(4),
    spline.tip.y.toFixed(4),
    spline.baseAngle.toFixed(4),
    spline.spinEnabled ? 1 : 0,
    spline.spinDirection,
  ].join('|');
}

function noteVisualSignature(note: OrbitNoteConfig): string {
  return [
    note.enabled ? 1 : 0,
    note.radiusNorm.toFixed(4),
    note.phase.toFixed(4),
  ].join('|');
}

function useRafCommit<T>(commit: (value: T) => void): [(value: T) => void, () => void] {
  const commitRef = useRef(commit);
  const rafRef = useRef<number | null>(null);
  const latestRef = useRef<T | null>(null);

  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);

  useEffect(() => () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const schedule = useCallback((value: T) => {
    latestRef.current = value;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const latest = latestRef.current;
      latestRef.current = null;
      if (latest !== null) commitRef.current(latest);
    });
  }, []);

  const flush = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const latest = latestRef.current;
    latestRef.current = null;
    if (latest !== null) commitRef.current(latest);
  }, []);

  return [schedule, flush];
}

function canvasRadius(size: number) {
  return size * ORBIT_RADIUS_SCALE;
}

function finalVisualAngleForNote(
  note: OrbitNoteConfig,
  index: number,
  config: OrbitSequencerConfig,
  runtime: RuntimeNote | undefined,
): number {
  if (typeof runtime?.nativeAngle === 'number' && Number.isFinite(runtime.nativeAngle)) {
    // Product Core sends final visual angles after global/even/free offsets.
    return runtime.nativeAngle;
  }
  return orbitVisualPhase(runtime?.angle ?? note.phase, {
    index,
    seed: config.seed,
    globalOffset: config.globalOffset,
    evenOffset: config.evenOffset,
    freeOffset: config.freeOffset,
  });
}

function authoredPhaseForVisualPlacement(
  visualPhase: number,
  index: number,
  config: OrbitSequencerConfig,
): number {
  return orbitAuthoredPhaseFromVisual(visualPhase, {
    index,
    seed: config.seed,
    globalOffset: config.globalOffset,
    evenOffset: config.evenOffset,
    freeOffset: config.freeOffset,
  });
}

function nativeRuntimeCoversNotes(
  runtime: OrbitRuntimeVisualState | null | undefined,
  config: OrbitSequencerConfig,
): runtime is OrbitRuntimeVisualState {
  return !!runtime &&
    runtime.noteCount === config.notes.length &&
    runtime.noteAngles.length >= config.notes.length;
}

function normalizedFromCanvas(x: number, y: number, size: number): OrbitPoint {
  const radius = canvasRadius(size);
  return {
    x: (x - size * 0.5) / radius,
    y: (y - size * 0.5) / radius,
  };
}

function normalizedToCanvas(point: OrbitPoint, size: number): OrbitPoint {
  const radius = canvasRadius(size);
  return {
    x: size * 0.5 + point.x * radius,
    y: size * 0.5 + point.y * radius,
  };
}

function clampNormalizedPoint(point: OrbitPoint): OrbitPoint {
  const distance = Math.hypot(point.x, point.y);
  if (distance <= 1) return point;
  return {
    x: point.x / distance,
    y: point.y / distance,
  };
}

function rotatedHandlePoints(spline: OrbitSplineConfig): OrbitPoint[] {
  return [
    rotateOrbitPoint(spline.handle1, spline.baseAngle),
    rotateOrbitPoint(spline.handle2, spline.baseAngle),
    rotateOrbitPoint(spline.tip, spline.baseAngle),
  ];
}

function splineWithRuntimeBaseAngle(
  spline: OrbitSplineConfig,
  runtimeBaseAngle: number | undefined,
): OrbitSplineConfig {
  return typeof runtimeBaseAngle === 'number' && Number.isFinite(runtimeBaseAngle)
    ? { ...spline, baseAngle: runtimeBaseAngle }
    : spline;
}

type OrbitHandleHit = { index: 0 | 1 | 2; distance: number };
type OrbitNoteHit = { id: string; distance: number };
type OrbitDrawHitGeometry = {
  size: number;
  handles: Array<{ index: 0 | 1 | 2; point: OrbitPoint }>;
  notes: Array<{ id: string; point: OrbitPoint }>;
};

/** Both candidates use the actual drawn centres, not the order of hit tests.
 * Notes are drawn last, so an exact tie belongs to the visible node. */
export function chooseOrbitDragTarget(note: OrbitNoteHit | null, handle: OrbitHandleHit | null): DragState {
  if (note && (!handle || note.distance <= handle.distance)) return { type: 'note', id: note.id };
  return handle ? { type: 'handle', index: handle.index } : null;
}

function nearestHandleHit(geometry: OrbitDrawHitGeometry, x: number, y: number): OrbitHandleHit | null {
  let nearest: OrbitHandleHit | null = null;
  for (const handle of geometry.handles) {
    const distance = Math.hypot(handle.point.x - x, handle.point.y - y);
    if (distance <= HANDLE_HIT_RADIUS && (!nearest || distance < nearest.distance)) {
      nearest = { index: handle.index, distance };
    }
  }
  return nearest;
}

function nearestNoteHit(geometry: OrbitDrawHitGeometry, x: number, y: number, selectedId: string | null, validIds: ReadonlySet<string>): OrbitNoteHit | null {
  let nearest: OrbitNoteHit | null = null;
  for (const note of geometry.notes) {
    if (!validIds.has(note.id)) continue;
    const distance = Math.hypot(note.point.x - x, note.point.y - y);
    if (distance <= NOTE_HIT_RADIUS && (!nearest || distance < nearest.distance ||
        (distance === nearest.distance && note.id === selectedId))) {
      nearest = { id: note.id, distance };
    }
  }
  return nearest;
}

function snapPolarForConfig(radiusNorm: number, angle: number, config: OrbitSequencerConfig) {
  return {
    radiusNorm,
    angle: config.dragQuantize ? snapOrbitPhase(angle, config.quantizedOffset) : angle,
  };
}

function syncRuntimeToAuthoredNotes(
  runtimes: Map<string, RuntimeNote>,
  notes: readonly OrbitNoteConfig[],
): void {
  for (const note of notes) {
    const runtime = runtimes.get(note.id);
    if (runtime) {
      runtime.angle = note.phase;
      runtime.nativeAngle = undefined;
      runtime.flash = 0;
    } else {
      runtimes.set(note.id, { id: note.id, angle: note.phase, flash: 0 });
    }
  }
}

function drawControlHandles(ctx: CanvasRenderingContext2D, spline: OrbitSplineConfig, radius: number, color: string, paper=false) {
  const handles = rotatedHandlePoints(spline);
  const points = [{ x: 0, y: 0 }, ...handles];
  ctx.save();
  ctx.strokeStyle = paper?'#77664e70':'rgba(232,220,196,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  points.forEach((point, index) => {
    const x = point.x * radius;
    const y = point.y * radius;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  handles.forEach((point, index) => {
    const x = point.x * radius;
    const y = point.y * radius;
    ctx.shadowColor = color;
    ctx.shadowBlur = paper?0:(index === 2 ? 12 : 7);
    ctx.strokeStyle = color;
    ctx.fillStyle = paper?(index===2?'#416452':'#faefdf'):(index === 2 ? 'rgba(232,220,196,0.92)' : 'rgba(16,15,14,0.92)');
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, index === 2 ? 6.5 : 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();
}

function drawOrbit(ctx: CanvasRenderingContext2D, args: {
  config: OrbitSequencerConfig;
  color: string;
  selectedNoteId: string | null;
  runtimes: Map<string, RuntimeNote>;
  width: number;
  height: number;
  runtimeBaseAngle?: number;
  paper?: boolean;
  paperDark?: boolean;
  playbackActive?: boolean;
}) {
  const { config, color:sourceColor, selectedNoteId, runtimes, width, height, runtimeBaseAngle,paper=false,paperDark=false,playbackActive=false } = args;
  const color=paper?'#416452':sourceColor;
  const size = Math.min(width, height);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = canvasRadius(size);
  const spline = splineWithRuntimeBaseAngle(config.spline, runtimeBaseAngle);
  const hits: OrbitDrawHitGeometry = {
    size,
    handles: rotatedHandlePoints(spline).map((point, index) => ({
      index: index as 0 | 1 | 2, point: normalizedToCanvas(point, size),
    })),
    notes: [],
  };
  ctx.clearRect(0, 0, width, height);

  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = paper?'#77664e30':'rgba(232,220,196,0.08)';
  ctx.lineWidth = 1;
  for (const ring of [0.28, 0.46, 0.64, 0.82, 1]) {
    ctx.beginPath();
    ctx.arc(0, 0, radius * ring, 0, Math.PI * 2);
    ctx.stroke();
  }

  const baseSamples = cachedSampleBezierSpline(spline, 64, spline.baseAngle);
  for (let line = 0; line < config.triggerLineCount; line += 1) {
    const offset = lineAngleOffset(line, config.triggerLineCount);
    const samples = cachedSampleBezierSpline(spline, 64, spline.baseAngle + offset);
    ctx.beginPath();
    samples.forEach((sample, index) => {
      const x = sample.x * radius;
      const y = sample.y * radius;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = line === 0 ? color : paper?'#38667e80':'rgba(184,224,255,0.34)';
    ctx.lineWidth = line === 0 ? 2 : 1;
    ctx.shadowColor = color;
    ctx.shadowBlur = !paper&&line===0?8:0;
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  drawControlHandles(ctx, spline, radius, color,paper);

  for (let noteIndex = 0; noteIndex < config.notes.length; noteIndex += 1) {
    const note = config.notes[noteIndex];
    if (!note) continue;
    const runtime = runtimes.get(note.id);
    const angle = finalVisualAngleForNote(note, noteIndex, config, runtime);
    const point = polarToCartesian(note.radiusNorm, angle, size);
    hits.notes.push({ id: note.id, point });
    const x = point.x - size * 0.5;
    const y = point.y - size * 0.5;
    const lineAngle = splineAngleAtRadius(note.radiusNorm, baseSamples);
    const radial = radius * note.radiusNorm;
    const flash = playbackActive && note.enabled ? Math.max(0, Math.min(1, runtime?.flash ?? 0)) : 0;

    ctx.strokeStyle = paper?(note.enabled?'#77664e70':'#77664e25'):(note.enabled ? 'rgba(232,220,196,0.16)' : 'rgba(232,220,196,0.06)');
    ctx.beginPath();
    ctx.arc(0, 0, radial, angle - 0.06, angle + 0.06);
    ctx.stroke();

    ctx.fillStyle = paper?(note.id===selectedNoteId?'#a84b2a':note.enabled?'#8eac97':'#bfae9870'):(note.id === selectedNoteId ? color : note.enabled ? 'rgba(232,220,196,0.86)' : 'rgba(232,220,196,0.32)');
    ctx.strokeStyle = note.enabled ? color : paper?'#77664e55':'rgba(232,220,196,0.16)';
    ctx.lineWidth = note.id === selectedNoteId ? 2 : 1;
    ctx.shadowColor = color;
    ctx.shadowBlur = !paper&&(note.id===selectedNoteId||flash>.05)?12+flash*10:0;
    ctx.beginPath();
    ctx.arc(x, y, note.id === selectedNoteId ? 7 : 5.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Trigger feedback is not the selected-node colour. The native flash
    // envelope alone drives this small expanding pigment ring on both themes.
    if (paper && flash > 0.05) {
      ctx.save();
      ctx.strokeStyle = paperDark ? '#e5c080' : '#a84b2a';
      ctx.globalAlpha = 0.2 + flash * 0.8;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, (note.id === selectedNoteId ? 7 : 5.8) + 2.5 + (1 - flash) * 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = paper?'#77664e80':'rgba(232,220,196,0.25)';
    ctx.beginPath();
    ctx.arc(Math.cos(lineAngle) * radial, Math.sin(lineAngle) * radial, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  return hits;
}

export function OrbitSequencerCanvas({
  config,
  color,
  selectedNoteId,
  active,
  runtimeVisualState = null,
  playbackEditActive = false,
  onSelectNote,
  onAddNote,
  onMoveNote,
  onUpdateSpline,
}: OrbitSequencerCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { canAnimate } = useAnimationVisibility(canvasRef, { rootMargin: '0px' });
  const configRef = useRef(config);
  const selectedNoteIdRef = useRef(selectedNoteId);
  const activeRef = useRef(active);
  const playbackEditActiveRef = useRef(playbackEditActive);
  const runtimeVisualStateRef = useRef<OrbitRuntimeVisualState | null>(runtimeVisualState);
  const runtimeRef = useRef<Map<string, RuntimeNote>>(new Map());
  const phaseRef = useRef<Map<string, number>>(new Map());
  const speedOffsetRef = useRef(config.speedOffset);
  const dragStateRef = useRef<DragState>(null);
  const [touchEdit, setTouchEdit] = useState(false);
  const touchGesture = useRef<{
    id: number; clientX: number; clientY: number; moved: boolean;
    point: { x: number; y: number; size: number }; target: DragState;
    edit: boolean;
  } | null>(null);
  const lastDrawnHitGeometryRef = useRef<OrbitDrawHitGeometry | null>(null);
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });
  const splineVisualSignatureRef = useRef<string | null>(null);
  const noteVisualSignatureRef = useRef<Map<string, string>>(new Map());
  const authoredNoteGuardUntilRef = useRef<Map<string, number>>(new Map());
  const authoredVisualGuardUntilRef = useRef(0);
  const [commitMoveNote, flushMoveNote] = useRafCommit<{
    id: string;
    radiusNorm: number;
    phase: number;
  }>(({ id, radiusNorm, phase }) => onMoveNote(id, radiusNorm, phase));
  const [commitUpdateSpline, flushUpdateSpline] = useRafCommit<Partial<OrbitSplineConfig>>(onUpdateSpline);

  useLayoutEffect(() => {
    configRef.current = config;
    const now = performance.now();
    const speedOffsetChanged = Math.abs(config.speedOffset - speedOffsetRef.current) > 1e-6;
    speedOffsetRef.current = config.speedOffset;
    if (speedOffsetChanged) {
      authoredNoteGuardUntilRef.current.clear();
      authoredVisualGuardUntilRef.current = 0;
      dragStateRef.current = null;
    }
    const nextVisualSignature = splineVisualSignature(config.spline);
    if (
      splineVisualSignatureRef.current !== null &&
      splineVisualSignatureRef.current !== nextVisualSignature
    ) {
      authoredVisualGuardUntilRef.current = now + AUTHORED_VISUAL_GUARD_MS;
    }
    splineVisualSignatureRef.current = nextVisualSignature;
    const runtimes = runtimeRef.current;
    const phases = phaseRef.current;
    const noteSignatures = noteVisualSignatureRef.current;
    const noteGuards = authoredNoteGuardUntilRef.current;
    const hadPreviousNotes = noteSignatures.size > 0;
    const nextNoteIds = new Set<string>();
    for (const note of config.notes) {
      nextNoteIds.add(note.id);
      const nextNoteSignature = noteVisualSignature(note);
      const previousNoteSignature = noteSignatures.get(note.id);
      if (
        (previousNoteSignature !== undefined && previousNoteSignature !== nextNoteSignature) ||
        (previousNoteSignature === undefined && hadPreviousNotes)
      ) {
        noteGuards.set(note.id, now + AUTHORED_VISUAL_GUARD_MS);
      }
      noteSignatures.set(note.id, nextNoteSignature);
      const previousPhase = phases.get(note.id);
      const runtime = runtimes.get(note.id);
      if (!runtime) {
        runtimes.set(note.id, { id: note.id, angle: note.phase, flash: 0 });
      } else if (previousPhase === undefined || Math.abs(note.phase - previousPhase) > 1e-6) {
        runtime.angle = note.phase;
        runtime.nativeAngle = undefined;
      }
      phases.set(note.id, note.phase);
    }
    for (const id of Array.from(runtimes.keys())) {
      if (!config.notes.some((note) => note.id === id)) {
        runtimes.delete(id);
        phases.delete(id);
        noteSignatures.delete(id);
        noteGuards.delete(id);
      }
    }
    for (const id of Array.from(noteSignatures.keys())) {
      if (!nextNoteIds.has(id)) noteSignatures.delete(id);
    }
  }, [config]);

  useEffect(() => {
    selectedNoteIdRef.current = selectedNoteId;
  }, [selectedNoteId]);

  useEffect(() => {
    activeRef.current = active;
    if (!active) {
      syncRuntimeToAuthoredNotes(runtimeRef.current, configRef.current.notes);
    }
  }, [active]);

  useEffect(() => {
    playbackEditActiveRef.current = playbackEditActive;
    if (playbackEditActive) {
      authoredNoteGuardUntilRef.current.clear();
      authoredVisualGuardUntilRef.current = 0;
      dragStateRef.current = null;
    }
  }, [playbackEditActive]);

  useEffect(() => {
    runtimeVisualStateRef.current = runtimeVisualState;
    if (!runtimeVisualState) {
      for (const runtime of runtimeRef.current.values()) { runtime.nativeAngle = undefined; runtime.flash = 0; }
      return;
    }
    if (!activeRef.current) return;
    const configNow = configRef.current;
    if (!nativeRuntimeCoversNotes(runtimeVisualState, configNow)) {
      for (const note of configNow.notes) {
        const runtime = runtimeRef.current.get(note.id);
        if (runtime) { runtime.nativeAngle = undefined; runtime.flash = 0; }
      }
      return;
    }
    const now = performance.now();
    const dragState = dragStateRef.current;
    if (dragState?.type === 'handle') return;
    const ignoreAuthoredGuards = playbackEditActiveRef.current;
    const draggingNoteId = !ignoreAuthoredGuards && dragState?.type === 'note' ? dragState.id : null;
    const runtimes = runtimeRef.current;
    const noteGuards = authoredNoteGuardUntilRef.current;
    for (let index = 0; index < configNow.notes.length; index += 1) {
      const note = configNow.notes[index];
      if (!note) continue;
      if (note.id === draggingNoteId) { const runtime = runtimes.get(note.id); if (runtime) runtime.flash = 0; continue; }
      const noteGuardUntil = ignoreAuthoredGuards ? 0 : noteGuards.get(note.id) ?? 0;
      if (noteGuardUntil > now) {
        const runtime = runtimes.get(note.id);
        if (runtime) { runtime.nativeAngle = undefined; runtime.flash = 0; }
        continue;
      }
      if (!ignoreAuthoredGuards && noteGuardUntil > 0) noteGuards.delete(note.id);
      const angle = runtimeVisualState.noteAngles[index];
      if (typeof angle !== 'number' || !Number.isFinite(angle)) continue;
      const flash = Math.max(0, runtimeVisualState.noteFlashes[index] ?? 0);
      const runtime = runtimes.get(note.id);
      if (runtime) {
        runtime.nativeAngle = angle;
        runtime.flash = flash;
      } else {
        runtimes.set(note.id, { id: note.id, angle: note.phase, nativeAngle: angle, flash });
      }
    }
  }, [runtimeVisualState]);

  const drawStaticOrbit = useCallback(() => {
    if (!canAnimate) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const { width, height } = sizeRef.current;
    if (!canvas || !ctx || width <= 0 || height <= 0) return;
    const configNow = configRef.current;
    const nativeRuntime = runtimeVisualStateRef.current;
    // Backing pixels are rounded independently; use the actual render-to-CSS ratio
    // so the visual and pointer coordinates share exactly the same logical box.
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    lastDrawnHitGeometryRef.current = drawOrbit(ctx, {
      config: configNow,
      color,paper:canvas.closest('.cp-surface')!==null,
      paperDark:document.documentElement.dataset.kesshoTheme==='dark',playbackActive:activeRef.current,
      selectedNoteId: selectedNoteIdRef.current,
      runtimes: runtimeRef.current,
      width,
      height,
      runtimeBaseAngle: activeRef.current && nativeRuntimeCoversNotes(nativeRuntime, configNow)
        ? nativeRuntime.baseAngle
        : undefined,
    });
  }, [canAnimate, color]);

  useEffect(() => {
    drawStaticOrbit();
  }, [active, canAnimate, config, drawStaticOrbit, playbackEditActive, runtimeVisualState, selectedNoteId]);

  const drawRef = useRef(drawStaticOrbit);
  useLayoutEffect(() => { drawRef.current = drawStaticOrbit; }, [drawStaticOrbit]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    // CSS owns the canvas box. Never resize an observed element's layout from
    // inside its observer; only update the raster if actual geometry or DPR changed.
    const resizeBacking = (width: number, height: number) => {
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
      const dpr = getCappedCanvasDpr();
      const previous = sizeRef.current;
      if (previous.width === width && previous.height === height && previous.dpr === dpr) return;
      const backingWidth = Math.max(1, Math.floor(width * dpr));
      const backingHeight = Math.max(1, Math.floor(height * dpr));
      if (canvas.width !== backingWidth) canvas.width = backingWidth;
      if (canvas.height !== backingHeight) canvas.height = backingHeight;
      sizeRef.current = { width, height, dpr };
      drawRef.current();
    };
    const measure = () => {
      // The absolutely positioned canvas fills the wrapper's content area. A
      // window/DPR change can require a new raster even with unchanged CSS size.
      const rect = canvas.getBoundingClientRect();
      resizeBacking(rect.width, rect.height);
    };
    const observer = new ResizeObserver(([entry]) => {
      if (entry) resizeBacking(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(wrapper);
    window.addEventListener('resize', measure);
    const mobileQuery = getMobileVisualMediaQuery();
    mobileQuery?.addEventListener('change', measure);
    let resolutionQuery: MediaQueryList | null = null;
    const onResolutionChange = () => {
      resolutionQuery?.removeEventListener('change', onResolutionChange);
      resolutionQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      resolutionQuery.addEventListener('change', onResolutionChange);
      measure();
    };
    onResolutionChange();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      mobileQuery?.removeEventListener('change', measure);
      resolutionQuery?.removeEventListener('change', onResolutionChange);
    };
  }, []);

  const canvasPointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    if (!canvas || !rect) return null;
    const size = Math.min(rect.width, rect.height);
    const x = event.clientX - rect.left - (rect.width - size) * 0.5;
    const y = event.clientY - rect.top - (rect.height - size) * 0.5;
    return { x, y, size };
  };

  const selectOrAdd = (point: { x: number; y: number; size: number }, target: DragState) => {
    const configNow = configRef.current;
    if (target) {
      // A note may have been removed while a touch was pending.
      if (target.type === 'note' && !configNow.notes.some(note => note.id === target.id)) return;
      onSelectNote(target.type === 'note' ? target.id : null);
      drawStaticOrbit();
      return;
    }
    if (selectedNoteIdRef.current) {
      onSelectNote(null);
      drawStaticOrbit();
      return;
    }
    const normalized = normalizedFromCanvas(point.x, point.y, point.size);
    if (Math.hypot(normalized.x, normalized.y) <= 1.1) {
      const rawPolar = cartesianToPolar(point.x, point.y, point.size);
      const polar = snapPolarForConfig(rawPolar.radiusNorm, rawPolar.angle, configNow);
      const newIndex = configNow.notes.length;
      const authoredPhase = authoredPhaseForVisualPlacement(polar.angle, newIndex, configNow);
      onAddNote(polar.radiusNorm, authoredPhase);
    }
  };

  return (
    <div className={`orbit-canvas-wrap${touchEdit ? ' orbit-touch-edit' : ''}`} ref={wrapperRef}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Orbit sequencer visualization with ${config.notes.length} nodes. Use the node list and inspector controls to select and edit nodes; Touch: tap to select or add; enable Drag nodes for full two-axis editing. Pointer users can also drag nodes and spline handles.`}
        onPointerDown={(event) => {
          const point = canvasPointer(event);
          if (!point) return;
          const isTouch = event.pointerType === 'touch';
          if (isTouch && (!event.isPrimary || touchGesture.current)) return;
          if (!isTouch) event.currentTarget.setPointerCapture(event.pointerId);
          const configNow = configRef.current;
          if (!activeRef.current) {
            syncRuntimeToAuthoredNotes(runtimeRef.current, configNow.notes);
          }
          // Target precisely the geometry just rendered, not a newer native
          // telemetry packet that may be between React's effect and repaint.
          const geometry = lastDrawnHitGeometryRef.current;
          if (!geometry || Math.abs(geometry.size - point.size) > 2) return;
          const target = chooseOrbitDragTarget(
            nearestNoteHit(geometry, point.x, point.y, selectedNoteIdRef.current, new Set(configNow.notes.map(note => note.id))),
            nearestHandleHit(geometry, point.x, point.y),
          );
          if (isTouch) {
            // Default touch gestures belong to page scrolling. An empty
            // contact must never create a node on down, move or cancellation.
            touchGesture.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY,
              moved: false, point, target, edit: touchEdit };
            if (touchEdit && target) {
              event.currentTarget.setPointerCapture(event.pointerId);
              dragStateRef.current = target;
              selectOrAdd(point, target);
            }
            return;
          }
          if (target) dragStateRef.current = target;
          selectOrAdd(point, target);
        }}
        onPointerMove={(event) => {
          if (event.pointerType === 'touch') {
            const gesture = touchGesture.current;
            if (!gesture || gesture.id !== event.pointerId) return;
            if (Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) > 8) gesture.moved = true;
            if (!gesture.edit || !gesture.target || !gesture.moved) return;
          }
          const dragState = dragStateRef.current;
          if (!dragState) return;
          const point = canvasPointer(event);
          if (!point) return;
          if (dragState.type === 'handle') {
            const configNow = configRef.current;
            const nativeRuntime = runtimeVisualStateRef.current;
            const normalized = clampNormalizedPoint(normalizedFromCanvas(point.x, point.y, point.size));
            const visualBaseAngle = activeRef.current && nativeRuntimeCoversNotes(nativeRuntime, configNow)
              ? nativeRuntime.baseAngle
              : configNow.spline.baseAngle;
            const basePoint = configNow.spline.spinEnabled
              ? rotateOrbitPoint(normalized, -visualBaseAngle)
              : normalized;
            const key = HANDLE_KEYS[dragState.index];
            const spline = {
              ...configNow.spline,
              [key]: basePoint,
            };
            configRef.current = {
              ...configNow,
              spline,
            };
            commitUpdateSpline({ [key]: basePoint } as Partial<OrbitSplineConfig>);
            drawStaticOrbit();
            return;
          }
          const configNow = configRef.current;
          const noteIndex = configNow.notes.findIndex((note) => note.id === dragState.id);
          if (noteIndex < 0) return;
          const rawPolar = cartesianToPolar(point.x, point.y, point.size);
          const polar = snapPolarForConfig(rawPolar.radiusNorm, rawPolar.angle, configNow);
          const authoredPhase = authoredPhaseForVisualPlacement(polar.angle, noteIndex, configNow);
          configRef.current = {
            ...configNow,
            notes: configNow.notes.map((note) => (
              note.id === dragState.id
                ? { ...note, radiusNorm: polar.radiusNorm, phase: authoredPhase }
                : note
            )),
          };
          const runtime = runtimeRef.current.get(dragState.id);
          if (runtime) {
            runtime.angle = authoredPhase;
            runtime.nativeAngle = undefined;
            runtime.flash = 0;
          } else {
            runtimeRef.current.set(dragState.id, { id: dragState.id, angle: authoredPhase, flash: 0 });
          }
          commitMoveNote({
            id: dragState.id,
            radiusNorm: polar.radiusNorm,
            phase: authoredPhase,
          });
          drawStaticOrbit();
        }}
        onPointerUp={(event) => {
          if (event.pointerType === 'touch') {
            const gesture = touchGesture.current;
            if (!gesture || gesture.id !== event.pointerId) return;
            touchGesture.current = null;
            const releasePoint = canvasPointer(event);
            if (!dragStateRef.current && !gesture.moved && releasePoint &&
                Math.abs(releasePoint.size - gesture.point.size) <= 2 &&
                Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) <= 8) {
              selectOrAdd(gesture.point, gesture.target);
            }
          }
          const dragState = dragStateRef.current;
          if (dragState?.type === 'note') {
            flushMoveNote();
          } else if (dragState?.type === 'handle') {
            flushUpdateSpline();
          }
          dragStateRef.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={(event) => {
          if (event.pointerType === 'touch' && touchGesture.current?.id !== event.pointerId) return;
          touchGesture.current = null;
          const dragState = dragStateRef.current;
          if (dragState?.type === 'note') {
            flushMoveNote();
          } else if (dragState?.type === 'handle') {
            flushUpdateSpline();
          }
          dragStateRef.current = null;
        }}
        onLostPointerCapture={(event) => {
          if (event.pointerType === 'touch' && touchGesture.current?.id !== event.pointerId) return;
          touchGesture.current = null;
          const dragState = dragStateRef.current;
          if (dragState?.type === 'note') {
            flushMoveNote();
          } else if (dragState?.type === 'handle') {
            flushUpdateSpline();
          }
          dragStateRef.current = null;
        }}
      />
      <button type="button" className="orbit-touch-mode"
        aria-label="Drag nodes on touch" aria-pressed={touchEdit}
        onClick={() => { if (!touchGesture.current) setTouchEdit(value => !value); }}>
        {touchEdit ? 'Scroll' : 'Drag nodes'}
      </button>
      <div className="orbit-canvas-meta">
        <span>{config.notes.length} nodes</span>
        <span>{config.spline.spinEnabled ? 'spin' : 'still'}</span>
      </div>
    </div>
  );
}

export default OrbitSequencerCanvas;
