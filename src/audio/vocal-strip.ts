export type VocalChannels = {
  left: Float32Array;
  right: Float32Array;
  mono: boolean;
};

/** Center cancel, or a vocal-band cut that also hits wide doubles and mono files. */
export type StripMode = "center" | "words";

function lowpass(input: Float32Array, sampleRate: number, freq: number): Float32Array {
  const out = new Float32Array(input.length);
  const dt = 1 / sampleRate;
  const a = dt / (dt + 1 / (2 * Math.PI * freq));
  let y = 0;
  for (let i = 0; i < input.length; i++) {
    y += a * ((input[i] ?? 0) - y);
    out[i] = y;
  }
  return out;
}

function isMono(left: Float32Array, right: Float32Array): boolean {
  const n = Math.min(left.length, right.length);
  if (!n) return true;
  const step = Math.max(1, Math.floor(n / 8000));
  let diff = 0;
  let level = 0;
  let count = 0;
  for (let i = 0; i < n; i += step) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    diff += Math.abs(l - r);
    level += Math.abs(l) + Math.abs(r);
    count++;
  }
  if (level < 1e-4) return true;
  return diff / count < (level / count) * 0.04;
}

function copyPair(left: Float32Array, right: Float32Array, mono: boolean): VocalChannels {
  return { left: new Float32Array(left), right: new Float32Array(right), mono };
}

function peakNormalize(left: Float32Array, right: Float32Array) {
  let peak = 0;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
  if (peak > 0.98) {
    const gain = 0.98 / peak;
    for (let i = 0; i < left.length; i++) {
      left[i] *= gain;
      right[i] *= gain;
    }
  }
}

function stripCenter(left: Float32Array, right: Float32Array, sampleRate: number, mix: number): VocalChannels {
  const length = left.length;
  const mid = new Float32Array(length);
  for (let i = 0; i < length; i++) mid[i] = ((left[i] ?? 0) + (right[i] ?? 0)) * 0.5;
  const bass = lowpass(mid, sampleRate, 140);
  const outL = new Float32Array(length);
  const outR = new Float32Array(length);
  const makeup = 1 + mix * 0.28;
  for (let i = 0; i < length; i++) {
    const side = ((left[i] ?? 0) - (right[i] ?? 0)) * 0.5;
    const center = (mid[i] ?? 0) * (1 - mix) + (bass[i] ?? 0) * mix;
    outL[i] = (center + side) * makeup;
    outR[i] = (center - side) * makeup;
  }
  peakNormalize(outL, outR);
  return { left: outL, right: outR, mono: false };
}

async function stripWords(left: Float32Array, right: Float32Array, sampleRate: number, mix: number, mono: boolean): Promise<VocalChannels> {
  const depth = 1 - (1 - mix) ** 2;
  const outL = await thinVocal(left, sampleRate, depth);
  const outR = mono ? new Float32Array(outL) : await thinVocal(right, sampleRate, depth);
  peakNormalize(outL, outR);
  return { left: outL, right: outR, mono };
}

/** Keep lows and air. Words sit between about 200 Hz and 4 kHz, so that band is scaled down in place. */
async function thinVocal(channel: Float32Array, sampleRate: number, depth: number): Promise<Float32Array> {
  const n = WINDOW;
  const hop = n / 2;
  const keep = 1 - depth;
  const lowBin = Math.max(1, Math.ceil((200 * n) / sampleRate));
  const highBin = Math.min(n / 2 - 1, Math.floor((4000 * n) / sampleRate));
  const window = new Float64Array(n);
  for (let i = 0; i < n; i++) window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / n));
  const out = new Float64Array(channel.length);
  const weight = new Float64Array(channel.length);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let frames = 0;
  for (let start = -hop; start < channel.length; start += hop) {
    if (++frames % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < n; i++) {
      const index = start + i;
      if (index >= 0 && index < channel.length) re[i] = (channel[index] ?? 0) * (window[i] ?? 0);
    }
    transform(re, im, false);
    for (let bin = lowBin; bin <= highBin; bin++) {
      re[bin] *= keep;
      im[bin] *= keep;
      const mirror = n - bin;
      re[mirror] *= keep;
      im[mirror] *= keep;
    }
    transform(re, im, true);
    for (let i = 0; i < n; i++) {
      const index = start + i;
      if (index < 0 || index >= channel.length) continue;
      out[index] += re[i] ?? 0;
      weight[index] += window[i] ?? 0;
    }
  }
  const result = new Float32Array(channel.length);
  for (let i = 0; i < result.length; i++) {
    const scale = weight[i] ?? 0;
    result[i] = scale > 1e-8 ? (out[i] ?? 0) / scale : 0;
  }
  return result;
}

const WINDOW = 8192;

const FFT_PLAN = buildPlan(WINDOW);

function buildPlan(n: number) {
  const rev = new Uint32Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    rev[i] = j;
  }
  const forward: { len: number; half: number; wRe: Float64Array; wIm: Float64Array }[] = [];
  const inverse: { len: number; half: number; wRe: Float64Array; wIm: Float64Array }[] = [];
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const wRe = new Float64Array(half);
    const wIm = new Float64Array(half);
    const iwRe = new Float64Array(half);
    const iwIm = new Float64Array(half);
    const ang = (-2 * Math.PI) / len;
    const iang = (2 * Math.PI) / len;
    let wr = 1;
    let wi = 0;
    let iwr = 1;
    let iwi = 0;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    const iwlenRe = Math.cos(iang);
    const iwlenIm = Math.sin(iang);
    for (let k = 0; k < half; k++) {
      wRe[k] = wr;
      wIm[k] = wi;
      iwRe[k] = iwr;
      iwIm[k] = iwi;
      const next = wr * wlenRe - wi * wlenIm;
      wi = wr * wlenIm + wi * wlenRe;
      wr = next;
      const inext = iwr * iwlenRe - iwi * iwlenIm;
      iwi = iwr * iwlenIm + iwi * iwlenRe;
      iwr = inext;
    }
    forward.push({ len, half, wRe, wIm });
    inverse.push({ len, half, wRe: iwRe, wIm: iwIm });
  }
  return { rev, forward, inverse };
}

function transform(re: Float64Array, im: Float64Array, inverse: boolean) {
  const n = re.length;
  const rev = FFT_PLAN.rev;
  for (let i = 0; i < n; i++) {
    const j = rev[i] ?? 0;
    if (i < j) {
      const tr = re[i] ?? 0;
      re[i] = re[j] ?? 0;
      re[j] = tr;
      const ti = im[i] ?? 0;
      im[i] = im[j] ?? 0;
      im[j] = ti;
    }
  }
  const stages = inverse ? FFT_PLAN.inverse : FFT_PLAN.forward;
  for (const stage of stages) {
    const { len, half, wRe, wIm } = stage;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const evenRe = re[i + k] ?? 0;
        const evenIm = im[i + k] ?? 0;
        const oddRe = re[i + k + half] ?? 0;
        const oddIm = im[i + k + half] ?? 0;
        const twRe = wRe[k] ?? 1;
        const twIm = wIm[k] ?? 0;
        const vRe = oddRe * twRe - oddIm * twIm;
        const vIm = oddRe * twIm + oddIm * twRe;
        re[i + k] = evenRe + vRe;
        im[i + k] = evenIm + vIm;
        re[i + k + half] = evenRe - vRe;
        im[i + k + half] = evenIm - vIm;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Center mode cancels the middle and keeps bass plus stereo sides.
 * Words mode thins about 200 Hz–4 kHz on both channels, so doubles and mono vocals drop too.
 * Neither mode is a neural stem split.
 */
export async function stripVocalSamples(
  leftIn: Float32Array,
  rightIn: Float32Array,
  sampleRate: number,
  amount: number,
  mode: StripMode = "center",
): Promise<VocalChannels> {
  const length = Math.min(leftIn.length, rightIn.length);
  const left = leftIn.subarray(0, length);
  const right = rightIn.subarray(0, length);
  const mono = isMono(left, right);
  const mix = Math.min(1, Math.max(0, amount));
  if (mix <= 0.001) return copyPair(left, right, mono);
  if (mode === "words") return stripWords(left, right, sampleRate, mix, mono);
  if (mono) return copyPair(left, right, true);
  return stripCenter(left, right, sampleRate, mix);
}
