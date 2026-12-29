import React, { createContext, useContext, useLayoutEffect, useMemo } from 'react';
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
    session.pending.current = null;
    if (target && intended.partId === target.partId && intended.variation === target.variation &&
      intended.cells.length === cells.length && intended.cells.every((cell, i) => cell === cells[i])) place(chord);
  }, [session, target, cells, place]);
}
