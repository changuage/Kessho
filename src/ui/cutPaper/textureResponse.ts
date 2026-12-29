import type { SliderState } from '../state';
import type { getEqBandStates } from '../dynamics/DynamicsVisualizers';
import { resolveDynamicsTargets } from '../../audio/dynamicsModel';

type Band = ReturnType<typeof getEqBandStates>[number];
export const rate = 48000;
const tau = Math.PI * 2;
const bound = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const unit = (n: number) => bound(n, 0, 1);
const db = (gain: number) => 20 * Math.log10(Math.max(1e-6, gain));

// ProductDynamicsTerminal.cpp. Evaluate the complex gain of the cascade,
// including phase when the parallel dry path is mixed back in.
function coefficients(b: Band) {
  const w = (tau * bound(b.freq, 20, 20000)) / rate,
    c = Math.cos(w),
    s = Math.sin(w);
  const a = 10 ** (b.gain / 40),
    alpha = s / (2 * bound(b.q, 0.1, 18));
  if (b.type === 'lowpass' || b.type === 'highpass') {
    const sign = b.type === 'highpass' ? -1 : 1;
    const v = (1 - sign * c) / 2;
    return [v, 2 * sign * v, v, 1 + alpha, -2 * c, 1 - alpha] as const;
  }
  if (b.type === 'bell' || !b.edge)
    return [1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a] as const;
  const sign = b.edge === 'high' ? 1 : -1;
  const beta = Math.sqrt(a) * s * Math.sqrt((a + 1 / a) * (1 / bound(b.slope, 0.25, 1) - 1) + 2);
  const plus = a + 1,
    minus = a - 1;
  const num = plus + sign * minus * c,
    den = plus - sign * minus * c;
  return [
    a * (num + beta),
    -2 * a * (sign * minus + plus * c),
    a * (num - beta),
    den + beta,
    2 * (sign * minus - plus * c),
    den - beta,
  ] as const;
}
export function frequencyResponse(bands: Band[], mix: number, trim: number) {
  const sections = bands.map(coefficients);
  return (hz: number) => {
    const w = (tau * hz) / rate,
      x = Math.cos(w),
      y = -Math.sin(w),
      x2 = 2 * x * x - 1,
      y2 = 2 * x * y;
    let re = 1,
      im = 0;
    for (const [b0, b1, b2, a0, a1, a2] of sections) {
      const u = b0 + b1 * x + b2 * x2,
        v = b1 * y + b2 * y2,
        r = a0 + a1 * x + a2 * x2,
        t = a1 * y + a2 * y2;
      const den = r * r + t * t,
        real = (u * r + v * t) / den,
        imag = (v * r - u * t) / den;
      [re, im] = [real * re - imag * im, imag * re + real * im];
    }
    return trim + db(Math.hypot(1 - mix + mix * re, mix * im));
  };
}

// Static transfer from ProductSaturationKernel.h and the two asymptotic
// frequency gains of its complementary 1.2 kHz output tone filter.
export function transfer(
  mode: SliderState['dynamicsSaturationMode'], drive: number, tone: number, bias: number,
  band: 'low'|'high' = 'high',
) {
  const d=drive**1.15, asym=(bias-.5)*.8;
  const pre=1+d*d*6+d*1.2;
  const post=1/(1+d*(1.12+['clean','tape','tube','diode','fold'].indexOf(mode)*.08));
  const color=1+(tone-.5)*2*drive*(band==='low'?-.35:.5);
  const curve=(input:number)=>{
    const b=input*pre+asym*(.24+d*.22);
    let result=Math.tanh(b);
    if(mode==='tape')result=result*(.86-d*.08)+Math.sin(b*Math.PI*(.32+d*.12))*(.08+d*.08);
    if(mode==='tube')result=Math.tanh((b+b*b*asym*(.24+d*.18))*(.92+d*.16));
    if(mode==='diode')result=Math.tanh(b*(b>=0?1+d*.2:.72-asym*.12));
    if(mode==='fold')result=result*(.74-d*.08)+Math.sin(b*Math.PI*(.64+d*.28))*(.18+d*.14);
    return bound(result-asym*(.16+d*.08),-1.25,1.25);
  };
  const zero=bias===.5?0:curve(0);
  return(input:number)=>drive<=.0001?input:(curve(input)-zero)*post*color;
}

function reduction(level: number, threshold: number, kneeRadius: number, ratio: number) {
  const over = level - threshold;
  const excess =
    Math.abs(over) < kneeRadius ? (over + kneeRadius) ** 2 / (4 * kneeRadius) : Math.max(0, over);
  return excess * (1 - 1 / ratio);
}

// The end compressor specifies full knee width. The sidechain uses half-width.
export function compressor(s: SliderState) {
  const k = s.endCompKnee / 2,
    threshold = s.endCompThreshold,
    r = s.endCompRatio;
  const makeup =
    s.endCompMakeup *
    10 ** ((Math.max(0, (-threshold - 12) * (1 - 1 / r) * 0.34) * s.endCompAutoMakeup) / 20);
  const gain = (level: number) => 10 ** (-reduction(level, threshold, k, r) / 20);
  const mix = (value: number) => 1 + s.endCompMix * (value * makeup - 1);
  const output = (level: number) => level + db(mix(gain(level)));
  // Probe the gain smoother with 120 ms of constant -6 dB detector level.
  const peak = gain(-6);
  let envelope = 1;
  const recovery = Array.from({ length: 601 }, (_, i) => {
    const target = i < 120 ? peak : 1;
    const release =
      s.endCompReleaseMs * bound(1 + s.endCompProgramRelease * (-db(envelope) / 12 - 0.45), 0.45, 2.4);
    envelope += (target - envelope) * (1 - Math.exp(-1 / (i < 120 ? s.endCompAttackMs : release)));
    return db(mix(envelope));
  });
  return { output, recovery };
}

// ProductDynamicsSidechain.cpp, one isolated hit. Mix is applied at the bus.
export function duck(s: SliderState, key: 'A' | 'B', velocity = 0.8) {
  const voice = s[key === 'A' ? 'sidechainKeyA' : 'sidechainKeyB'];
  const weight =
    (s.sidechainKeyA === voice ? s.sidechainKeyAWeight : 0) +
    (s.sidechainKeyB === voice ? s.sidechainKeyBWeight : 0);
  const strength = unit(velocity * weight) ** (0.65 + s.sidechainCurve * 0.7);
  const loss = reduction(
    db(Math.max(0.0001, strength)),
    s.sidechainThreshold,
    s.sidechainKnee,
    s.sidechainRatio,
  );
  const amount = 1 - (1 - s.sidechainAmount) ** 2;
  const depth =
    voice === 'off' || weight <= 0.0001
      ? 0
      : amount * s.sidechainMix * unit(1 - Math.max(0.005, 10 ** (-loss / 20)) * s.sidechainMakeup);
  const attack = s.sidechainAttackMs,
    hold = s.sidechainHoldMs,
    release = s.sidechainReleaseMs;
  return (ms: number) =>
    db(1 - depth * Math.min(1, ms / attack) * Math.exp((-3 * Math.max(0, ms - attack - hold)) / release));
}

// A bounded cyclic preview. The shaded band is the range of the random
// contribution. This uses the same delay limits as the audio kernel.
export function motion(s: SliderState) {
  const t = resolveDynamicsTargets({ ...s, degradeEnabled: true, driftEnabled: true }, rate);
  const min = 0.003 + 0.0075 * unit(4 * t.dry * t.wet) * t.driftAntiComb;
  const trim = 1 - 0.35 * t.abyssFlavor;
  const swing = (sec: number) =>
    t.wowDepth * Math.sin(tau * t.wowFrequency * sec) +
    t.flutterDepth * Math.sin(tau * t.flutterFrequency * sec);
  const delay = (sec: number, spread = false, limit = 0) => {
    const range =
      (spread ? t.randomSpreadDelayDepth : t.randomDelayDepth) + t.randomDriftDepth + t.jitterDepth;
    return (
      1000 *
      bound((spread ? t.spreadBaseDelay : t.baseDelay) + trim * (swing(sec) + limit * range), min, 0.075)
    );
  };
  return { delay, t };
}

// Exercise the media sample/hold, quantizer and low-pass in
// kessho_dynamics_drift.cpp with a repeatable 3 kHz test signal.
export function media(s: SliderState) {
  const t = resolveDynamicsTargets({ ...s, degradeEnabled: true, erosionEnabled: true }, rate);
  const a = t.workletAlias ** 1.35,
    g = t.rawErosionGeneration,
    c = t.rawCorrosion,
    wear = t.rawMediaWear;
  const clean = Math.max(a, g, c) <= 0.0001;
  const damage = unit(a * 0.34 + g * 0.2 + c * 0.14),
    destructive = unit(a * (0.6 + c * 0.55));
  const cutoff = Math.max(1500, rate * 0.45 * (1 - wear * 0.46 - g * 0.24 - c * 0.1)),
    alpha = 1 - Math.exp((-tau * cutoff) / rate);
  const ratio = Math.max(0.2, 1 / (1 + a * 3.2 + g * 0.7 + c * 0.55));
  const bits = Math.max(9, 16 - a * 3.2 - g * 1.1 - c * 1.1),
    steps = 2 ** bits;
  const blend = t.erosionWetRatio;
  const fold = 1 + c * 0.58 + g * 0.2 + destructive * 0.34;
  const trim = 1 / (1 + (fold - 1) * (0.52 + blend * 0.22) + destructive * 0.18 + damage * 0.12);
  const dither =
    t.erosionQuality < 1 ? 0 : t.erosionDitherAmount * (0.18 + g * 0.42 + c * 0.2) * (1 - destructive * 0.35);
  let held = 0,
    phase = 0,
    lp = 0;
  const source = (i: number) => 0.76 * Math.sin((tau * i) / 16);
  const samples = Array.from({ length: 97 }, (_, i) => {
    const dry = source(i);
    phase += ratio;
    if (phase >= 1) {
      phase -= 1;
      held = dry;
    }
    const q = Math.round(held * steps + dither * Math.sin(i * 942.17)) / steps;
    const shaped = clean ? dry : (Math.tanh(q * fold) / Math.tanh(fold)) * trim;
    lp += (shaped - lp) * alpha;
    const wet = clean
      ? wear <= 0.0001
        ? dry
        : lp
      : lp + (shaped - lp) * (0.08 + damage * 0.18 + destructive * 0.18);
    return dry + (wet - dry) * blend;
  });
  return { source, samples: samples.slice(48), cutoff, bits, ratio, clean, t };
}

// V2 preview from the same clock, seeded target and exponential lag as the
// native stereo kernel. It is an authored 4-second probe, not live telemetry.
// Event-wise integration avoids rendering 192,000 UI-rate audio frames.
export function stereoMotion(s: SliderState) {
  const profile = s.driftMode === 'abyssWater' ? 1 : s.driftMode === 'shallowWater' ? 2 : 0;
  const span = unit(s.driftDepth) * [3.5, 5.5, 9][profile]!;
  const center = span * (1 + .3 * unit(s.driftAntiComb));
  const hz = .08 * 25 ** unit(s.driftRate);
  const lag = .025 + .29 * unit(s.driftDamp);
  const width = unit(s.driftStereo);
  function tracks(seed: number) {
    let v = 0, target = 0, start = 0, end = 0;
    const random = () => {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      return (seed >>> 8) / 16777216;
    };
    const pieces: { start: number; end: number; value: number; target: number }[] = [];
    while (end <= 4 * rate + 1) {
      start = end;
      target = 2 * random() - 1;
      end += Math.max(1, Math.floor(rate / hz * (.55 + .9 * random())));
      pieces.push({ start, end, value: v, target });
      v = target + (v - target) * Math.exp(-(end - start) / (rate * lag));
    }
    return (sec: number) => {
      const n = Math.min(4 * rate, Math.max(0, Math.floor(sec * rate)));
      const p = pieces.find((p) => p.start <= n && n < p.end) ?? pieces[pieces.length - 1]!;
      return p.target + (p.value - p.target) * Math.exp(-(n - p.start + 1) / (rate * lag));
    };
  }
  const common = tracks(0x60663b51), left = tracks(0x7f4a7c15), right = tracks(0x84b9b445);
  const delay = (sec: number, r = false) => center + span * ((1 - width) * common(sec) + width * (r ? right(sec) : left(sec)));
  return { delay, hz, lag, center, span, width };
}

// Static 3 kHz probe of only the V2 media colour and digital hold path. Wow,
// Noise, and Failure are stochastic/time-domain controls shown separately.
export function stereoMedia(s: SliderState) {
  const names = ['uncolored','reel','cassette','vhs','copies','digital'];
  const medium = Math.max(0, names.indexOf(s.textureModel));
  const wear = unit(s.erosionAge), generation = unit(s.erosionGeneration), tone = unit(s.erosionTone);
  const w = wear * unit(s.erosionProfileAmount);
  const cutoff = Math.max(550, Math.min(rate * .44, (19000 + ([19000,12500,8400,4700,6800,15000][medium]! - 19000) * w) * (1 - .52 * wear - .25 * generation) * (.5 + tone)));
  const hp = 20 + ([25,55,95,125,155,25][medium]! - 20) * w;
  const blend = Math.max(wear, generation, Math.abs(tone - .5) * 2);
  const drive = unit(s.erosionSaturation), mix = unit(s.erosionMix);
  const a = unit(s.erosionAlias), digitalRatio = 1 / (1 + 7 * a + 2 * generation);
  const ratio = medium === 5 ? digitalRatio : 1, bits = 16 - 8 * a;
  const quantize = medium === 5 && ratio < .999999;
  let lc = 0, hc = 0, phase = 1, hold = 0;
  const source = (i: number) => .76 * Math.sin(tau * i / 16);
  const samples = Array.from({ length: 97 }, (_, i) => {
    const x = source(i);
    lc += (x - lc) * (1 - Math.exp(-tau * cutoff / rate));
    hc += (x - hc) * (1 - Math.exp(-tau * hp / rate));
    let y = x + (lc - hc - x) * blend;
    const z = y * (1 + drive * 3);
    y += (z / (1 + Math.abs(z)) - y) * drive;
    if (quantize) {
      phase += ratio;
      if (phase >= 1) { phase -= Math.floor(phase); hold = Math.round(y * 2 ** bits) / 2 ** bits; }
      y = hold;
    }
    return x + (y - x) * mix;
  }).slice(48);
  const speed = .6 + 1.4 * unit(s.erosionWobbleSpeed);
  return {source, samples, cutoff, hp, ratio, bits, quantize,
    wowHz: .42 * speed, flutterHz: 7.2 * speed, wowMs: 5 * unit(s.erosionWow),
    flutterMs: .65 * unit(s.erosionFlutter), slowMs: 1.5 * unit(s.erosionDrift),
    failure: unit(s.erosionCorrosion) * (.2 + .8 * unit(s.erosionEventAmount)),
    noise: unit(s.erosionNoise) * (.0005 + .008 * wear)};
}
