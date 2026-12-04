import { cutoffHz } from "@/studio/color";
import { DRUMS, INSTS, type Project } from "@/studio/types";

const STEPS = 64;

function numbers(row: readonly number[] | undefined): number[] {
  return Array.from({ length: STEPS }, (_, index) => {
    const value = Number(row?.[index] ?? 0);
    return Number.isFinite(value) ? value : 0;
  });
}

function notes(row: readonly { note: string; velocity: number }[] | undefined) {
  return Array.from({ length: STEPS }, (_, index) => {
    const cell = row?.[index];
    const velocity = Number(cell?.velocity);
    return {
      note: typeof cell?.note === "string" ? cell.note : "",
      velocity: Number.isFinite(velocity) ? velocity : 0,
    };
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (ch) => {
    if (ch === "&") return "\u0026amp;";
    if (ch === "<") return "\u0026lt;";
    if (ch === ">") return "\u0026gt;";
    return "\u0026quot;";
  });
}

const PLAYER = `
const song = JSON.parse(document.getElementById("song").textContent || "{}");
const button = document.getElementById("play");
const DRUMS = ["kick", "snare", "hat", "clap", "tom", "perc", "shaker", "cow"];
const INSTS = ["bass", "keys", "strings", "brass"];
let ctx = null;
let bus = null;
let noiseBuf = null;
let timer = 0;
let nextTime = 0;
let step = 0;
let playing = false;

function hz(note) {
  const match = String(note || "").trim().match(/^([A-Ga-g])([#b])?(-?[0-9]+)$/);
  if (!match) return 0;
  const pc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  let semi = pc[match[1].toLowerCase()];
  if (match[2] === "#") semi += 1;
  if (match[2] === "b") semi -= 1;
  const midi = (Number(match[3]) + 1) * 12 + semi;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function ensure() {
  if (ctx) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  ctx = new Audio();
  bus = ctx.createGain();
  bus.gain.value = 0.7;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 12;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.18;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = Number(song.cutoff) > 0 ? Number(song.cutoff) : 16000;
  const curve = new Float32Array(256);
  const drive = Math.max(0, Math.min(1, Number(song.drive) || 0));
  for (let i = 0; i < 256; i++) {
    const x = i / 128 - 1;
    curve[i] = drive <= 0.001 ? x : Math.tanh(x * (1 + drive * 8));
  }
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;
  bus.connect(comp);
  comp.connect(tone);
  tone.connect(shaper);
  shaper.connect(ctx.destination);
  const length = ctx.sampleRate * 2;
  noiseBuf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
}

function env(time, peak, dur, attack) {
  const gain = ctx.createGain();
  const top = Math.max(0.001, peak);
  const a = Math.max(0.001, Math.min(attack || 0.004, dur * 0.45));
  const end = time + Math.max(dur, a + 0.02);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(top, time + a);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  gain.connect(bus);
  return gain;
}

function tone(type, freq, time, peak, dur, lp, attack) {
  if (!(freq > 0)) return;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, time);
  const gain = env(time, peak, dur, attack);
  if (lp) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(lp, time);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }
  osc.start(time);
  osc.stop(time + dur + 0.05);
}

function noise(time, dur, peak, hp) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const gain = env(time, peak, dur, 0.001);
  if (hp) {
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(hp, time);
    src.connect(filter);
    filter.connect(gain);
  } else {
    src.connect(gain);
  }
  const room = Math.max(0, noiseBuf.duration - dur - 0.02);
  src.start(time, Math.random() * room);
  src.stop(time + dur + 0.03);
}

function kick(time, velocity) {
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(150, time);
  osc.frequency.exponentialRampToValueAtTime(48, time + 0.08);
  osc.connect(env(time, 0.9 * velocity, 0.18, 0.002));
  osc.start(time);
  osc.stop(time + 0.22);
}

function tom(time, velocity) {
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(170, time);
  osc.frequency.exponentialRampToValueAtTime(78, time + 0.1);
  osc.connect(env(time, 0.48 * velocity, 0.2, 0.002));
  osc.start(time);
  osc.stop(time + 0.24);
}

function playDrum(id, time, velocity) {
  if (!(velocity > 0)) return;
  if (id === "kick") kick(time, velocity);
  else if (id === "snare") noise(time, 0.14, 0.45 * velocity, 0);
  else if (id === "hat") noise(time, 0.035, 0.18 * velocity, 7000);
  else if (id === "shaker") noise(time, 0.05, 0.12 * velocity, 4200);
  else if (id === "clap") {
    noise(time, 0.03, 0.36 * velocity, 1000);
    noise(time + 0.012, 0.04, 0.24 * velocity, 1000);
    noise(time + 0.026, 0.08, 0.16 * velocity, 1000);
  } else if (id === "tom") tom(time, velocity);
  else if (id === "perc") tone("sine", 990, time, 0.3 * velocity, 0.06, 0, 0.001);
  else if (id === "cow") {
    tone("sine", 587, time, 0.18 * velocity, 0.13, 0, 0.001);
    tone("sine", 845, time, 0.12 * velocity, 0.11, 0, 0.001);
  }
}

function playInst(id, cell, time, kick) {
  if (!cell || !cell.note || !(cell.velocity > 0)) return;
  const freq = hz(cell.note);
  let velocity = cell.velocity;
  if (!(freq > 0)) return;
  if ((id === "bass" || id === "keys" || id === "strings") && Number(song.pump) > 0 && kick > 0.12) {
    velocity *= 1 - Math.min(0.82, Number(song.pump) * kick);
  }
  if (id === "bass") tone("square", freq, time, 0.22 * velocity, 0.18, 0, 0.005);
  else if (id === "keys") tone("triangle", freq, time, 0.2 * velocity, 0.26, 0, 0.004);
  else if (id === "strings") tone("sawtooth", freq, time, 0.11 * velocity, 0.42, 1400, 0.05);
  else if (id === "brass") tone("square", freq, time, 0.15 * velocity, 0.22, 1600, 0.02);
}

function patternSteps() {
  const bars = song.bars === 2 || song.bars === 4 ? song.bars : 1;
  return bars * 16;
}

function schedule(time, index) {
  for (let i = 0; i < DRUMS.length; i++) {
    const id = DRUMS[i];
    const lane = song[id] || [];
    playDrum(id, time, lane[index] || 0);
  }
  for (let i = 0; i < INSTS.length; i++) {
    const id = INSTS[i];
    const lane = song[id] || [];
    const kickLane = song.kick || [];
    playInst(id, lane[index], time, kickLane[index] || 0);
  }
}

function tick() {
  if (!playing || !ctx) return;
  const bpm = song.bpm > 0 ? song.bpm : 96;
  const stepDur = 60 / bpm / 4;
  const len = patternSteps();
  if (nextTime < ctx.currentTime) {
    const skip = Math.floor((ctx.currentTime - nextTime) / stepDur);
    step = (step + skip) % len;
    nextTime += skip * stepDur;
  }
  while (nextTime < ctx.currentTime + 0.12) {
    schedule(nextTime, step);
    step = (step + 1) % len;
    nextTime += stepDur;
  }
  timer = setTimeout(tick, 25);
}

function start() {
  ensure();
  void ctx.resume();
  step = 0;
  nextTime = ctx.currentTime + 0.05;
  playing = true;
  button.textContent = "Stop";
  tick();
}

function stop() {
  playing = false;
  clearTimeout(timer);
  const closing = ctx;
  ctx = null;
  bus = null;
  noiseBuf = null;
  if (closing) void closing.close();
  button.textContent = "Play";
}

button.addEventListener("click", function () {
  if (playing) stop();
  else start();
});
`;

/** Listen-only HTML bounce. The page has no network and no libraries. */
export function buildShareHtml(project: Project): string {
  const song = {
    name: project.name,
    bpm: project.bpm,
    bars: project.bars,
    ...Object.fromEntries(DRUMS.map((id) => [id, numbers(project.drums[id])])),
    ...Object.fromEntries(INSTS.map((id) => [id, notes(project.melodies[id])])),
    drive: project.color?.drive ?? 0,
    cutoff: cutoffHz(project.color?.cutoff ?? 1),
    pump: project.color?.pump ?? 0,
  };
  const json = JSON.stringify(song).replace(/</g, "\\u003c");
  const title = escapeHtml(project.name);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    background: #0c0d10;
    color: #f3eee6;
    font: 16px/1.45 system-ui, sans-serif;
  }
  main { text-align: center; padding: 32px 20px; }
  h1 { margin: 0 0 20px; font-size: 1.5rem; font-weight: 560; }
  button {
    border: 0;
    border-radius: 999px;
    background: #e09a4e;
    color: #0c0d10;
    padding: 0.8rem 2rem;
    font: 600 1rem/1 system-ui, sans-serif;
    cursor: pointer;
  }
  p { margin: 18px 0 0; font-size: 0.85rem; }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <button id="play" type="button">Play</button>
  <p>Listen-only bounce. No account.</p>
</main>
<script id="song" type="application/json">${json}</script>
<script>${PLAYER}</script>
</body>
</html>
`;
}
