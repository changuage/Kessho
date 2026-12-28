import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadGranularFactory } from '../src/presets/factoryPresets.ts';
import { resolveFormPreset } from '../src/ui/creativeFx/formPresets.ts';
import { getVersionData, applyCascade } from '../src/presets/codec.ts';
import { decodeCurrentPresetEntry } from '../src/presets/currentPresetSchema.ts';
import { DEFAULT_STATE } from '../src/ui/state.ts';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../src/audio/coreProductSnapshot.ts';
import {
  calibratedCharacter,
  createForm,
  encodeCreativeFx,
  creativeFlags,
  holdCharacter,
} from '../src/audio/coreProductCreativeFx.ts';

const module = await WebAssembly.compile(readFileSync('public/worklets/kessho_core.wasm'));
const { exports: api } = await WebAssembly.instantiate(module, {
  env: {
    emscripten_notify_memory_growth() {},
    abort() {
      throw new Error('WASM abort');
    },
  },
  wasi_snapshot_preview1: {
    fd_write: () => 0,
    fd_seek: () => 0,
    fd_close: () => 0,
    proc_exit() {},
    environ_get: () => 0,
    environ_sizes_get: () => 0,
    clock_time_get: () => 0,
  },
});

const frames = 128;
const left = api.malloc(4 * frames),
  right = api.malloc(4 * frames),
  event = api.malloc(40);
function copy(bytes) {
  const ptr = api.malloc(bytes.byteLength);
  new Uint8Array(api.memory.buffer, ptr, bytes.byteLength).set(new Uint8Array(bytes));
  return ptr;
}

// The product graph skips silent blocks. The first hit must use the authored
// voice even if no live crossfade advanced between the snapshot and trigger.
assert.equal(api.kessho_product_get_creative_fx_version(), 5);
for (const id of [6, 9, 13, 14, 15, 16, 17]) {
  const snapshot = createCoreProductSnapshot({
    ...DEFAULT_STATE,
    drumEnabled: true,
    drumReverbSend: 1,
    reverbEnabled: true,
    reverbLevel: 1,
    granularFormV1: createForm(),
    reverbCharacterV1: holdCharacter(calibratedCharacter(id), 'width', 0),
  });
  const scene = encodeCoreProductSnapshot(snapshot),
    fx = encodeCreativeFx(snapshot.creativeFx);
  const engine = api.kessho_product_create(48000, frames, creativeFlags(snapshot.creativeFx));
  assert.ok(engine);
  const scenePtr = copy(scene),
    fxPtr = copy(fx);
  try {
    assert.equal(
      api.kessho_product_load_snapshot_with_creative_fx_v1(
        engine,
        scenePtr,
        scene.byteLength,
        fxPtr,
        fx.byteLength,
      ),
      1,
    );
    assert.equal(api.kessho_product_set_graph_taps_enabled(engine, 1), 1);
    for (let i = 0; i < 10; i++) api.kessho_product_render(engine, left, right, frames);
    const trigger = new DataView(api.memory.buffer, event, 40);
    new Uint8Array(api.memory.buffer, event, 40).fill(0);
    trigger.setUint32(4, 17, true); // drum trigger
    trigger.setUint32(8, 1, true);
    trigger.setFloat32(20, 0.9, true);
    assert.equal(api.kessho_product_enqueue_event(engine, event), 1);
    let total = 0,
      early = 0,
      first = -1;
    for (let block = 0; block < 750; block++) {
      api.kessho_product_render(engine, left, right, frames);
      assert.equal(api.kessho_product_get_graph_tap(engine, 21, left, right, frames), 1); // reverb output
      const l = new Float32Array(api.memory.buffer, left, frames);
      const r = new Float32Array(api.memory.buffer, right, frames);
      for (let j = 0; j < frames; j++) {
        assert.equal(l[j], r[j]);
        const n = block * frames + j;
        if (first < 0 && Math.abs(l[j]) > 1e-6) first = n;
        total += l[j] ** 2;
        if (n < 24000) early += l[j] ** 2;
      }
    }
    console.log('Character', id, 'first sample', first, 'energy', total, 'early share', early / total);
    assert.ok(Number.isFinite(total) && total > 1e-7);
    if (id === 6) assert.ok(first >= 0 && first < 480);
    else if (id === 9 || id === 15) assert.ok(early / total < 0.02);
    else if (id === 13 || id === 14) assert.ok(first > 15000 && first < 20000);
    else assert.ok(early > 0 && early / total < 0.5);
  } finally {
    api.kessho_product_destroy(engine);
    api.free(scenePtr);
    api.free(fxPtr);
  }
}

// Measure just the wet return. Dry Pad 1 audio must never pass this check.
const bank = await loadGranularFactory();
assert.ok(bank.length > 0);
for (const item of bank) {
  const entry = resolveFormPreset(decodeCurrentPresetEntry(JSON.parse(JSON.stringify(item))));
  const state = applyCascade(DEFAULT_STATE, getVersionData(entry), 3, 'granular');
  const snapshot = createCoreProductSnapshot({
    ...state, padEnabled: true, granularPad1Send: 1, granularLevel: 1,
  });
  assert.ok(snapshot.creativeFx?.granular, entry.name);
  const scene = encodeCoreProductSnapshot(snapshot), fx = encodeCreativeFx(snapshot.creativeFx);
  const engine = api.kessho_product_create(48000, frames, creativeFlags(snapshot.creativeFx));
  assert.ok(engine);
  const scenePtr = copy(scene), fxPtr = copy(fx);
  try {
    assert.equal(api.kessho_product_load_snapshot_with_creative_fx_v1(
      engine, scenePtr, scene.byteLength, fxPtr, fx.byteLength), 1, entry.name);
    assert.equal(api.kessho_product_set_graph_taps_enabled(engine, 1), 1);
    let energy = 0;
    for (let block = 0; block < 1500; block++) {
      if (block % 250 === 10) {
        const trigger = new DataView(api.memory.buffer, event, 40);
        new Uint8Array(api.memory.buffer, event, 40).fill(0);
        trigger.setUint32(4, 14, true); // Manual note on
        trigger.setUint32(8, 1, true); // Pad 1
        trigger.setFloat32(20, 60, true);
        trigger.setFloat32(24, 0.9, true);
        trigger.setFloat32(28, 0.3, true);
        assert.equal(api.kessho_product_enqueue_event(engine, event), 1);
      }
      api.kessho_product_render(engine, left, right, frames);
      assert.equal(api.kessho_product_get_graph_tap(engine, 16, left, right, frames), 1); // Granular return
      const l = new Float32Array(api.memory.buffer, left, frames);
      const r = new Float32Array(api.memory.buffer, right, frames);
      for (let j = 0; j < frames; j++) energy += l[j] ** 2 + r[j] ** 2;
    }
    console.log('Form', entry.name, energy);
    assert.ok(Number.isFinite(energy) && energy > 1e-7, entry.name);
  } finally {
    api.kessho_product_destroy(engine);
    api.free(scenePtr);
    api.free(fxPtr);
  }
}

api.free(event);
api.free(left);
api.free(right);
