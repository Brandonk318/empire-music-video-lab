/**
 * ITU-R BS.1770-style momentary loudness and a cheap per-block true peak.
 *
 * K-weighting is two Audio EQ Cookbook biquads in series: a high shelf of
 * about +4 dB around 1681 Hz, then a high-pass around 38 Hz. Momentary level
 * is −0.691 + 10·log10 of the mean square over the last 400 ms of weighted
 * samples. This is not gated integrated LUFS.
 */

/** Shelf midpoint and gain that match the BS.1770 pre-filter design. */
const SHELF_HZ = 1681.974450955533;
const SHELF_DB = 3.999843853973347;
const SHELF_Q = 0.7071752369554196;

/** Revised low-frequency B-weighting high-pass. */
const HIGHPASS_HZ = 38.13547087602444;
const HIGHPASS_Q = 0.5003270373238773;

const WINDOW_SEC = 0.4;
const DB_FLOOR = -70;

type Biquad = {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
  z1: number;
  z2: number;
};

export type LoudnessState = {
  readonly sampleRate: number;
  /** High shelf, then high-pass. Coefficients stay put across reset. */
  shelf: Biquad;
  highpass: Biquad;
  /** Squared K-weighted samples. Length is 400 ms at `sampleRate`. */
  energy: Float64Array;
  energyIndex: number;
  energySum: number;
  /** How many ring slots hold a real sample (the rest are unused, not silence). */
  energyCount: number;
  /** Previous input sample, for the cross-block midpoint. */
  prev: number;
  hasPrev: boolean;
};

function designHighShelf(sampleRate: number): Omit<Biquad, "z1" | "z2"> {
  // Robert Bristow-Johnson Audio EQ Cookbook, high-shelf.
  const A = 10 ** (SHELF_DB / 40);
  const w0 = (2 * Math.PI * SHELF_HZ) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * SHELF_Q);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const aPlus = A + 1;
  const aMinus = A - 1;

  const b0 = A * (aPlus + aMinus * cosW + twoSqrtAAlpha);
  const b1 = -2 * A * (aMinus + aPlus * cosW);
  const b2 = A * (aPlus + aMinus * cosW - twoSqrtAAlpha);
  const a0 = aPlus - aMinus * cosW + twoSqrtAAlpha;
  const a1 = 2 * (aMinus - aPlus * cosW);
  const a2 = aPlus - aMinus * cosW - twoSqrtAAlpha;
  const inv = 1 / a0;
  return { b0: b0 * inv, b1: b1 * inv, b2: b2 * inv, a1: a1 * inv, a2: a2 * inv };
}

function designHighPass(sampleRate: number): Omit<Biquad, "z1" | "z2"> {
  // Robert Bristow-Johnson Audio EQ Cookbook, high-pass.
  const w0 = (2 * Math.PI * HIGHPASS_HZ) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * HIGHPASS_Q);
  const b0 = (1 + cosW) / 2;
  const b1 = -(1 + cosW);
  const b2 = (1 + cosW) / 2;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha;
  const inv = 1 / a0;
  return { b0: b0 * inv, b1: b1 * inv, b2: b2 * inv, a1: a1 * inv, a2: a2 * inv };
}

function biquad(coeffs: Omit<Biquad, "z1" | "z2">): Biquad {
  return { ...coeffs, z1: 0, z2: 0 };
}

export function createLoudness(sampleRate: number): LoudnessState {
  const window = Math.max(1, Math.round(sampleRate * WINDOW_SEC));
  return {
    sampleRate,
    shelf: biquad(designHighShelf(sampleRate)),
    highpass: biquad(designHighPass(sampleRate)),
    energy: new Float64Array(window),
    energyIndex: 0,
    energySum: 0,
    energyCount: 0,
    prev: 0,
    hasPrev: false,
  };
}

/** Clears the energy window and filter memory. Coefficients are kept. */
export function resetLoudness(state: LoudnessState): void {
  state.shelf.z1 = 0;
  state.shelf.z2 = 0;
  state.highpass.z1 = 0;
  state.highpass.z2 = 0;
  state.energy.fill(0);
  state.energyIndex = 0;
  state.energySum = 0;
  state.energyCount = 0;
  state.prev = 0;
  state.hasPrev = false;
}

function toMomentary(meanSquare: number): number {
  if (!(meanSquare > 0) || !Number.isFinite(meanSquare)) return DB_FLOOR;
  const db = -0.691 + 10 * Math.log10(meanSquare);
  if (!Number.isFinite(db) || db < DB_FLOOR) return DB_FLOOR;
  return db;
}

function toDbtp(peak: number): number {
  if (!(peak > 0) || !Number.isFinite(peak)) return DB_FLOOR;
  const db = 20 * Math.log10(peak);
  if (!Number.isFinite(db) || db < DB_FLOOR) return DB_FLOOR;
  return db;
}

export function updateLoudness(
  state: LoudnessState,
  samples: Float32Array,
): { momentary: number; peak: number } {
  const shelf = state.shelf;
  const hp = state.highpass;
  let shelfZ1 = shelf.z1;
  let shelfZ2 = shelf.z2;
  let hpZ1 = hp.z1;
  let hpZ2 = hp.z2;

  const energy = state.energy;
  const window = energy.length;
  let index = state.energyIndex;
  let sum = state.energySum;
  let count = state.energyCount;
  let prev = state.prev;
  let hasPrev = state.hasPrev;
  let peak = 0;

  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i] ?? 0;
    const x = Number.isFinite(raw) ? raw : 0;

    const abs = Math.abs(x);
    if (abs > peak) peak = abs;
    // Cheap 2× oversample: linear value halfway to the previous sample.
    if (hasPrev) {
      const mid = Math.abs(prev + x) * 0.5;
      if (mid > peak) peak = mid;
    } else {
      hasPrev = true;
    }
    prev = x;

    const shelved = shelf.b0 * x + shelfZ1;
    shelfZ1 = shelf.b1 * x - shelf.a1 * shelved + shelfZ2;
    shelfZ2 = shelf.b2 * x - shelf.a2 * shelved;

    const weighted = hp.b0 * shelved + hpZ1;
    hpZ1 = hp.b1 * shelved - hp.a1 * weighted + hpZ2;
    hpZ2 = hp.b2 * shelved - hp.a2 * weighted;

    const power = weighted * weighted;
    const stored = Number.isFinite(power) ? power : 0;
    sum += stored - energy[index]!;
    energy[index] = stored;
    if (count < window) count += 1;
    index += 1;
    if (index === window) {
      index = 0;
      sum = 0;
      for (let k = 0; k < window; k++) sum += energy[k]!;
    }
  }

  if (!(sum > 0) || !Number.isFinite(sum)) sum = 0;

  shelf.z1 = shelfZ1;
  shelf.z2 = shelfZ2;
  hp.z1 = hpZ1;
  hp.z2 = hpZ2;
  state.energyIndex = index;
  state.energySum = sum;
  state.energyCount = count;
  state.prev = prev;
  state.hasPrev = hasPrev;

  const meanSquare = count > 0 ? sum / count : 0;
  return { momentary: toMomentary(meanSquare), peak: toDbtp(peak) };
}
