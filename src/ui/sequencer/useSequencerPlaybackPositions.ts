import { useEffect, useState } from 'react';
import type { ProductSequencerStepPositionCallback } from '../../audio/product/ProductEngineTypes';
import { euclideanLaneNumbers, type EuclideanSequencerKind } from '../../audio/sequencerLaneCounts';

type Positions = {
  playheads: number[];
  hitCounts: number[];
  candidateCounts: number[];
  arpUiPlayheads: number[];
  attackSteps: number[];
};

function idlePositions(kind: EuclideanSequencerKind): Positions {
  const zeros: number[] = euclideanLaneNumbers(kind).map(() => 0);
  const hidden: number[] = euclideanLaneNumbers(kind).map(() => -1);
  return { playheads: hidden, hitCounts: zeros, candidateCounts: zeros, arpUiPlayheads: zeros, attackSteps: hidden };
}

const idle = { synth: idlePositions('synth'), drum: idlePositions('drum') };

function retain(current: number[], incoming: number[]): number[] {
  if (current.length !== incoming.length) return incoming.slice();
  for (let i = 0; i < current.length; i++) {
    if (current[i] !== incoming[i]) return incoming.slice();
  }
  return current;
}

/** Publish a single coherent frame. Audio callbacks may reuse or mutate their arrays. */
export function useSequencerPlaybackPositions(
  kind: EuclideanSequencerKind,
  register: (callback: ProductSequencerStepPositionCallback | null) => void,
  running: boolean,
): Positions {
  const stopped = idle[kind];
  const [positions, setPositions] = useState(stopped);
  useEffect(() => {
    if (!running) {
      setPositions(stopped);
      return;
    }
    let pending = stopped;
    let frame: number | null = null;
    register((steps, hits, arp = stopped.arpUiPlayheads, candidates = hits, attacks = stopped.attackSteps) => {
      if (document.visibilityState !== 'visible') return;
      const playheads = retain(pending.playheads, steps);
      const hitCounts = retain(pending.hitCounts, hits);
      const candidateCounts = candidates === hits ? hitCounts : retain(pending.candidateCounts, candidates);
      const arpUiPlayheads = retain(pending.arpUiPlayheads, arp);
      const attackSteps = retain(pending.attackSteps, attacks);
      if (playheads === pending.playheads && hitCounts === pending.hitCounts &&
          candidateCounts === pending.candidateCounts && arpUiPlayheads === pending.arpUiPlayheads &&
          attackSteps === pending.attackSteps) return;
      pending = { playheads, hitCounts, candidateCounts, arpUiPlayheads, attackSteps };
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        setPositions(pending);
      });
    });
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      register(null);
    };
  }, [register, running, stopped]);
  return running ? positions : stopped;
}
