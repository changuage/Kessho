import assert from 'node:assert/strict';
import test from 'node:test';

import { migrateLegacyNatureSlotState, migrateLegacyWavesPreset } from './natureSlots';
import { getCoreProductSoundscapeAssetDescriptorsForState } from './coreProductAssets';
import { coreProductStateUsesSoundscape } from './product/host/CoreProductAssetReadiness';
import {
  SOUNDSCAPE_TEXTURE_PARAM_START,
  SOUNDSCAPE_TEXTURE_PARAM_STRIDE,
  SOUNDSCAPE_WATER_LAYER_MASK_PARAM,
  SOUNDSCAPE_WATER_LAYER_PARAM_START,
  exactSoundscapesModuleParamsFromState,
  soundscapeSnapshotPayloadFromState,
} from './coreProductSoundscapesSnapshot';

test('legacy Waves and Nature textures migrate to stable Nature slots', () => {
  const migrated = migrateLegacyNatureSlotState({
    oceanSampleEnabled: true,
    oceanSampleLevel: 0.72,
    oceanSliceDuration: 19,
    oceanFilterType: 'highpass',
    oceanFilterCutoff: 2400,
    birdsEnabled: true,
    birdsLevel: 0.5,
    natureLevel: 0.8,
  });

  assert.equal(migrated.natureMasterEnabled, true);
  assert.equal(migrated.nature1Enabled, true);
  assert.equal(migrated.nature1SampleId, 'ghetary-waves');
  assert.equal(migrated.nature1Level, 0.72);
  assert.equal(migrated.nature1FilterType, 'highpass');
  assert.equal(migrated.nature2Enabled, true);
  assert.equal(migrated.nature2Level, 0.4);
});

test('Waves-only presets use one Nature slot, their original level and their own sends', () => {
  const box = {
    state: {
      oceanSampleEnabled: true, oceanSampleLevel: 0.23, natureLevel: 0.4,
      oceanFilterType: 'highpass', oceanFilterCutoff: 320,
      oceanReverbSend: 0.2, natureReverbSend: 0.18,
      oceanDelayASend: 0.3, oceanDelayBSend: 0.4, granularWavesSend: 0.5,
      degradeWavesSend: 0.6, spectralFreezeWavesSend: 0.7, dynamicsWavesBus: 2,
    } as Record<string, unknown>,
    dualRanges: { oceanSampleLevel: { min: 0.1, max: 0.27 } } as Record<string, unknown>,
    sliderModes: { oceanSampleLevel: 'walk' } as Record<string, unknown>,
    dualSliderConfigs: { oceanFilterCutoff: { source: 'b', range: [100, 440] } } as Record<string, unknown>,
  };
  assert.equal(migrateLegacyWavesPreset(box), true);
  assert.equal(box.state.natureMasterEnabled, true);
  assert.equal(box.state.natureLevel, 1);
  assert.equal(box.state.nature1SampleId, 'ghetary-waves');
  assert.equal(box.state.nature1FilterType, 'highpass');
  assert.equal(box.state.dynamicsNatureBus, 2);
  assert.deepEqual(box.dualRanges, { nature1Level: { min: 0.1, max: 0.27 } });
  assert.deepEqual(box.sliderModes, { nature1Level: 'walk' });
  assert.deepEqual(box.dualSliderConfigs, { nature1FilterCutoff: { source: 'b', range: [100, 440] } });
  assert.equal('oceanSampleEnabled' in box.state, false);
  assert.equal('oceanReverbSend' in box.state, false);
  const routes = soundscapeSnapshotPayloadFromState(box.state);
  assert.deepEqual(routes.textureParams.slice(0, 6), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(routes.textureParams.slice(18, 24), [0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
  assert.equal(routes.textureParams[SOUNDSCAPE_TEXTURE_PARAM_START + 7], 0.23);
  assert.equal(migrateLegacyWavesPreset(box), false, 'repeat reads must not apply the legacy conversion again');
});

test('a mixed old Waves and birds preset keeps its shared sends and original dry levels', () => {
  const state: Record<string, unknown> = {
    oceanSampleEnabled: true, oceanSampleLevel: 0.23, oceanReverbSend: 0.2,
    birdsEnabled: true, birdsLevel: 0.59, natureLevel: 0.93, natureReverbSend: 0.18,
  };
  const dualRanges: Record<string, unknown> = {
    oceanSampleLevel: { min: 0, max: 0.28 },
    birdsLevel: { min: 0, max: 0.64 },
    natureLevel: { min: 0, max: 0.68 },
  };
  const sliderModes: Record<string, unknown> = {
    oceanSampleLevel: 'walk', birdsLevel: 'walk', natureLevel: 'walk',
  };
  const dualSliderConfigs: Record<string, unknown> = {
    birdsLevel: { source: 'a', range: [0, 0.64] },
    natureLevel: { source: 'a', range: [0, 0.68] },
  };
  assert.equal(migrateLegacyWavesPreset({ state, dualRanges, sliderModes, dualSliderConfigs }), true);
  assert.deepEqual(dualRanges, {
    nature1Level: { min: 0, max: 0.28 }, nature2Level: { min: 0, max: 0.64 * 0.93 },
  });
  assert.deepEqual(sliderModes, { nature1Level: 'walk', nature2Level: 'walk' });
  assert.deepEqual(dualSliderConfigs, {
    nature2Level: { source: 'a', range: [0, 0.64 * 0.93] },
  });
  assert.equal(state.natureLevel, 1);
  assert.equal(state.nature1Enabled, true);
  assert.equal(state.nature2Enabled, true);
  const payload = soundscapeSnapshotPayloadFromState(state).textureParams;
  assert.equal(payload[SOUNDSCAPE_TEXTURE_PARAM_START + 7], 0.23);
  assert.equal(payload[SOUNDSCAPE_TEXTURE_PARAM_START + SOUNDSCAPE_TEXTURE_PARAM_STRIDE + 7], 0.59 * 0.93);
  assert.equal(payload[18], 0.18, 'the Waves send cannot overwrite the other samples’ mix');
});

test('already migrated presets retain canonical Nature gain, sends and metadata', () => {
  const state: Record<string, unknown> = {
    natureMasterEnabled: true, natureLevel: 0, nature1Enabled: true,
    nature1SampleId: 'ghetary-waves', nature1Level: 0.23, natureReverbSend: 0.18,
    oceanSampleEnabled: true, oceanSampleLevel: 0.99, oceanReverbSend: 0.97,
  };
  const dualRanges: Record<string, unknown> = {
    nature1Level: { min: 0, max: 0.33 },
    oceanSampleLevel: { min: 0, max: 0.25 },
  };
  assert.equal(migrateLegacyWavesPreset({ state, dualRanges }), true);
  assert.equal(state.nature1Level, 0.23);
  assert.equal(state.natureLevel, 0);
  assert.equal(state.natureReverbSend, 0.18);
  assert.deepEqual(dualRanges, { nature1Level: { min: 0, max: 0.33 } });
  const held = soundscapeSnapshotPayloadFromState(state).textureParams;
  assert.equal(held[SOUNDSCAPE_TEXTURE_PARAM_START + 7], 0, 'old Wave enable cannot bypass a muted Nature fader');
  const raised = soundscapeSnapshotPayloadFromState({ ...state, natureLevel: 0.5 }).textureParams;
  assert.equal(raised[SOUNDSCAPE_TEXTURE_PARAM_START + 7], 0.115);
  assert.equal(raised[18], 0.18);
});

test('canonical slots allow duplicate selections and serialize identity independently', () => {
  const state = {
    natureMasterEnabled: true,
    natureLevel: 0.5,
    nature1Enabled: true,
    nature1SampleId: 'birds-alps',
    nature1Level: 0.3,
    nature1SliceDuration: 12,
    nature1SliceDensity: 0.2,
    nature1FilterType: 'bandpass',
    nature1FilterCutoff: 1800,
    nature1FilterResonance: 0.4,
    nature2Enabled: true,
    nature2SampleId: 'birds-alps',
    nature2Level: 0.7,
    nature2SliceDuration: 17,
    nature2SliceDensity: 0.8,
    nature2FilterType: 'notch',
    nature2FilterCutoff: 4200,
    nature2FilterResonance: 0.2,
  };
  const payload = soundscapeSnapshotPayloadFromState(state);
  const slot1 = SOUNDSCAPE_TEXTURE_PARAM_START;
  const slot2 = slot1 + SOUNDSCAPE_TEXTURE_PARAM_STRIDE;

  assert.equal(payload.enabled, true);
  assert.equal(payload.textureParams[slot1 + 5], 7102);
  assert.equal(payload.textureParams[slot2 + 5], 7102);
  assert.equal(payload.textureParams[slot1 + 7], 0.15);
  assert.equal(payload.textureParams[slot2 + 7], 0.35);
  assert.equal(payload.textureParams[slot1 + 8], 1);
  assert.equal(payload.textureParams[slot2 + 8], 3);
  assert.equal(payload.textureParams[slot1 + 2], 5);
});

test('aggregate module gates are independent from configured child state', () => {
  const params = exactSoundscapesModuleParamsFromState({
    insectsMasterEnabled: false,
    insectsEnabled: true,
    insectsLevel: 0.6,
  });
  assert.equal(params[61], 1, 'child remains configured for the fade lifecycle');
  assert.equal(params[102], 0, 'aggregate gate is off');
});

test('Water layer snapshot carries a compact enable mask without clobbering raw levels', () => {
  const params = exactSoundscapesModuleParamsFromState({
    waterLayerHardDrops: 0.4,
    waterLayerWaterDrops: 0.5,
    waterLayerTurbulence: 0.6,
    waterLayerBubbling: 0.7,
    waterLayerSurf: 0.8,
    waterLayerChannels: 0.9,
    waterLayerHardDropsEnabled: false,
    waterLayerWaterDropsEnabled: true,
    waterLayerTurbulenceEnabled: false,
    waterLayerBubblingEnabled: true,
    waterLayerSurfEnabled: false,
    waterLayerChannelsEnabled: true,
  });

  assert.equal(params[SOUNDSCAPE_WATER_LAYER_MASK_PARAM], 42);
  assert.deepEqual(
    params.slice(SOUNDSCAPE_WATER_LAYER_PARAM_START, SOUNDSCAPE_WATER_LAYER_PARAM_START + 6),
    [0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
  );
});

test('Water layer mask falls back to legacy level presence when booleans are absent', () => {
  const params = exactSoundscapesModuleParamsFromState({
    waterLayerHardDrops: 0.00001,
    waterLayerWaterDrops: 0.2,
    waterLayerTurbulence: 0,
    waterLayerBubbling: 0.0002,
    waterLayerSurf: 0,
    waterLayerChannels: 0.3,
  });
  assert.equal(params[SOUNDSCAPE_WATER_LAYER_MASK_PARAM], 42);
});

test('disabled Water child flags stop Water module activation while retaining levels', () => {
  const params = exactSoundscapesModuleParamsFromState({
    waterLayerHardDrops: 0.4,
    waterLayerWaterDrops: 0.5,
    waterLayerTurbulence: 0.6,
    waterLayerBubbling: 0.7,
    waterLayerSurf: 0.8,
    waterLayerChannels: 0.9,
    waterLayerHardDropsEnabled: false,
    waterLayerWaterDropsEnabled: false,
    waterLayerTurbulenceEnabled: false,
    waterLayerBubblingEnabled: false,
    waterLayerSurfEnabled: false,
    waterLayerChannelsEnabled: false,
  });
  assert.equal(params[0], 0);
  assert.equal(params[SOUNDSCAPE_WATER_LAYER_MASK_PARAM], 0);
  assert.equal(params[SOUNDSCAPE_WATER_LAYER_PARAM_START], 0.4);
});

test('canonical Nature activation participates in soundscape asset readiness', () => {
  assert.equal(coreProductStateUsesSoundscape({ nature2Enabled: true }), true);
  assert.equal(coreProductStateUsesSoundscape({ natureMasterEnabled: true }), false);
  assert.equal(coreProductStateUsesSoundscape({ nature2Enabled: false }), false);
});

test('only enabled Nature slots request playback assets', () => {
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { origin: 'http://localhost' } },
  });
  try {
    const descriptors = getCoreProductSoundscapeAssetDescriptorsForState({
      nature1Enabled: false,
      nature1SampleId: 'ghetary-waves',
      nature2Enabled: true,
      nature2SampleId: 'birds-fujian',
      nature3Enabled: false,
      nature3SampleId: 'birds-alps',
      nature4Enabled: false,
      nature4SampleId: 'frogs-fujian',
    });
    assert.deepEqual(descriptors.map((descriptor) => descriptor.assetId), [7105]);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
  }
});

test('legacy soundscape enables still request playback assets', () => {
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { origin: 'http://localhost' } },
  });
  try {
    const descriptors = getCoreProductSoundscapeAssetDescriptorsForState({
      oceanSampleEnabled: true,
      oceanSampleLevel: 0.23,
      birdsEnabled: true,
      birdsLevel: 0.41,
    });
    assert.deepEqual(
      descriptors.map((descriptor) => [descriptor.assetId, descriptor.level]),
      [[7101, 0.23], [7102, 0.41]],
    );
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
  }
});
