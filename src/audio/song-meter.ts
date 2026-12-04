const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

export type TempoGuess = { bpm: number; confidence: number };
export type KeyGuess = { key: string; scale: "major" | "minor"; confidence: number };

function clampBpm(bpm: number): number {
  let next = bpm;
  if (next > 160) next /= 2;
  if (next < 75) next *= 2;
  return Math.min(200, Math.max(40, Math.round(next)));
}

export function detectTempo(buffer: AudioBuffer): TempoGuess {
  const data = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  const hop = Math.max(1, Math.round(rate / 200));
  const frames = Math.min(Math.floor(data.length / hop), 200 * 40);
  if (frames < 400) return { bpm: 96, confidence: 0 };
  const onset = new Float32Array(frames);
  let prev = 0;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    const start = i * hop;
    for (let j = 0; j < hop; j += 4) {
      const sample = data[start + j] ?? 0;
      sum += sample * sample;
    }
    const env = Math.sqrt(sum / Math.max(1, hop / 4));
    const diff = env - prev;
    onset[i] = diff > 0 ? diff : 0;
    prev = env;
  }
  const minLag = Math.round(12000 / 180);
  const maxLag = Math.min(frames - 2, Math.round(12000 / 70));
  let bestLag = minLag;
  let best = 0;
  let total = 0;
  let count = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < frames - lag; i += 2) corr += (onset[i] ?? 0) * (onset[i + lag] ?? 0);
    total += corr;
    count++;
    if (corr > best) {
      best = corr;
      bestLag = lag;
    }
  }
  const avg = count ? total / count : 0;
  const confidence = avg > 0 ? Math.min(1, best / (avg * 2.4)) : 0;
  return { bpm: clampBpm(12000 / bestLag), confidence };
}

function powerAt(data: Float32Array, start: number, n: number, freq: number, sampleRate: number): number {
  const k = Math.max(1, Math.round((n * freq) / sampleRate));
  const coeff = 2 * Math.cos((2 * Math.PI * k) / n);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    const s0 = (data[start + i] ?? 0) * window + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return s1 * s1 + s2 * s2 - coeff * s1 * s2;
}

function correlate(a: number[], b: number[]): number {
  const n = a.length;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i] ?? 0;
    meanB += b[i] ?? 0;
  }
  meanA /= n;
  meanB /= n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = (a[i] ?? 0) - meanA;
    const db = (b[i] ?? 0) - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  return denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
}

export function detectKey(buffer: AudioBuffer): KeyGuess {
  const data = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  const n = 2048;
  if (data.length < n) return { key: "C", scale: "minor", confidence: 0 };
  const chroma = Array<number>(12).fill(0);
  const frames = 6;
  for (let frame = 0; frame < frames; frame++) {
    const start = Math.min(data.length - n, Math.floor(((data.length - n) * frame) / Math.max(1, frames - 1)));
    for (let pc = 0; pc < 12; pc++) {
      for (const octave of [3, 4, 5, 6]) {
        const freq = 440 * 2 ** ((octave * 12 + pc - 69) / 12);
        if (freq < 70 || freq > rate * 0.45) continue;
        chroma[pc] = (chroma[pc] ?? 0) + powerAt(data, start, n, freq, rate);
      }
    }
  }
  let best = -2;
  let second = -2;
  let key = "C";
  let scale: "major" | "minor" = "minor";
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = chroma.map((_, index) => chroma[(index + tonic) % 12] ?? 0);
    for (const profile of [
      ["major", MAJOR],
      ["minor", MINOR],
    ] as const) {
      const score = correlate(rotated, [...profile[1]]);
      if (score > best) {
        second = best;
        best = score;
        key = NAMES[tonic] ?? "C";
        scale = profile[0];
      } else if (score > second) second = score;
    }
  }
  const confidence = Math.max(0, Math.min(1, (best - Math.max(0, second)) * 1.6));
  return { key, scale, confidence: best < 0.2 ? 0 : confidence };
}
