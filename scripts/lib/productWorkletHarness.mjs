import assert from 'node:assert/strict';
import vm from 'node:vm';

export function waitForMessage(messages, predicate, timeoutMs = 5000) {
  const start = Date.now();
  return new Promise((resolveWait, rejectWait) => {
    const tick = () => {
      const message = messages.find(predicate);
      if (message) {
        resolveWait(message);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        rejectWait(new Error('Timed out waiting for Product worklet message'));
        return;
      }
      setTimeout(tick, 10);
    };
    tick();
  });
}

export function instantiateProductWorklet(workletPath, workletSource, wasmBinaryOverride, webAssemblyOverride = WebAssembly, creativeFxFlags = 0) {
  const messages = [];
  let Processor = null;
  class AudioWorkletProcessor {
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (message) => messages.push(message),
      };
    }
  }
  const sandbox = {
    AudioWorkletProcessor,
    registerProcessor: (_name, processorClass) => {
      Processor = processorClass;
    },
    sampleRate: 48000,
    WebAssembly: webAssemblyOverride,
    ArrayBuffer,
    Uint8Array,
    Float32Array,
    DataView,
    Map,
    Error,
    Math,
    Number,
    console,
    fetch: async () => {
      throw new Error('Product worklet test must not fetch WASM');
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(workletSource, sandbox, { filename: workletPath });
  assert(typeof Processor === 'function', 'Product worklet did not register its processor');
  return {
    processor: new Processor({ processorOptions: { wasmBinary: wasmBinaryOverride, creativeFxFlags } }),
    messages,
  };
}
