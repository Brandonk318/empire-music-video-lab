import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stripVocalSamples } from "./vocal-strip.ts";

const RATE = 44100;

function tone(freq: number, seconds = 1, amp = 0.4): Float32Array {
  const n = Math.floor(RATE * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / RATE);
  return out;
}

function mix(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts[0]?.length ?? 0);
  for (const part of parts) {
    for (let i = 0; i < out.length; i++) out[i] += part[i] ?? 0;
  }
  return out;
}

function corr(a: Float32Array, b: Float32Array): number {
  const skip = 4000;
  const n = Math.min(a.length, b.length) - skip;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[skip + i] ?? 0;
    meanB += b[skip + i] ?? 0;
  }
  meanA /= n;
  meanB /= n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = (a[skip + i] ?? 0) - meanA;
    const db = (b[skip + i] ?? 0) - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  return denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
}

function rms(data: Float32Array): number {
  const skip = 8000;
  let sum = 0;
  let count = 0;
  for (let i = skip; i < data.length; i += 4) {
    const sample = data[i] ?? 0;
    sum += sample * sample;
    count++;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

describe("stripVocalSamples", () => {
  const vocal = tone(880);
  const bass = tone(80, 1, 0.5);
  const side = tone(440, 1, 0.35);
  const air = tone(8000, 1, 0.25);
  const left = mix([vocal, bass, side, air]);
  const right = mix([vocal, bass, side.map((sample) => -sample), air]);

  it("cancels a center vocal and keeps bass and sides", async () => {
    const out = await stripVocalSamples(left, right, RATE, 1, "center");
    const mid = mix([out.left, out.right]).map((sample) => sample * 0.5);
    const sides = mix([out.left, out.right.map((sample) => -sample)]).map((sample) => sample * 0.5);
    assert.equal(out.mono, false);
    assert.ok(Math.abs(corr(mid, vocal)) < 0.08, `vocal remained ${corr(mid, vocal)}`);
    assert.ok(Math.abs(corr(mid, bass)) > 0.15, `bass lost ${corr(mid, bass)}`);
    assert.ok(rms(sides) > 0.05, `side energy ${rms(sides)}`);
  });

  it("leaves a mono file alone in center mode", async () => {
    const mono = mix([vocal, bass]);
    const before = mono[1000];
    const out = await stripVocalSamples(mono, mono, RATE, 1, "center");
    assert.equal(out.mono, true);
    assert.equal(out.left[1000], before);
    assert.equal(mono[1000], before);
  });

  it("thins center and side vocals in words mode and keeps bass and air", async () => {
    const out = await stripVocalSamples(left, right, RATE, 0.82, "words");
    const midIn = mix([left, right]).map((sample) => sample * 0.5);
    const midOut = mix([out.left, out.right]).map((sample) => sample * 0.5);
    const sideOut = mix([out.left, out.right.map((sample) => -sample)]).map((sample) => sample * 0.5);
    assert.equal(out.mono, false);
    assert.ok(Math.abs(corr(midOut, vocal)) < 0.2, `center vocal ${corr(midOut, vocal)}`);
    assert.ok(rms(sideOut) < rms(side) * 0.45, `side vocal ${rms(sideOut)} vs ${rms(side)}`);
    assert.ok(Math.abs(corr(midOut, bass)) > 0.5, `bass ${corr(midOut, bass)}`);
    assert.ok(Math.abs(corr(midOut, air)) > Math.abs(corr(midIn, air)) * 0.45, `air ${corr(midOut, air)}`);
    assert.equal(left[1000], mix([vocal, bass, side, air])[1000]);
  });

  it("thins a mono vocal without wiping the bass", async () => {
    const mono = mix([vocal, bass]);
    const out = await stripVocalSamples(mono, new Float32Array(mono), RATE, 1, "words");
    assert.equal(out.mono, true);
    assert.ok(Math.abs(corr(out.left, vocal)) < 0.2, `mono vocal ${corr(out.left, vocal)}`);
    assert.ok(Math.abs(corr(out.left, bass)) > 0.5, `mono bass ${corr(out.left, bass)}`);
    assert.equal(mono[500], mix([vocal, bass])[500]);
  });

  it("copies the song when the strip amount is zero", async () => {
    const out = await stripVocalSamples(left, right, RATE, 0, "words");
    assert.equal(out.left[200], left[200]);
    assert.equal(out.right[200], right[200]);
  });
});
