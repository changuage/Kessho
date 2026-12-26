import { euclideanLaneCount } from '../../sequencerLaneCounts';
import {
  CORE_PRODUCT_EVOLVE_FLAGS,
  createCoreProductSequencerLaneParamEvent,
  type CoreProductEvent,
} from '../../coreProductEvents';
import type { CoreProductSnapshot } from '../../coreProductSnapshot';
import type { CoreProductTelemetrySnapshot } from '../../coreProductTelemetry';
import type { SequencerKind } from '../../CoreProductHostSequencerAdapter';
import {
  normalizeEvolveConfigs,
  type NormalizedSequencerEvolveConfig,
} from '../../CoreProductHostSequencerEvolveConfig';
import { coreProductSequencerEvolveRngSeed } from '../../CoreProductHostSequencerEvolveRng';
import { KESSHO_PRODUCT_PARAM_IDS } from '../../generated/kesshoProductParams';
import { nativeEvolveFlagsForEvolveConfig } from './CoreProductSequencerNativeEvolveFlags';

export type CoreProductSequencerEvolveRuntimeBridgeOptions = {
  adapterState: () => Record<string, unknown>;
  latestSliderState: () => Record<string, unknown> | null;
  latestProductSnapshot: () => CoreProductSnapshot | null;
  latestTelemetry: () => CoreProductTelemetrySnapshot | null;
  runtimeReady: () => boolean;
  postWithHomeCapture: (event: CoreProductEvent) => void;
};

function disabledConfig(): NormalizedSequencerEvolveConfig {
  return { enabled: false, evolution: 0, everyBars: 4, writeOffset: 'auto', mutationMode: 'biased', methods: {} };
}

function nativeWriteOffset(config: NormalizedSequencerEvolveConfig): number {
  return config.writeOffset === 'auto' ? -1 : Math.max(0, Math.round(config.writeOffset));
}

export class CoreProductSequencerEvolveRuntimeBridge {
  private readonly lastConfigKeys: Record<SequencerKind, string[]> = { synth: [], drum: [] };

  constructor(private readonly options: CoreProductSequencerEvolveRuntimeBridgeOptions) {}

  reset(): void {
    this.lastConfigKeys.synth = [];
    this.lastConfigKeys.drum = [];
  }

  tick(hostTelemetry: CoreProductTelemetrySnapshot): void {
    this.syncAll(hostTelemetry);
  }

  moveSynthParts(order: readonly number[]): void {
    this.lastConfigKeys.synth = order.map(from => this.lastConfigKeys.synth[from] ?? '');
  }

  private seed(telemetry: CoreProductTelemetrySnapshot | null): number {
    const fallback = this.options.latestProductSnapshot()?.rng.seed ?? 1;
    return coreProductSequencerEvolveRngSeed(this.options.latestSliderState(),
      telemetry ?? ({ rngSeed: fallback } as CoreProductTelemetrySnapshot), fallback) >>> 0;
  }

  private configs(sequencer: SequencerKind) {
    const key = sequencer === 'synth' ? 'synthEuclidEvolveConfigs' : 'drumEuclidEvolveConfigs';
    return normalizeEvolveConfigs(this.options.adapterState()[key], sequencer);
  }

  syncAll(telemetry: CoreProductTelemetrySnapshot | null = this.options.latestTelemetry()): void {
    if (!this.options.runtimeReady()) return;
    const seed = this.seed(telemetry);
    for (const sequencer of ['synth', 'drum'] as const) {
      const configs = this.configs(sequencer);
      for (let laneIndex = 0; laneIndex < euclideanLaneCount(sequencer); laneIndex += 1) {
        this.postConfig(sequencer, laneIndex, configs[laneIndex] ?? disabledConfig(), seed);
      }
    }
  }

  syncLane(
    sequencer: SequencerKind,
    laneIndex: number,
    telemetry: CoreProductTelemetrySnapshot | null = this.options.latestTelemetry(),
  ): void {
    if (!this.options.runtimeReady() || laneIndex < 0 || laneIndex >= euclideanLaneCount(sequencer)) return;
    this.postConfig(sequencer, laneIndex, this.configs(sequencer)[laneIndex] ?? disabledConfig(), this.seed(telemetry));
  }

  private postConfig(sequencer: SequencerKind, laneIndex: number, config: NormalizedSequencerEvolveConfig, seed: number) {
    const nativeFlags = nativeEvolveFlagsForEvolveConfig(config, sequencer);
    const enabled = config.enabled && config.evolution > 0 && nativeFlags !== 0;
    const flags = enabled
      ? nativeFlags + CORE_PRODUCT_EVOLVE_FLAGS.modeParity + CORE_PRODUCT_EVOLVE_FLAGS.rngStream
      : 0;
    const key = `${seed}/${flags}/${config.evolution}/${config.everyBars}/${nativeWriteOffset(config)}`;
    if (this.lastConfigKeys[sequencer][laneIndex] === key) return;
    this.lastConfigKeys[sequencer][laneIndex] = key;

    this.options.postWithHomeCapture(createCoreProductSequencerLaneParamEvent(
      sequencer,
      laneIndex,
      KESSHO_PRODUCT_PARAM_IDS.SequencerEvolveRuntimeSeedLow,
      seed & 0xffff,
    ));
    this.options.postWithHomeCapture(createCoreProductSequencerLaneParamEvent(
      sequencer,
      laneIndex,
      KESSHO_PRODUCT_PARAM_IDS.SequencerEvolveRuntimeSeedHigh,
      seed >>> 16,
    ));
    this.options.postWithHomeCapture({
      ...createCoreProductSequencerLaneParamEvent(
        sequencer,
        laneIndex,
        KESSHO_PRODUCT_PARAM_IDS.SequencerEvolveRuntimeConfig,
        enabled ? 1 : 0,
        flags,
      ),
      value2: config.evolution,
      value3: Math.max(1, Math.round(config.everyBars)),
      value4: nativeWriteOffset(config),
    });
  }
}
