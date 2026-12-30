import { creativeFlags, creativeFxFromSliderState } from '../../coreProductCreativeFx';
import { runtimeWalkConfigChanged, runtimeWalkConfigFromState } from '../../CoreProductHostRuntimeGuards';
import { coreProductSequencerClockRejoinMask, type CoreProductSequencerClockRejoinMask } from '../../CoreProductHostSequencerClock';
import type { CoreProductHostSequencerChain } from '../../CoreProductHostSequencerChain';
import type { CoreProductRuntime } from '../../coreProductRuntime';
import type { CoreProductSnapshot } from '../../coreProductSnapshot';
import type { SnapshotReloadReason } from '../../CoreProductRuntimeAdapter';
import { SYNTH_EUCLIDEAN_LANE_COUNT } from '../../sequencerLaneCounts';
import type { SynthSequenceVariationBank } from '../../../ui/sequencer/synthSequenceVariations';
import { CoreProductAssetNotReadyError, type CoreProductAssetRegistrar } from './CoreProductAssetRegistrar';
import type { CoreProductLeadPresetDataLoader } from './CoreProductLeadPresetDataLoader';
import type { CoreProductModulationRangeBridge } from './CoreProductModulationRangeBridge';
import { productSamplePlaybackTriggerCriticalChange } from './CoreProductSamplePlaybackChange';
import type { CoreProductPatchApplyReceipt, CoreProductStateApplyOptions } from './CoreProductStatePatchQueue';
import { CoreProductSynthSequenceVariationSynchronizer } from './CoreProductSynthSequenceVariationSynchronizer';

type HostStateApplyContext = {
  runtime: CoreProductRuntime;
  assetRegistrar: CoreProductAssetRegistrar;
  leadPresetDataLoader: CoreProductLeadPresetDataLoader;
  sequencerChain: CoreProductHostSequencerChain;
  modulationRangeBridge: CoreProductModulationRangeBridge;
  latestSliderState: () => Record<string, unknown> | null;
  setLatestSliderState: (state: Record<string, unknown>) => void;
  adapterState: () => Record<string, unknown>;
  setAdapterState: (state: Record<string, unknown>) => void;
  setLatestProductSnapshot: (snapshot: CoreProductSnapshot) => void;
  runtimeReady: () => boolean;
  running: () => boolean;
  replaceStoppedCreativeRenderer?: (flags:number)=>Promise<void>;
  start: (state: Record<string, unknown>) => Promise<void>;
  applyLatestSnapshotUpdate: (reason: SnapshotReloadReason, mask: CoreProductSequencerClockRejoinMask, options?: CoreProductStateApplyOptions) => Promise<CoreProductPatchApplyReceipt>;
  createLatestSnapshot: () => CoreProductSnapshot;
  publishStateIfHarmonyChanged: () => void;
};

/** Applies resolved host state and serializes the variation banks it targets. */
export class CoreProductHostStateApplyCoordinator {
  private readonly variations = new CoreProductSynthSequenceVariationSynchronizer(SYNTH_EUCLIDEAN_LANE_COUNT);
  private sequencerTransportStartInFlight = false;
  private readonly variationRuntime = () => this.context.runtimeReady() && this.context.running() && this.context.runtime.renderRunning ? this.context.runtime : null;

  constructor(private readonly context: HostStateApplyContext) {}

  setVariationTargetsFromState(state: Record<string, unknown>): void {
    this.variations.setTargetsFromState(state.synthSequenceVariationBanks, state);
  }

  moveAppliedVariations(order: readonly number[]): void {
    this.variations.moveApplied(order);
  }

  async commitDrumPrint(
    lane: number, destination: number, program: Uint8Array, currentSnapshot: () => CoreProductSnapshot | null,
  ): Promise<boolean> {
    // Match the synth printer when stopped. The next start loads the saved kit.
    const runtime = this.variationRuntime();
    if (!runtime) return !this.context.running();
    const before = currentSnapshot()?.drumLanes[lane]?.grooveProgram;
    if (before?.[0] !== 1 || before[1] !== program[1]) return false;
    const accepted = await runtime.commitDrumPrint(lane, destination, program);
    const snapshot = currentSnapshot();
    const current = snapshot?.drumLanes[lane];
    if (!accepted || !snapshot || !current || current.grooveProgram !== before) return false;
    // The receipt already installed these bytes. Do not send another 257
    // events when React publishes the accepted variation.
    const drumLanes = snapshot.drumLanes.slice();
    const stepCount = (program.length - 8) / 32;
    drumLanes[lane] = { ...current, grooveProgram: program, kitSteps: undefined,
      stepCount, fillCount: stepCount, rotation: 0, swing: 0, clockDivision: program[1]! };
    this.context.setLatestProductSnapshot({ ...snapshot, drumLanes });
    return true;
  }

  commitVariationBank(laneIndex: number, bank: SynthSequenceVariationBank | null): Promise<boolean> {
    return this.variations.commit(laneIndex, bank, this.variationRuntime, () => !this.context.running());
  }

  syncVariations(): Promise<void> {
    // A preloaded/suspended runtime cannot produce an audio-boundary receipt.
    // Keep the target pending until the lifecycle is actually running.
    return this.variations.sync(this.variationRuntime);
  }

  syncVariationsBeforeStart(isCurrent: () => boolean): Promise<void> {
    // The lifecycle has resumed the renderer and installed an acknowledged
    // stopped snapshot, but has not started the transport. Ordinary edits
    // and preload still use the stricter running-transport gate above.
    if (this.context.running()) return this.syncVariations();
    return this.variations.replayBeforeStart(() =>
      isCurrent() && this.context.runtimeReady() && !this.context.running() &&
      this.context.runtime.renderRunning ? this.context.runtime : null);
  }

  resetAppliedForRendererReplacement(): Promise<void> {return this.variations.resetAppliedForRendererReplacement();}

  replayVariations(): Promise<void> {
    return this.variations.replay(this.variationRuntime);
  }

  async apply(
    sliderState: Record<string, unknown>,
    fallbackReloadReason: SnapshotReloadReason,
    options?: CoreProductStateApplyOptions,
  ): Promise<CoreProductPatchApplyReceipt> {
    const host = this.context;
    const assertCurrent = () => {
      if (options?.isCurrent?.() === false) {
        throw Object.assign(new Error('Product state commit cancelled'), { name: 'AbortError' });
      }
    };
    assertCurrent();
    const previousSliderState = host.latestSliderState();
    // Validate before publishing state, registering assets or moving sequencer
    // parts. New mode selection is only permitted before renderer preparation.
    const nextCreativeFlags=creativeFlags(creativeFxFromSliderState(sliderState));
    const creativeRendererChanged=nextCreativeFlags!==creativeFlags(creativeFxFromSliderState(previousSliderState));
    if (nextCreativeFlags !== 0 || creativeFlags(creativeFxFromSliderState(previousSliderState)) !== 0) {
      // The mixed Journey renderer guard remains upstream. An intentional
      // stopped preset selection may replace the whole renderer; never hot-swap.
      if(nextCreativeFlags!==host.runtime.preparedCreativeFlags&&host.replaceStoppedCreativeRenderer){
        if(host.running())throw new Error('Stop audio before changing Creative FX renderer');
        await host.replaceStoppedCreativeRenderer(nextCreativeFlags);assertCurrent();
      }else host.runtime.configureCreativeFx(nextCreativeFlags);
    }
    const previousWalkConfig = runtimeWalkConfigFromState(previousSliderState);
    host.setLatestSliderState(sliderState);
    this.setVariationTargetsFromState(sliderState);
    const nextWalkConfig = runtimeWalkConfigFromState(host.latestSliderState());
    const sequencerClockRejoinMask = coreProductSequencerClockRejoinMask(previousSliderState, sliderState);
    host.setAdapterState(host.leadPresetDataLoader.syncPresetData(sliderState, host.adapterState()));
    // Only an explicit trigger-critical group start carrying a newly armed master
    // may use the legacy commit-start path. Authored armed state is not a Play
    // command: navigation, preset recall and stopped edits must stay stopped.
    const newlyArmed = (sliderState.drumEuclidMasterEnabled === true && previousSliderState?.drumEuclidMasterEnabled !== true) ||
      (sliderState.synthEuclideanMasterEnabled === true && previousSliderState?.synthEuclideanMasterEnabled !== true);
    if (!host.running() && !creativeRendererChanged && !this.sequencerTransportStartInFlight &&
        options?.sequencerTransportStartIntent === true && newlyArmed) {
      this.sequencerTransportStartInFlight = true;
      void host.start(sliderState)
        .catch((error) => {
          console.warn('Failed to start Product Core sequencer transport:', error);
        })
        .finally(() => {
          this.sequencerTransportStartInFlight = false;
        });
      return { applied: false, mode: 'deferred' };
    }
    const samplePlaybackCritical = host.running() &&
      productSamplePlaybackTriggerCriticalChange(previousSliderState, host.latestSliderState());
    host.assetRegistrar.updateRequiredAssetsForState();
    const shouldRefreshAssetsAndAck = host.runtimeReady() &&
      (host.assetRegistrar.hasMissingDefaultAssetsForState() || samplePlaybackCritical);
    let receipt: CoreProductPatchApplyReceipt;
    if (shouldRefreshAssetsAndAck) {
      const assetResult = await host.assetRegistrar.ensureDefaultAssetsForState();
      assertCurrent();
      if (assetResult.status === 'not-ready') throw new CoreProductAssetNotReadyError(assetResult);
      receipt = await host.applyLatestSnapshotUpdate('asset-reference-change', sequencerClockRejoinMask, {
        ...options,
        triggerCritical: true,
        forceFullSnapshot: samplePlaybackCritical,
      });
    } else if (options?.applyMode === 'event') {
      host.setLatestProductSnapshot(host.createLatestSnapshot());
      host.sequencerChain.update(host.latestSliderState(), host.adapterState(), host.sequencerChain.active(host.latestSliderState(), host.adapterState()));
      receipt = { applied: true, mode: 'event' };
    } else {
      receipt = await host.applyLatestSnapshotUpdate(fallbackReloadReason, sequencerClockRejoinMask, options);
    }
    assertCurrent();
    if (runtimeWalkConfigChanged(previousWalkConfig, nextWalkConfig)) host.modulationRangeBridge.flushRuntimeWalkRanges();
    await this.syncVariations();
    assertCurrent();
    host.publishStateIfHarmonyChanged();
    return receipt;
  }
}
