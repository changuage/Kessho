import { soundingChordName } from '../../audio/harmony/chord';
import type { HarmonyProjection } from '../../audio/harmony/harmonyProjection';
import type { ResolvedHarmonyFrame } from '../../audio/CoreProductHarmonyControl';
import type { TonalContextDisplay } from '../../audio/harmony/tonalContextAnalysis';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

function noteName(value: number): string {
  return NOTE_NAMES[((Math.round(value) % 12) + 12) % 12] ?? 'C';
}

function frameLabel(frame: ResolvedHarmonyFrame): string {
  const quality = frame.quality === 'auto' ? 'Auto' : frame.quality;
  return `${noteName(frame.rootMidi)} ${quality}`;
}

function sourceLabel(source: HarmonyProjection['underlyingFrame']['activeSource']): string {
  if (source === 'manualControl') return 'Manual';
  if (source === 'presetMorph') return 'Morph';
  if (source === 'baseline') return 'Auto Harmony';
  return source ? source.charAt(0).toUpperCase() + source.slice(1) : 'Harmony';
}

function trackLabel(projection: HarmonyProjection): string {
  return `${sourceLabel(projection.underlyingFrame.activeSource)} · ${frameLabel(projection.underlyingFrame)}`;
}

export interface HarmonyWorkspaceHeaderProps {
  projection: HarmonyProjection;
  chord?: string;
  tonalContext?: TonalContextDisplay | null;
  adoption?: {
    targetLabel: string | null;
    mode: 'playing' | 'preview' | null;
    active: boolean;
    onAdopt: () => void;
    onCancel: () => void;
    disabled?: boolean;
  };
}

export interface HarmonyWorkspaceHeaderModel {
  home: string;
  track: string;
  effective: string;
  position: string;
  scope: string;
  tonal?: { engine: string; context: string; mode: 'playing' | 'preview' };
  adoption?: { target: string; mode: 'playing' | 'preview'; active: boolean };
}

function tonalLabel(context: TonalContextDisplay): { engine: string; context: string; mode: 'playing' | 'preview' } {
  const engine = `${noteName(context.engine.rootPitchClass)} · ${context.engine.scaleName ?? `Scale ${context.engine.scaleId}`}`;
  const preview = context.preview?.top ? context.preview : null;
  const selected = preview ?? context.playing;
  const mode = preview ? 'preview' : 'playing';
  const candidate = selected.top;
  return {
    engine,
    mode,
    context: candidate
      ? `${noteName(candidate.rootPitchClass)} ${candidate.scaleName} · ${Math.round(candidate.confidence * 100)}%`
      : 'Insufficient evidence',
  };
}

export function deriveHarmonyWorkspaceHeader(projection: HarmonyProjection, tonalContext?: TonalContextDisplay | null, adoption?: HarmonyWorkspaceHeaderProps['adoption'], chord?: string): HarmonyWorkspaceHeaderModel {
  const position = projection.position.eventIndex >= 0
    ? `${projection.position.eventIndex + 1}/${Math.max(1, projection.progression.length)} · bar ${projection.position.barInEvent + 1}`
    : '—';
  return {
    home: `${noteName(projection.engine.homeRootNote)} · ${projection.engine.homeScaleName}`,
    track: trackLabel(projection),
    effective: chord ?? (projection.liveLayer?.destination
      ? soundingChordName(projection.liveLayer.destination, projection.activeFrame.rootMidi, projection.engine.scaleId)
      : frameLabel(projection.activeFrame)),
    position,
    scope: projection.owner === 'journey' ? 'Journey' : projection.liveLayer ? 'Brain' : 'Engine',
    ...(tonalContext ? { tonal: tonalLabel(tonalContext) } : {}),
    ...(adoption?.targetLabel && adoption.mode ? { adoption: { target: adoption.targetLabel, mode: adoption.mode, active: adoption.active } } : {}),
  };
}

export function HarmonyWorkspaceHeader({ projection, chord, tonalContext = null, adoption }: HarmonyWorkspaceHeaderProps) {
  const header = deriveHarmonyWorkspaceHeader(projection, tonalContext, adoption, chord);
  return (
    <header className="harmony-workspace-header">
      <details className="harmony-evidence">
        <summary className="harmony-workspace-context" aria-label="Harmony context" title="Show harmony details">
          <strong>Harmony</strong>
          <span>{noteName(projection.activeFrame.rootMidi)} {projection.engine.scaleName}</span>
          <span>{projection.liveLayer?.latched ? 'Latched' : header.scope}</span>
        </summary>
        <div>{header.effective} · Home {header.home}</div>
        <div>{header.position}</div>
        <div>Track {header.track}</div>
        {header.tonal && <div aria-label="Tonal context">{header.tonal.mode === 'preview' ? 'Preview' : 'Playing'} {header.tonal.context}</div>}
      {adoption?.targetLabel && adoption.mode && <div className="harmony-workspace-adoption" role="status">
        <span>{adoption.active ? `Adopting ${adoption.targetLabel} at Harmony boundaries` : `Advisory ${adoption.mode}: ${adoption.targetLabel}`}</span>
        <button type="button" onClick={adoption.active ? adoption.onCancel : adoption.onAdopt} disabled={adoption.disabled}>{adoption.active ? 'Cancel' : 'Adopt'}</button>
      </div>}
      </details>
    </header>
  );
}
