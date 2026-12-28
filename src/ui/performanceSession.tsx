import React, { createContext, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import type { Chord } from '../audio/harmony/chord';
import type { NotesCell, SynthSequenceVariationId } from './sequencer/synthSequenceVariations';

type Workspace = 'global' | 'synth' | 'drums';
type PartCursor = { index: number };
type NotesTarget = { partId: number; variation: SynthSequenceVariationId; cells: readonly number[] };
type Visit = { page: Workspace; placement?: { target: NotesTarget; chord: Chord } };
type SynthCursor = PartCursor & {
  // The initial zero is only a placeholder until the Synth editor has really chosen a part.
  visited?: boolean;
  target?: NotesTarget;
  selections?: number[][];
  variations?: SynthSequenceVariationId[];
  clipboard?: NotesCell | null;
  undo?: Map<string, NotesCell[][]>;
};
type HarmonyCursor = { event?: number; drawer?: 'Arrange' | 'Voicing' | 'Generate' | null };
interface Session {
  synth: SynthCursor;
  drums: PartCursor;
  global: HarmonyCursor;
  pending: React.MutableRefObject<Visit | null>;
  open: (workspace: Workspace) => void;
}

export const TakeStatusContext = createContext<string | null>(null);
const PerformanceContext = createContext<Session | null>(null);
export const usePerformanceSession = () => useContext(PerformanceContext);

// Only editing cursors survive page unmounts. Presets and playback remain
// authoritative for the actual music, including the sounding variation.
export function PerformanceSession({ children, page, open, synthVersion, drumVersion }: {
  children: React.ReactNode;
  page: string;
  open: Session['open'];
  synthVersion: number;
  drumVersion: number;
}) {
  const pending = useMemo<Session['pending']>(() => ({ current: null }), [synthVersion]);
  // Abandon an interrupted lazy navigation, including a jump via the main tabs.
  useLayoutEffect(() => {
    if (pending.current?.page !== page) pending.current = null;
  }, [page, pending]);
  const synth = useMemo<SynthCursor>(() => ({ index: 0 }), [synthVersion]);
  const drums = useMemo<PartCursor>(() => ({ index: 0 }), [drumVersion]);
  const global = useMemo<HarmonyCursor>(() => ({}), [synthVersion]);
  const value = useMemo(() => ({ synth, drums, global, pending, open }), [synth, drums, global, pending, open]);
  return <PerformanceContext.Provider value={value}>{children}</PerformanceContext.Provider>;
}

// Hand off a copy only when the musician explicitly chose Place. Consume it
// once, in the destination editor, so the existing edit and Undo paths apply.
export function useSynthChordTarget(
  partId: number | undefined, variation: SynthSequenceVariationId, cells: readonly number[],
  place: (chord: Chord) => void,
) {
  const session = usePerformanceSession();
  const target = useMemo(() => partId && cells.length ? { partId, variation, cells } : undefined,
    [partId, variation, cells]);
  useLayoutEffect(() => {
    if (!session) return;
    session.synth.target = target;
    const visit = session.pending.current;
    if (visit?.page !== 'synth' || !visit.placement) return;
    const { target: intended, chord } = visit.placement;
    delete visit.placement;
    if (target && intended.partId === target.partId && intended.variation === target.variation &&
      intended.cells.length === cells.length && intended.cells.every((cell, i) => cell === cells[i])) place(chord);
  }, [session, target, cells, place]);
}

const destinations = [['global', 'Harmony'], ['synth', 'Synth'], ['drums', 'Drums']] as const;

export function PerformanceSwitch({ page, part, chord }: {
  page: Workspace;
  part?: number;
  chord?: string;
}) {
  const session = usePerformanceSession();
  const takeStatus = useContext(TakeStatusContext);
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!session) return;
    if (page !== 'global' && part !== undefined) session[page].index = part;
    if (session.pending.current?.page !== page) return;
    // The destination may be lazy loaded. Focus only after its panel mounts.
    const frame = requestAnimationFrame(() => {
      const node = bar.current;
      if (!node || session.pending.current?.page !== page) return;
      session.pending.current = null;
      node.querySelector<HTMLButtonElement>('[aria-current]')?.focus({ preventScroll: true });
      const target = page === 'synth' && (
        node.parentElement?.querySelector('.take-panel') ?? node.parentElement?.querySelector('.notes-lane:has(.notes-editor)')
      );
      (target || node).scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [session, page, part]);
  if (!session) return null;
  return (
    <nav ref={bar} className="performance-switch" aria-label="Harmony and sequencers">
      {destinations.map(([id, label]) => {
        const current = page === id;
        const detail = id === 'global' ? chord : (current ? part ?? 0 : session[id].index) + 1;
        return (
          <button key={id} type="button" aria-label={label} data-take={id === 'synth' ? takeStatus ?? undefined : undefined}
            aria-description={id === 'synth' ? takeStatus ?? undefined : undefined}
            aria-current={current ? 'page' : undefined}
            onClick={() => {
              if (current) { bar.current?.parentElement?.scrollIntoView({ block: 'start' }); return; }
              session.pending.current = { page: id };
              session.open(id);
            }}>
            {label}{detail != null && <span>{detail}</span>}
          </button>
        );
      })}
    </nav>
  );
}
