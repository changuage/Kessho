import assert from 'node:assert/strict';
import test from 'node:test';
import { CORE_PRODUCT_ASSET_BASE_PATH, decodeCoreProductAsset } from './coreProductAssets';

test('Capacitor local media can decode a nonempty URLResponse without accepting opaque or remote failures', async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const locations = (protocol: string, host: string) => {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { protocol, host } } });
  };
  const expectedMp3Bytes = [255, 251, 144, 0];
  const sampleData = new Float32Array([0.25, -0.5]);
  const read: string[] = [];
  const decoded: number[][] = [];
  let bodyReads = 0;
  let plan: { status: number; bytes: number[]; redirected?: boolean }[] = [];
  const context = {
    decodeAudioData(bytes: ArrayBuffer) {
      const data = [...new Uint8Array(bytes)];
      decoded.push(data);
      if (data[0] === 79) return Promise.reject(new DOMException('Unsupported Vorbis', 'EncodingError'));
      return Promise.resolve({
        numberOfChannels: 1, sampleRate: 44100, getChannelData: () => sampleData,
      } as unknown as AudioBuffer);
    },
  } as BaseAudioContext;
  globalThis.fetch = (async (input: string) => {
    read.push(input);
    const next = plan.shift();
    assert.ok(next, `Unexpected asset fetch: ${input}`);
    return {
      status: next.status,
      ok: next.status >= 200 && next.status < 300,
      redirected: next.redirected ?? false,
      arrayBuffer: async () => {
        bodyReads += 1;
        return Uint8Array.from(next.bytes).buffer;
      },
    } as Response;
  }) as typeof fetch;
  const local = `capacitor://localhost/${CORE_PRODUCT_ASSET_BASE_PATH}/fixture`;
  try {
    locations('capacitor:', 'localhost');
    plan = [{ status: 200, bytes: [79, 103, 103, 83] }, { status: 0, bytes: expectedMp3Bytes }];
    const actual = await decodeCoreProductAsset(context, 9, `${local}.ogg`, 5);
    assert.deepEqual(read, [`${local}.ogg`, `${local}.mp3`]);
    assert.deepEqual(decoded[1], expectedMp3Bytes);
    assert.equal(actual.assetId, 9);
    assert.equal(actual.flags, 5);
    assert.equal(actual.sampleRate, 44100);
    assert.deepEqual(Array.from(actual.channels[0]!), [...sampleData]);

    const beforeReject = bodyReads;
    for (const [url, status, redirected] of [
      ['https://kessho.example/samples/fixture.mp3', 0, false],
      ['capacitor://other/samples/fixture.mp3', 0, false],
      ['capacitor://localhost/_proxy/fixture.mp3', 0, false],
      [`${local.replace(/fixture$/, '')}../_proxy/fixture.mp3`, 0, false],
      [`${local}.mp3`, 0, true],
      [`${local}.mp3`, 404, false],
    ] as const) {
      plan = [{ status, bytes: expectedMp3Bytes, redirected }];
      await assert.rejects(decodeCoreProductAsset(context, 9, url, 5), /Failed to fetch Kessho Product asset/);
    }
    locations('https:', 'kessho.example');
    plan = [{ status: 0, bytes: expectedMp3Bytes }];
    await assert.rejects(decodeCoreProductAsset(context, 9, `${local}.mp3`, 5), /Failed to fetch Kessho Product asset/);
    assert.equal(bodyReads, beforeReject, 'unauthorized response types must not be read');

    locations('capacitor:', 'localhost');
    plan = [{ status: 0, bytes: [] }];
    await assert.rejects(decodeCoreProductAsset(context, 9, `${local}.mp3`, 5), /empty local response/);
    assert.equal(decoded.length, 2, 'empty local responses must not reach the audio decoder');

    locations('https:', 'kessho.example');
    plan = [{ status: 200, bytes: expectedMp3Bytes }];
    await decodeCoreProductAsset(context, 9, 'https://kessho.example/samples/fixture.mp3', 5);
    assert.equal(decoded.length, 3, 'ordinary HTTP success remains unchanged');
    assert.deepEqual(plan, []);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
