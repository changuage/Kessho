import { audible, clamp, score, bounds, simple } from './rhythm.js';
// Fixed sample rate keeps the offline render and the browser on the same drum kit.
const hz = 44100,
  tau = Math.PI * 2;
let bank;
function synth() {
  let seed = 61;
  return [0.61, 0.33, 0.13, 0.24, 0.47, 0.23, 0.49].map((length, i) => {
    const data = new Float32Array(Math.ceil(hz * length));
    let prev = 0,
      low = 0,
      band = 0;
    for (let k = 0; k < data.length; k++) {
      const t = k / hz,
        a = t * tau,
        sin = Math.sin,
        e = (r) => Math.exp(-t * r);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const n = seed / 2147483648 - 1,
        air = n - prev;
      prev = n;
      low += 0.22 * (n - low);
      band += 0.058 * (low - band);
      let v;
      switch (i) {
        case 0:
          v =
            1.19 * Math.tanh(1.6 * sin(a * 48 + 9.1 * (1 - e(63)) + 2.7 * (1 - e(760)))) * e(9.8) +
            air * 0.24 * e(520);
          break;
        case 1:
          v =
            0.65 * sin(a * 175 + 2.9 * (1 - e(95))) * e(36) +
            0.24 * sin(a * 341) * e(33) +
            0.88 * (n - low) * e(19) * (0.78 + 0.2 * sin(a * 80));
          break;
        case 2:
          v =
            (0.33 * air + 0.13 * Math.sign(sin(a * 3530)) * Math.sign(sin(a * 5317)) + 0.22 * sin(a * 8017)) *
            e(59);
          break;
        case 3:
          v =
            0.69 * sin(a * 293 + 2.7 * sin(a * 459) * e(49) + 3 * (1 - e(200))) * e(26) +
            0.25 * sin(a * 1086) * e(93) +
            0.26 * n * e(340);
          break;
        case 4:
          v =
            (0.36 * sin(a * 1174.66 + 3.1 * e(70) * sin(a * 1877)) +
              0.14 * sin(a * 2910) * e(45) +
              0.22 * sin(a * 587.33)) *
            e(14);
          break;
        case 5:
          v =
            0.82 *
            Math.tanh(4 * (low - band) + sin(a * 96 + 6 * sin(a * 82) * e(29))) *
            e(22) *
            (0.64 + 0.36 * Math.sign(sin(a * 67 + 5 * e(40))));
          break;
        case 6:
          v = 0.94 * sin(a * 36.7 + 1.6 * (1 - e(85))) * e(8);
          break;
      }
      data[k] = v * Math.min(1, k / 17, (data.length - 1 - k) / 200);
    }
    // Four related but spectrally distinct source sounds per drum voice.
    const family = [
      data,
      new Float32Array(data.length),
      new Float32Array(data.length),
      new Float32Array(data.length),
    ];
    const fundamental = [55, 190, 1950, 390, 880, 134, 42][i];
    let lp = 0;
    for (let k = 0; k < data.length; k++) {
      const v = data[k],
        t = k / hz,
        phase = t * tau * fundamental,
        env = Math.exp((-5 * k) / data.length) * Math.min(1, k / 18, (data.length - k) / 120);
      lp += 0.15 * (v - lp);
      const fm = Math.sin(phase * 1.52 + 4.4 * Math.sin(phase * 2.013) * Math.exp(-t * 32));
      family[1][k] = (i === 0 || i === 6 ? 0.6 : 0.34) * v + 0.54 * env * fm;
      family[2][k] = 0.67 * lp + 0.58 * env * Math.sin(phase * 0.71 + 2.7 * Math.exp(-t * 83));
      family[3][k] = 0.54 * Math.tanh(3.2 * (v - 0.85 * lp)) + 0.19 * env * Math.sign(Math.sin(phase * 1.7));
    }
    return family;
  });
}
// Mix into a fixed stereo ring. Even sixteen rapid retriggers need just one
// stereo buffer per transport tick, with no oscillator or effect graph per hit.
export function mixer() {
  bank ??= synth();
  const size = 131072,
    mask = size - 1,
    L = new Float32Array(size),
    R = new Float32Array(size);
  let cursor = 0,
    lastL = 0,
    lastR = 0,
    error = 0;
  return function render(s, rows, step, mix = 'All') {
    const exact = ((hz * 15) / s.bpm) * (1 + ((step % 2 ? -1 : 1) * s.swing) / 200) + error;
    const count = Math.floor(exact);
    error = exact - count;
    const left = new Float32Array(count),
      right = new Float32Array(count);
    s.parts.forEach((p, i) => {
      if (!audible(s, i, mix)) return;
      const row = rows[i],
        [a, b] = bounds(row, step);
      for (let j = a; j < b; j++)
        for (const h of row[j]) {
          const d = h.sound,
            family = bank[d.voice],
            A = family[d.a],
            B = family[d.b],
            mix = h.morph / 100;
          const at = ((j + h.t) * 16) / row.length - step;
          // One fixed lead for signed nudges, including the first attack.
          const offset = cursor + Math.round(count * at + (hz * (36 + h.nudge)) / 1000);
          const attack = Math.max(1, (d.attack * hz) / 1000),
            len = Math.min(hz * 0.95, Math.ceil(attack + (d.decay * h.gate * hz) / 1000));
          const dist = h.distance / 100,
            pan = clamp(1 + h.pan / 100 + h.spread, 2) / 2;
          const gain = ((0.91 * h.v * h.level) / 10000) * (1 - 0.65 * dist);
          const l = gain * Math.sqrt(1 - pan),
            r = gain * Math.sqrt(pan),
            hold = h.crush;
          const cutoff = 0.006 + 0.98 * (d.filter / 100) ** 2 * (1 - 0.87 * dist);
          const drive = d.drive * 0.045,
            send = d.send * 0.0035 + dist * 0.12;
          const ratio = 2 ** ((h.pitch + d.tune) / 12),
            endRate = ratio * 2 ** (h.glide / 12);
          const glide = Math.max(1, (h.ms * hz) / 1000),
            curve = 2 ** (h.curve / 50);
          let val = 0,
            filtered = 0,
            pos = 0,
            rate = ratio;
          // Interpolate the pitch envelope in short blocks. No powers in the sample loop.
          for (let n = 0; n < len && pos < A.length - 1; n++) {
            if (h.glide && !(n & 15))
              rate = n >= glide ? endRate : ratio * 2 ** ((h.glide * (n / glide) ** curve) / 12);
            if (n % hold === 0) {
              const k = pos | 0,
                f = pos - k;
              const a = A[k] + (A[k + 1] - A[k]) * f,
                b = B[k] + (B[k + 1] - B[k]) * f;
              val = a + (b - a) * mix;
            }
            pos += rate;
            filtered += cutoff * (val - filtered);
            const shape = ((1 + drive) * filtered) / (1 + drive * Math.abs(filtered));
            const v =
              shape *
              Math.min(1, n / attack) *
              (1 - Math.max(0, n - attack) / Math.max(1, len - attack)) *
              Math.min(1, (A.length - pos + rate) / 100);
            const dest = (offset + n) & mask;
            L[dest] += v * l;
            R[dest] += v * r;
            L[(dest + 6321) & mask] += v * r * send;
            R[(dest + 8909) & mask] += v * l * send;
          }
        }
    });
    // Gentle DC blocking, then a soft ceiling for burst peaks.
    for (let k = 0; k < count; k++) {
      const j = (cursor + k) & mask;
      const l = L[j] - lastL,
        r = R[j] - lastR;
      lastL += 0.001 * l;
      lastR += 0.001 * r;
      left[k] = 0.88 * Math.tanh(l * 1.35);
      right[k] = 0.88 * Math.tanh(r * 1.35);
      L[j] = R[j] = 0;
    }
    cursor = (cursor + count) & mask;
    return [left, right];
  };
}
// Keep a rolling stereo window for the momentary live repeat. Choose the most
// recent strong onset, then crossfade the loop seam, even at 128th notes.
export function beatRepeat() {
  const size = 131072,
    mask = size - 1,
    L = new Float32Array(size),
    R = new Float32Array(size);
  let cursor = 0,
    start = 0,
    length = 0,
    pos = 0,
    wet = 0,
    rate = 0;
  return function apply(left, right, division, bpm) {
    if (division && division !== rate) {
      length = Math.round((hz * 240) / bpm / division);
      const end = cursor - length - 96;
      let best = -1;
      // Prefer a recent transient over the quiet tail just before the button press.
      for (let j = end; j >= end - Math.round((hz * 60) / bpm); j -= 32) {
        const level = Math.abs(L[j & mask]) + Math.abs(R[j & mask]);
        const earlier = Math.abs(L[(j - 192) & mask]) + Math.abs(R[(j - 192) & mask]);
        const weight = (level - 0.7 * earlier) / (1 + (end - j) / 9000);
        if (weight > best) {
          best = weight;
          start = j - 140;
        }
      }
      pos = 0;
    }
    rate = division;
    for (let k = 0; k < left.length; k++) {
      if (!division) {
        L[cursor & mask] = left[k];
        R[cursor & mask] = right[k];
        cursor++;
      }
      if (division || wet > 0) {
        wet = clamp(wet + (division ? 1 : -1) / 120);
        const i = (start + pos) & mask,
          j = (i + length) & mask;
        const fade = Math.min(1, pos / 96);
        left[k] += wet * (L[i] * fade + L[j] * (1 - fade) - left[k]);
        right[k] += wet * (R[i] * fade + R[j] * (1 - fade) - right[k]);
        if (++pos >= length) pos = 0;
      }
    }
  };
}
export function audio(read, beat) {
  let ctx,
    out,
    render,
    repeat,
    timer,
    next,
    serial = 0,
    index = 0,
    volume = 0.72;
  const sources = new Set(),
    pending = [];
  function tick() {
    if (next < ctx.currentTime) next = ctx.currentTime + 0.012;
    while (next < ctx.currentTime + 0.074) {
      const { s, rows, mix, division } = read(index >> 4, index % 16),
        j = index % 16;
      const [l, r] = render(s, rows, j, mix);
      repeat(l, r, division, s.bpm);
      const b = ctx.createBuffer(2, l.length, hz);
      b.copyToChannel(l, 0);
      b.copyToChannel(r, 1);
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(out);
      src.onended = () => sources.delete(src);
      sources.add(src);
      src.start(next);
      pending.push([next + 0.036, index++, rows]);
      next += b.duration;
    }
    while (pending.length && pending[0][0] <= ctx.currentTime + 0.006) {
      const [, n, rows] = pending.shift();
      beat(n, rows);
    }
  }
  function stop() {
    ++serial;
    clearInterval(timer);
    pending.length = 0;
    index = 0;
    if (out) {
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.004);
      for (const src of sources) src.stop(ctx.currentTime + 0.022);
      sources.clear();
      out = null;
    }
  }
  return {
    async audition(sound) {
      ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      await ctx.resume();
      const draw = mixer(),
        sample = simple(sound),
        rows = [[[sample]]],
        s = { parts: [{ mode: 'Steps' }], bpm: 60, swing: 0 };
      const count = 6,
        buf = ctx.createBuffer(2, 11025 * count, hz);
      for (let j = 0; j < count; j++) {
        const lr = draw(s, rows, j);
        for (let ch = 0; ch < 2; ch++) buf.copyToChannel(lr[ch], ch, j * 11025);
      }
      const node = ctx.createBufferSource(),
        gain = ctx.createGain();
      node.buffer = buf;
      gain.gain.value = volume * 0.8;
      node.connect(gain);
      gain.connect(ctx.destination);
      node.start();
    },
    async start() {
      const id = ++serial;
      ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      await ctx.resume();
      if (serial !== id) return;
      render = mixer();
      repeat = beatRepeat();
      out = ctx.createGain();
      out.gain.value = volume;
      out.connect(ctx.destination);
      next = ctx.currentTime + 0.025;
      tick();
      timer = setInterval(tick, 18);
    },
    stop,
    volume(v) {
      volume = v;
      if (out) out.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
    },
  };
}
export function wav(states, mix = 'All', vol = 0.72) {
  const render = mixer(),
    chunks = [];
  let frames = 0;
  let starts = [];
  states.forEach((s, bar) => {
    const rows = score(s, bar, starts);
    starts = rows.map((row) => row.end);
    for (let j = 0; j < 16; j++) {
      const c = render(s, rows, j, mix);
      chunks.push(c);
      frames += c[0].length;
    }
  });
  const buf = new ArrayBuffer(frames * 4 + 44),
    view = new DataView(buf);
  let at = 0;
  const str = (t) => {
    for (const ch of t) view.setUint8(at++, ch.charCodeAt(0));
  };
  const i = (n) => {
    view.setUint32(at, n, true);
    at += 4;
  };
  const w = (n) => {
    view.setInt16(at, n, true);
    at += 2;
  };
  str('RIFF');
  i(buf.byteLength - 8);
  str('WAVEfmt ');
  i(16);
  w(1);
  w(2);
  i(hz);
  i(hz * 4);
  w(4);
  w(16);
  str('data');
  i(frames * 4);
  for (const [l, r] of chunks)
    for (let k = 0; k < l.length; k++) {
      const gain = vol * 32767 * Math.min(1, (buf.byteLength - at) / 600);
      w(l[k] * gain);
      w(r[k] * gain);
    }
  return buf;
}
