import * as Tone from "tone";
import { stageClock } from "@/studio/stage-clock";
import { encodeWav } from "@/audio/wav-encode";
import { createLoudness, resetLoudness, updateLoudness, type LoudnessState } from "@/audio/loudness";
import { createSpace, type SpaceChain } from "@/audio/space";
import { stripVocalSamples, type StripMode } from "@/audio/vocal-strip";
import { cutoffHz, distortionOf } from "@/studio/color";
import { followBar, type FollowMode } from "@/studio/follow";
import { classifyHit, detectPitch, nearestNote } from "@/studio/theory";
import {
  CHANNELS,
  DRUMS,
  GM_DRUM,
  INSTS,
  type ChannelId,
  type DrumId,
  type InstId,
  type KitId,
  type Project,
} from "@/studio/types";

export const levels = new Float32Array(8);

type Strip = {
  eq: Tone.EQ3;
  comp: Tone.Compressor;
  channel: Tone.Channel;
  analyser: Tone.Analyser;
};

type Capture = {
  print: boolean;
  onDrum: (id: DrumId, velocity: number) => void;
  onNote: (note: string, velocity: number) => void;
};

const noop = () => undefined;

let booted = false;
let current: Project | null = null;
let step = 0;
let loopId: number | null = null;
let loopBar: number | null = null;
let followMode: FollowMode = "stay";
let loopBarListener: ((bar: number | null) => void) | null = null;
let stepHandler: ((step: number) => void) | null = null;
let driveFx: Tone.Distortion | null = null;
let toneFilter: Tone.Filter | null = null;
let player: Tone.GrainPlayer | null = null;
let sourceBuffer: AudioBuffer | null = null;
let tapeTempo = 1;
let tapePitch = 0;
let samplePeaks: number[] = [];
let recorderDest: MediaStreamAudioDestinationNode | null = null;
let micStop: (() => void) | null = null;
let recentPeak = 0;
let clickOn = false;
let clickSynth: Tone.MembraneSynth | null = null;
let space: SpaceChain | null = null;
let loudness: LoudnessState | null = null;
let meterReadout = { momentary: -70, peak: -70 };

const capture: Capture = { print: false, onDrum: noop, onNote: noop };

const strips = {} as Record<ChannelId, Strip>;
const drumVoices = {} as Record<DrumId, (time: number, velocity: number, kit: KitId) => void>;
const instSynths = {} as Record<InstId, Tone.PolySynth | Tone.MonoSynth>;
const samplers: Partial<Record<InstId | "vox", Tone.Sampler>> = {};

let masterEq: Tone.EQ3 | null = null;
let masterComp: Tone.Compressor | null = null;
let masterVol: Tone.Volume | null = null;
let limiter: Tone.Limiter | null = null;
let masterAnalyser: Tone.Analyser | null = null;
let vox: {
  sing: (time: number, note: string, vowel: [number, number], duration: number) => void;
  hush: (time: number) => void;
} | null = null;

const VOWELS: Record<string, [number, number]> = {
  a: [780, 1150],
  e: [450, 2100],
  i: [310, 2600],
  o: [520, 900],
  u: [340, 760],
};

function vowelFor(word: string): [number, number] {
  const value = word.toLowerCase();
  if (/[o]/.test(value) && !/[aei]/.test(value)) return VOWELS.o;
  if (value.includes("u") && !value.includes("a")) return VOWELS.u;
  if (value.includes("i") || value.includes("e")) return VOWELS.e;
  if (value.includes("o")) return VOWELS.o;
  return VOWELS.a;
}

function connectOut(node: { disconnect: () => void; connect: (dest: Tone.ToneAudioNode) => void }, dest: Tone.ToneAudioNode) {
  node.disconnect();
  node.connect(dest);
}

function makeStrip(volume: number, dest: Tone.ToneAudioNode): Strip {
  const eq = new Tone.EQ3({ low: 0, mid: 0, high: 0 });
  const comp = new Tone.Compressor({ threshold: -22, ratio: 2, attack: 0.012, release: 0.22 });
  const channel = new Tone.Channel({ volume, pan: 0 });
  const analyser = new Tone.Analyser("waveform", 256);
  eq.connect(comp);
  comp.connect(channel);
  channel.connect(dest);
  channel.connect(analyser);
  return { eq, comp, channel, analyser };
}

function joinFloats(chunks: Float32Array[]): Float32Array {
  let length = 0;
  for (const chunk of chunks) length += chunk.length;
  const joined = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}

function rmsOf(analyser: Tone.Analyser): number {
  const value = analyser.getValue();
  const data = value instanceof Float32Array ? value : value[0];
  if (!data?.length) return 0;
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / data.length);
}

function buildDrums(dest: Tone.ToneAudioNode) {
  const kick = new Tone.MembraneSynth({
    pitchDecay: 0.045,
    octaves: 5.5,
    oscillator: { type: "sine" },
    envelope: { attack: 0.001, decay: 0.38, sustain: 0, release: 0.14 },
  });
  kick.volume.value = -4;
  connectOut(kick, dest);

  const snareBody = new Tone.MembraneSynth({
    pitchDecay: 0.012,
    octaves: 2.2,
    envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.05 },
  });
  snareBody.volume.value = -8;
  const snareNoise = new Tone.NoiseSynth({
    noise: { type: "white" },
    envelope: { attack: 0.001, decay: 0.16, sustain: 0 },
  });
  snareNoise.volume.value = -8;
  connectOut(snareBody, dest);
  connectOut(snareNoise, dest);

  const hatFilter = new Tone.Filter(7000, "highpass");
  hatFilter.connect(dest);
  const hat = new Tone.NoiseSynth({
    noise: { type: "white" },
    envelope: { attack: 0.001, decay: 0.045, sustain: 0 },
  });
  hat.volume.value = -14;
  hat.disconnect();
  hat.connect(hatFilter);

  const clapFilter = new Tone.Filter({ type: "bandpass", frequency: 1800, Q: 0.8 });
  clapFilter.connect(dest);
  const clap = new Tone.NoiseSynth({
    noise: { type: "white" },
    envelope: { attack: 0.001, decay: 0.12, sustain: 0 },
  });
  clap.volume.value = -10;
  clap.disconnect();
  clap.connect(clapFilter);

  const tom = new Tone.MembraneSynth({
    pitchDecay: 0.03,
    octaves: 3,
    envelope: { attack: 0.001, decay: 0.22, sustain: 0, release: 0.08 },
  });
  tom.volume.value = -6;
  connectOut(tom, dest);

  const rim = new Tone.MetalSynth({
    envelope: { attack: 0.001, decay: 0.07, release: 0.02 },
    harmonicity: 5.1,
    modulationIndex: 18,
    resonance: 4200,
    octaves: 1.2,
  });
  rim.volume.value = -16;
  connectOut(rim, dest);

  const shakeFilter = new Tone.Filter(5000, "highpass");
  shakeFilter.connect(dest);
  const shaker = new Tone.NoiseSynth({
    noise: { type: "pink" },
    envelope: { attack: 0.001, decay: 0.05, sustain: 0 },
  });
  shaker.volume.value = -16;
  shaker.disconnect();
  shaker.connect(shakeFilter);

  const bellA = new Tone.Synth({
    oscillator: { type: "square" },
    envelope: { attack: 0.001, decay: 0.14, sustain: 0, release: 0.04 },
  });
  const bellB = new Tone.Synth({
    oscillator: { type: "square" },
    envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.03 },
  });
  bellA.volume.value = -16;
  bellB.volume.value = -18;
  connectOut(bellA, dest);
  connectOut(bellB, dest);

  drumVoices.kick = (time, velocity, kit) => {
    const note = kit === "tight" ? "C2" : kit === "room" ? "F1" : "C1";
    kick.triggerAttackRelease(note, kit === "tight" ? "32n" : "8n", time, Math.max(0.2, velocity));
  };
  drumVoices.snare = (time, velocity, kit) => {
    snareBody.triggerAttackRelease(kit === "room" ? "A2" : "E2", "16n", time, velocity * 0.7);
    snareNoise.triggerAttackRelease(kit === "tight" ? "32n" : "16n", time, velocity * 0.75);
  };
  drumVoices.hat = (time, velocity) => {
    hat.triggerAttackRelease("32n", time, Math.max(0.15, velocity));
  };
  drumVoices.clap = (time, velocity) => {
    clap.triggerAttackRelease("32n", time, velocity);
    clap.triggerAttackRelease("32n", time + 0.012, velocity * 0.7);
    clap.triggerAttackRelease("32n", time + 0.024, velocity * 0.4);
  };
  drumVoices.tom = (time, velocity, kit) => {
    tom.triggerAttackRelease(kit === "tight" ? "A2" : "E2", "8n", time, velocity);
  };
  drumVoices.perc = (time, velocity) => {
    rim.triggerAttackRelease("C5", "32n", time, velocity);
  };
  drumVoices.shaker = (time, velocity) => {
    shaker.triggerAttackRelease("32n", time, Math.max(0.2, velocity));
  };
  drumVoices.cow = (time, velocity) => {
    bellA.triggerAttackRelease("G5", "32n", time, velocity);
    bellB.triggerAttackRelease("C6", "32n", time, velocity * 0.65);
  };
}

function buildInstruments() {
  const bass = new Tone.MonoSynth({
    oscillator: { type: "square" },
    filter: { Q: 2, type: "lowpass", rolloff: -24 },
    envelope: { attack: 0.01, decay: 0.18, sustain: 0.35, release: 0.18 },
    filterEnvelope: { attack: 0.008, decay: 0.14, sustain: 0.2, release: 0.16, baseFrequency: 90, octaves: 2.4 },
  });
  bass.volume.value = -4;
  bass.connect(strips.bass.eq);

  const keys = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.005, decay: 0.16, sustain: 0.22, release: 0.28 },
  });
  keys.volume.value = -8;
  keys.connect(strips.keys.eq);

  const strings = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "sawtooth" },
    envelope: { attack: 0.18, decay: 0.2, sustain: 0.7, release: 0.45 },
  });
  strings.volume.value = -12;
  strings.connect(strips.strings.eq);

  const brass = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "square" },
    envelope: { attack: 0.04, decay: 0.14, sustain: 0.45, release: 0.18 },
  });
  brass.volume.value = -10;
  brass.connect(strips.brass.eq);

  instSynths.bass = bass;
  instSynths.keys = keys;
  instSynths.strings = strings;
  instSynths.brass = brass;
}

function buildVox(dest: Tone.ToneAudioNode) {
  const osc = new Tone.Oscillator({ type: "sawtooth", volume: -18 });
  const f1 = new Tone.Filter({ type: "bandpass", frequency: 800, Q: 7 });
  const f2 = new Tone.Filter({ type: "bandpass", frequency: 1200, Q: 6 });
  const gain = new Tone.Gain(0);
  osc.connect(f1);
  osc.connect(f2);
  f1.connect(gain);
  f2.connect(gain);
  gain.connect(dest);
  osc.start();
  vox = {
    sing(time, note, vowel, duration) {
      osc.frequency.setValueAtTime(Tone.Frequency(note).toFrequency(), time);
      f1.frequency.setValueAtTime(vowel[0], time);
      f2.frequency.setValueAtTime(vowel[1], time);
      gain.gain.cancelScheduledValues(time);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.28, time + 0.03);
      gain.gain.linearRampToValueAtTime(0.0001, time + Math.max(0.08, duration * 0.92));
    },
    hush(time) {
      gain.gain.cancelScheduledValues(time);
      gain.gain.setValueAtTime(0.0001, time);
    },
  };
}

function applyMix(project: Project) {
  if (!masterEq || !masterComp || !masterVol || !limiter) return;
  for (const id of CHANNELS) {
    const mix = project.mix[id];
    const strip = strips[id];
    if (!mix || !strip) continue;
    strip.channel.volume.value = mix.volume;
    strip.channel.pan.value = mix.pan;
    strip.channel.mute = mix.mute;
    strip.channel.solo = mix.solo;
    strip.eq.low.value = mix.eq.low;
    strip.eq.mid.value = mix.eq.mid;
    strip.eq.high.value = mix.eq.high;
    strip.comp.threshold.value = mix.comp.threshold;
    strip.comp.ratio.value = mix.comp.ratio;
    strip.comp.attack.value = mix.comp.attack;
    strip.comp.release.value = mix.comp.release;
  }
  masterEq.low.value = project.master.low;
  masterEq.mid.value = project.master.mid;
  masterEq.high.value = project.master.high;
  masterComp.threshold.value = project.master.threshold;
  masterComp.ratio.value = project.master.ratio;
  masterVol.volume.value = project.master.gain;
  limiter.threshold.value = project.master.limit;
  space?.set(project.space?.delay ?? 0, project.space?.feedback ?? 0.32, project.space?.room ?? 0);
  const color = project.color ?? { drive: 0, cutoff: 1, pump: 0 };
  if (driveFx) {
    driveFx.distortion = distortionOf(color.drive);
    driveFx.wet.value = color.drive > 0.001 ? 1 : 0;
  }
  if (toneFilter) toneFilter.frequency.value = cutoffHz(color.cutoff);
  const transport = Tone.getTransport();
  transport.bpm.value = project.bpm;
  transport.swing = project.swing;
  transport.swingSubdivision = "8n";
}

function triggerInst(inst: InstId, note: string, velocity: number, time: number, duration: string) {
  const sampler = samplers[inst];
  if (sampler?.loaded) sampler.triggerAttackRelease(note, duration, time, velocity);
  else instSynths[inst]?.triggerAttackRelease(note, duration, time, velocity);
}

function singAt(project: Project, index: number, time: number) {
  if (!project.sing || !vox) return;
  const cell = project.melodies.keys[index];
  if (!cell?.note) return;
  const words = project.lyrics.split(/\s+/).filter(Boolean);
  const word = words.length ? words[index % words.length]! : "ah";
  const duration = Tone.Time("16n").toSeconds();
  if (samplers.vox?.loaded) samplers.vox.triggerAttackRelease(cell.note, "16n", time, 0.7);
  else vox.sing(time, cell.note, vowelFor(word), duration);
}

function scheduleLoop() {
  const transport = Tone.getTransport();
  if (loopId != null) transport.clear(loopId);
  step = 0;
  loopId = transport.scheduleRepeat((time) => {
    const project = current;
    if (!project) return;
    const songLen = Math.max(1, project.bars * 16);
    const barCount = Math.max(1, project.bars);
    const held = loopBar == null ? null : ((loopBar % barCount) + barCount) % barCount;
    const index = held == null ? step % songLen : held * 16 + (step % 16);
    for (const id of DRUMS) {
      const velocity = project.drums[id][index] ?? 0;
      if (velocity > 0) {
        drumVoices[id]?.(time, velocity, project.kit);
        const hitAt = DRUMS.indexOf(id);
        if (hitAt >= 0) {
          Tone.getDraw().schedule(() => {
            stageClock.hits[hitAt] = Math.max(stageClock.hits[hitAt] ?? 0, velocity);
          }, time);
        }
      }
    }
    const pump = project.color?.pump ?? 0;
    if (pump > 0.001) {
      const kick = project.drums.kick[index] ?? 0;
      const depth = kick > 0.12 ? -12 * pump * kick : 0;
      for (const id of ["bass", "keys", "strings"] as const) {
        const strip = strips[id];
        const base = project.mix[id]?.volume ?? 0;
        if (!strip) continue;
        strip.channel.volume.cancelScheduledValues(time);
        strip.channel.volume.setValueAtTime(base, time);
        strip.channel.volume.linearRampToValueAtTime(base + depth, time + 0.012);
        strip.channel.volume.linearRampToValueAtTime(base, time + 0.14);
      }
    }
    for (const inst of INSTS) {
      const cell = project.melodies[inst][index];
      if (!cell?.note) continue;
      const duration = inst === "strings" ? "8n" : "16n";
      triggerInst(inst, cell.note, cell.velocity || 0.7, time, duration);
    }
    singAt(project, index, time);
    if (clickOn && clickSynth && index % 4 === 0) {
      const downbeat = index % 16 === 0;
      clickSynth.triggerAttackRelease(downbeat ? "C6" : "G5", "32n", time, downbeat ? 0.5 : 0.24);
    }
    if (held != null && followMode !== "stay" && index % 16 === 15) {
      loopBar = followBar(Math.floor(index / 16), project.bars, followMode);
      const jumped = loopBar;
      Tone.getDraw().schedule(() => {
        loopBarListener?.(jumped);
      }, time);
    }
    const shown = index;
    step = index + 1;
    Tone.getDraw().schedule(() => {
      stageClock.step = shown;
      stageClock.counting = 0;
      stepHandler?.(shown);
    }, time);
  }, "16n");
  if (transport.state !== "started") transport.start();
}

function buildGraph() {
  masterEq = new Tone.EQ3(0, 0, 0);
  masterComp = new Tone.Compressor({ threshold: -16, ratio: 2.4, attack: 0.01, release: 0.25 });
  masterVol = new Tone.Volume(-3);
  limiter = new Tone.Limiter(-1.2);
  masterAnalyser = new Tone.Analyser("waveform", 512);
  masterEq.connect(masterComp);
  driveFx = new Tone.Distortion({ distortion: 0, wet: 0, oversample: "2x" });
  toneFilter = new Tone.Filter({ type: "lowpass", frequency: 16000, rolloff: -12, Q: 0.7 });
  masterComp.connect(driveFx);
  driveFx.connect(toneFilter);
  toneFilter.connect(masterVol);
  masterVol.connect(limiter);
  masterVol.connect(masterAnalyser);
  limiter.toDestination();

  for (const id of CHANNELS) {
    const volumes: Record<ChannelId, number> = {
      drums: -2,
      bass: -4,
      keys: -8,
      strings: -14,
      brass: -10,
      vox: -8,
      sample: -6,
    };
    strips[id] = makeStrip(volumes[id], masterEq);
  }
  buildDrums(strips.drums.eq);
  buildInstruments();
  buildVox(strips.vox.eq);
  player = new Tone.GrainPlayer({ grainSize: 0.22, overlap: 0.1 });
  player.connect(strips.sample.eq);
  clickSynth = new Tone.MembraneSynth({
    pitchDecay: 0.008,
    octaves: 2,
    envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
  }).connect(limiter);
  clickSynth.volume.value = -18;
}

export const engine = {
  levels,
  peaks: () => samplePeaks,
  seconds: () => (booted ? Tone.getTransport().seconds : 0),
  setStepHandler(handler: (next: number) => void) {
    stepHandler = handler;
  },
  setCapture(next: Partial<Capture>) {
    if (typeof next.print === "boolean") capture.print = next.print;
    if (next.onDrum) capture.onDrum = next.onDrum;
    if (next.onNote) capture.onNote = next.onNote;
  },
  sync(project: Project) {
    current = project;
    if (!booted) return;
    applyMix(project);
  },
  setClick(on: boolean) {
    clickOn = on;
  },
  setLoopBar(bar: number | null) {
    loopBar = bar == null || !Number.isFinite(bar) ? null : Math.max(0, Math.floor(bar));
    loopBarListener?.(loopBar);
  },
  setFollow(mode: FollowMode) {
    followMode = mode;
  },
  onLoopBar(listener: (bar: number | null) => void) {
    loopBarListener = listener;
  },
  loudness() {
    return meterReadout;
  },
  async boot() {
    if (!booted) {
      await Tone.start();
      buildGraph();
      booted = true;
      loudness = createLoudness(Tone.getContext().sampleRate);
      if (limiter) {
        try {
          space = await createSpace(limiter);
          masterVol?.connect(space.input);
        } catch {
          space = null;
        }
      }
    }
    if (current) applyMix(current);
  },
  async play(opts?: { countIn?: boolean }) {
    await this.boot();
    if (player?.loaded && player.state !== "started") {
      player.loop = true;
      player.playbackRate = tapeTempo;
      player.detune = tapePitch * 100;
      player.start();
    }
    const transport = Tone.getTransport();
    if (loopId != null) {
      transport.clear(loopId);
      loopId = null;
    }
    transport.stop();
    transport.cancel(0);
    transport.position = 0;
    step = 0;
    if (opts?.countIn) {
      for (let quarter = 0; quarter < 4; quarter++) {
        const beat = quarter;
        transport.schedule((time) => {
          clickSynth?.triggerAttackRelease(beat === 0 ? "C6" : "G5", "32n", time, beat === 0 ? 0.55 : 0.28);
          Tone.getDraw().schedule(() => {
            stageClock.counting = 4 - beat;
          }, time);
        }, `0:${beat}:0`);
      }
      transport.schedule(() => {
        scheduleLoop();
      }, "1:0:0");
    } else {
      scheduleLoop();
    }
    if (transport.state !== "started") transport.start();
  },
  stop() {
    if (!booted) return;
    const transport = Tone.getTransport();
    transport.cancel(0);
    if (loopId != null) {
      transport.clear(loopId);
      loopId = null;
    }
    transport.stop();
    transport.position = 0;
    step = 0;
    stageClock.step = 0;
    stageClock.counting = 0;
    if (loudness) {
      resetLoudness(loudness);
      meterReadout = { momentary: -70, peak: -70 };
    }
    if (player && player.state === "started") player.stop();
    vox?.hush(Tone.now());
  },
  async previewDrum(id: DrumId) {
    await this.boot();
    drumVoices[id]?.(Tone.now(), 0.95, current?.kit ?? "analog");
    const hitAt = DRUMS.indexOf(id);
    if (hitAt >= 0) stageClock.hits[hitAt] = 1;
  },
  async previewNote(inst: InstId, note: string) {
    await this.boot();
    triggerInst(inst, note, 0.8, Tone.now(), "8n");
  },
  tickMeters() {
    if (!booted || !masterAnalyser) {
      for (let i = 0; i < levels.length; i++) levels[i] *= 0.86;
      return;
    }
    CHANNELS.forEach((id, index) => {
      const value = rmsOf(strips[id].analyser);
      levels[index] = levels[index] * 0.62 + value * 0.38;
    });
    const master = rmsOf(masterAnalyser);
    levels[7] = levels[7] * 0.62 + master * 0.38;
    if (master > recentPeak) recentPeak = master;
    else recentPeak *= 0.995;
    for (let i = 0; i < stageClock.hits.length; i++) stageClock.hits[i] *= 0.86;
    if (loudness) {
      const waveform = masterAnalyser.getValue();
      if (waveform instanceof Float32Array) meterReadout = updateLoudness(loudness, waveform);
    }
  },
  balanceGain(): number | null {
    if (recentPeak < 0.02) return null;
    const db = 20 * Math.log10(recentPeak);
    return Math.max(-18, Math.min(6, -8 - db));
  },
  async decodeFile(data: ArrayBuffer) {
    await this.boot();
    const context = Tone.getContext().rawContext as AudioContext;
    return context.decodeAudioData(data.slice(0));
  },
  async loadSample(buffer: AudioBuffer, opts?: { keepSource?: boolean }) {
    await this.boot();
    if (!player) return;
    if (!opts?.keepSource) {
      sourceBuffer = buffer;
      tapeTempo = 1;
      tapePitch = 0;
    }
    const wasPlaying = player.state === "started";
    if (wasPlaying) player.stop();
    player.buffer = new Tone.Buffer(buffer);
    player.loop = true;
    player.playbackRate = tapeTempo;
    player.detune = tapePitch * 100;
    const data = buffer.getChannelData(0);
    const buckets = 64;
    const size = Math.max(1, Math.floor(data.length / buckets));
    const peaks: number[] = [];
    for (let i = 0; i < buckets; i++) {
      let max = 0;
      const start = i * size;
      for (let j = 0; j < size; j += 8) max = Math.max(max, Math.abs(data[start + j] ?? 0));
      peaks.push(max);
    }
    samplePeaks = peaks;
    if (wasPlaying || Tone.getTransport().state === "started") player.start();
  },
  sourceAudio() {
    return sourceBuffer;
  },
  setTapeTune(tempo: number, pitch: number) {
    tapeTempo = Math.min(1.08, Math.max(0.92, Number.isFinite(tempo) ? tempo : 1));
    tapePitch = Math.min(3, Math.max(-3, Math.round(Number.isFinite(pitch) ? pitch : 0)));
    if (!player?.loaded) return;
    player.playbackRate = tapeTempo;
    player.detune = tapePitch * 100;
  },
  async stripTape(amount: number, mode: StripMode = "center") {
    await this.boot();
    if (!sourceBuffer) throw new Error("Load a song first.");
    const right = sourceBuffer.numberOfChannels > 1 ? sourceBuffer.getChannelData(1) : sourceBuffer.getChannelData(0);
    const channels = await stripVocalSamples(sourceBuffer.getChannelData(0), right, sourceBuffer.sampleRate, amount, mode);
    const context = Tone.getContext().rawContext as AudioContext;
    const buffer = context.createBuffer(2, channels.left.length, sourceBuffer.sampleRate);
    buffer.copyToChannel(new Float32Array(channels.left), 0);
    buffer.copyToChannel(new Float32Array(channels.right), 1);
    await this.loadSample(buffer, { keepSource: true });
    return { mono: channels.mono, mode };
  },
  async restoreTape() {
    await this.boot();
    if (!sourceBuffer) throw new Error("Load a song first.");
    await this.loadSample(sourceBuffer, { keepSource: true });
  },
  async loadSoundfont(which: "piano" | "strings" | "trumpet" | "choir") {
    await this.boot();
    const table = {
      piano: { base: "https://gleitz.github.io/midi-js-soundfonts/MusyngKite/acoustic_grand_piano-mp3/", target: "keys" as const, notes: ["A1", "C2", "E2", "G2", "C3", "E3", "G3", "C4", "E4", "G4", "C5"] },
      strings: { base: "https://gleitz.github.io/midi-js-soundfonts/MusyngKite/string_ensemble_1-mp3/", target: "strings" as const, notes: ["C3", "E3", "G3", "C4", "E4", "G4", "C5"] },
      trumpet: { base: "https://gleitz.github.io/midi-js-soundfonts/MusyngKite/trumpet-mp3/", target: "brass" as const, notes: ["C3", "E3", "G3", "C4", "E4", "G4", "C5"] },
      choir: { base: "https://gleitz.github.io/midi-js-soundfonts/MusyngKite/choir_aahs-mp3/", target: "vox" as const, notes: ["C3", "E3", "G3", "C4", "E4", "G4", "C5"] },
    };
    const spec = table[which];
    const urls = Object.fromEntries(spec.notes.map((note) => [note, `${note}.mp3`]));
    const sampler = await new Promise<Tone.Sampler>((resolve, reject) => {
      const next = new Tone.Sampler({
        urls,
        baseUrl: spec.base,
        onload: () => resolve(next),
        onerror: (error) => reject(error instanceof Error ? error : new Error("Soundfont failed")),
      });
    });
    sampler.connect(spec.target === "vox" ? strips.vox.eq : strips[spec.target].eq);
    samplers[spec.target]?.dispose();
    samplers[spec.target] = sampler;
  },
  async enableMidi() {
    await this.boot();
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<MIDIAccess> };
    if (!nav.requestMIDIAccess) return "Web MIDI is not available in this browser.";
    const access = await nav.requestMIDIAccess();
    const inputs = [...access.inputs.values()];
    if (!inputs.length) return "No controller found. Plug one in and connect again.";
    for (const input of inputs) {
      input.onmidimessage = (event) => {
        const data = event.data;
        if (!data || data.length < 3) return;
        const command = data[0] & 0xf0;
        const note = data[1] ?? 0;
        const velocity = (data[2] ?? 0) / 127;
        const on = command === 0x90 && velocity > 0;
        if (!on) return;
        const drum = GM_DRUM[note];
        if (drum) {
          drumVoices[drum]?.(Tone.now(), Math.max(0.2, velocity), current?.kit ?? "analog");
          if (capture.print) capture.onDrum(drum, Math.max(0.35, velocity));
          return;
        }
        const name = Tone.Frequency(note, "midi").toNote();
        triggerInst("keys", name, Math.max(0.25, velocity), Tone.now(), "8n");
        if (capture.print) capture.onNote(name, Math.max(0.35, velocity));
      };
    }
    return `Listening to ${inputs.map((input) => input.name || "MIDI input").join(", ")}`;
  },
  async startMic(mode: "hits" | "pitch") {
    await this.boot();
    this.stopMic();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: mode === "pitch", noiseSuppression: false, autoGainControl: true },
    });
    const context = Tone.getContext().rawContext as AudioContext;
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const time = new Float32Array(analyser.fftSize);
    const freq = new Uint8Array(analyser.frequencyBinCount);
    let last = 0;
    let hot = false;
    let frame = 0;
    let alive = true;
    const loop = () => {
      if (!alive) return;
      frame = requestAnimationFrame(loop);
      analyser.getFloatTimeDomainData(time);
      let energy = 0;
      for (let i = 0; i < time.length; i++) energy += time[i] * time[i];
      energy = Math.sqrt(energy / time.length);
      const now = performance.now();
      if (mode === "hits") {
        const struck = energy > 0.085;
        if (struck && !hot && now - last > 130) {
          last = now;
          analyser.getByteFrequencyData(freq);
          const id = classifyHit(freq, context.sampleRate);
          drumVoices[id]?.(Tone.now(), 0.9, current?.kit ?? "analog");
          if (capture.print) capture.onDrum(id, 0.9);
        }
        hot = struck;
        return;
      }
      if (energy > 0.02 && now - last > 240 && current) {
        const hz = detectPitch(time, context.sampleRate);
        const note = hz ? nearestNote(hz, current.key, current.scale) : null;
        if (note) {
          last = now;
          triggerInst("keys", note, 0.74, Tone.now(), "8n");
          if (capture.print) capture.onNote(note, 0.74);
        }
      }
    };
    frame = requestAnimationFrame(loop);
    micStop = () => {
      alive = false;
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((track) => track.stop());
      source.disconnect();
    };
  },
  stopMic() {
    micStop?.();
    micStop = null;
  },
  async recordLoop() {
    await this.boot();
    if (!limiter) throw new Error("Audio is not awake");
    const context = Tone.getContext().rawContext as AudioContext;
    if (!recorderDest) {
      recorderDest = context.createMediaStreamDestination();
      limiter.connect(recorderDest);
    }
    const bars = current?.bars ?? 1;
    const bpm = current?.bpm ?? 96;
    const ms = ((bars * 4 * 60) / bpm) * 1000 + 40;
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
    const recorder = new MediaRecorder(recorderDest.stream, { mimeType: mime });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    const done = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
    });
    recorder.start();
    await new Promise((resolve) => setTimeout(resolve, ms));
    recorder.stop();
    return done;
  },
  async renderWav() {
    await this.boot();
    if (!limiter) throw new Error("Audio is not awake");
    const tap = new Tone.Gain(1);
    limiter.connect(tap);
    const context = Tone.getContext().rawContext as AudioContext;
    const mute = context.createGain();
    mute.gain.value = 0;
    const processor = context.createScriptProcessor(4096, 2, 2);
    const left: Float32Array[] = [];
    const right: Float32Array[] = [];
    processor.onaudioprocess = (event) => {
      left.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      const channels = event.inputBuffer.numberOfChannels;
      right.push(new Float32Array(event.inputBuffer.getChannelData(Math.min(1, channels - 1))));
    };
    tap.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);
    const wasPlaying = Tone.getTransport().state === "started";
    if (!wasPlaying) await this.play();
    const bars = current?.bars ?? 1;
    const bpm = current?.bpm ?? 96;
    const ms = ((bars * 4 * 60) / bpm) * 1000 + 120;
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (!wasPlaying) this.stop();
    tap.dispose();
    processor.disconnect();
    mute.disconnect();
    return encodeWav([joinFloats(left), joinFloats(right)], context.sampleRate);
  },
  async renderStem(which: "drums" | "music") {
    await this.boot();
    if (!current || !limiter) throw new Error("Audio is not awake");
    for (const id of CHANNELS) {
      const strip = strips[id];
      if (!strip) continue;
      const keep = which === "drums" ? id === "drums" : id !== "drums" && id !== "sample";
      strip.channel.solo = false;
      strip.channel.mute = !keep;
    }
    try {
      return await this.renderWav();
    } finally {
      if (current) applyMix(current);
    }
  },
};

export type Engine = typeof engine;
