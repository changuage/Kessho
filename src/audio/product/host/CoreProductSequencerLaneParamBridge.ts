import {
  createCoreProductSequencerLaneParamEvent,
  type CoreProductEvent,
} from '../../coreProductEvents';
import type { SequencerKind } from '../../CoreProductHostSequencerAdapter';

export function patchCoreProductSequencerLaneAdapterParam(
  adapterState: Record<string, unknown>,
  sequencer: SequencerKind,
  laneIndex: number,
  suffix: 'ClockDivision' | 'Swing',
  value: number,
): Record<string, unknown> {
  if (laneIndex < 0 || laneIndex >= 16) return adapterState;
  const prefix = sequencer === 'synth' ? 'synthEuclid' : 'drumEuclid';
  return { ...adapterState, [`${prefix}${laneIndex + 1}${suffix}`]: value };
}

export function applyCoreProductSequencerLaneParamSet(options: {
  adapterState: Record<string, unknown>;
  sequencer: SequencerKind;
  suffix: 'ClockDivision' | 'Swing';
  values: unknown[];
  paramId: number;
  mapValue: (value: unknown) => number;
  runtimeReady: boolean;
  post: (event: CoreProductEvent) => void;
}): Record<string, unknown> {
  const prefix = options.sequencer === 'synth' ? 'synthEuclid' : 'drumEuclid';
  const patch: Record<string, unknown> = {};
  for (let index = 0; index < Math.min(options.values.length, 16); index += 1) {
    const value = options.mapValue(options.values[index]);
    patch[`${prefix}${index + 1}${options.suffix}`] = value;
    if (options.runtimeReady) {
      options.post(createCoreProductSequencerLaneParamEvent(options.sequencer, index, options.paramId, value));
    }
  }
  return { ...options.adapterState, ...patch };
}
