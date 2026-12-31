/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly BASE_URL: string;
  readonly DEV: boolean;
  readonly PROD: boolean;
  readonly MODE: string;
  readonly VITE_KESSHO_CREATIVE_FX_PREVIEW?: string;
  readonly VITE_KESSHO_STUDIO_CLOUD_PRESETS?: string;
  readonly VITE_KESSHO_STUDIO_GRAPH_V3?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly NEXT_PUBLIC_SUPABASE_URL?: string;
  readonly NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  readonly VITE_KESSHO_ENABLE_GRAPH_CAPTURE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.worklet.ts' {
  const url: string;
  export default url;
}

declare module '*.worker.ts' {
  const workerConstructor: new () => Worker;
  export default workerConstructor;
}

// AudioWorklet globals
declare const sampleRate: number;
declare const currentTime: number;
declare const currentFrame: number;

declare function registerProcessor(
  name: string,
  processorCtor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor
): void;

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}
