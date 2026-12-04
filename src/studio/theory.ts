import { Note, Scale } from "tonal";
import { normalizeClips } from "@/studio/scenes";
import {
  BAR_STEPS,
  DRUMS,
  INSTS,
  MAX_STEPS,
  clamp,
  emptyDrums,
  emptyMelodies,
  shellProject,
  type DrumId,
  type InstId,
  type MelodicCell,
  type Project,
  type ScaleId,
} from "@/studio/types";

export function scaleName(key: string, scale: ScaleId): string {
  if (scale === "pentatonic") return `${key} minor pentatonic`;
  if (scale === "dorian") return `${key} dorian`;
  if (scale === "major") return `${key} major`;
  return `${key} minor`;
}

export function pitchClasses(key: string, scale: ScaleId): string[] {
  const notes = Scale.get(scaleName(key, scale)).notes;
  return notes.length ? notes : ["C", "D", "Eb", "F", "G", "Bb"];
}

export function scaleTones(key: string, scale: ScaleId, octave: number): string[] {
  return pitchClasses(key, scale).map((pc) => `${pc}${octave}`);
}

export function nearestNote(freq: number, key: string, scale: ScaleId): string | null {
  if (!Number.isFinite(freq) || freq < 70 || freq > 1500) return null;
  const exact = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(exact);
  const allowed = new Set(pitchClasses(key, scale).map((pc) => Note.chroma(pc)));
  let best = midi;
  let dist = 99;
  for (let m = midi - 4; m <= midi + 4; m++) {
    const name = Note.fromMidi(m);
    const chroma = Note.chroma(name);
    if (chroma == null || !allowed.has(chroma)) continue;
    const d = Math.abs(m - exact);
    if (d < dist) {
      dist = d;
      best = m;
    }
  }
  return Note.fromMidi(best);
}

function tileNumbers(row: number[]): number[] {
  return Array.from({ length: MAX_STEPS }, (_, i) => row[i % row.length] ?? 0);
}

function tileCells(row: MelodicCell[]): MelodicCell[] {
  return Array.from({ length: MAX_STEPS }, (_, i) => ({ ...(row[i % row.length] ?? { note: "", velocity: 0.8 }) }));
}

/** One bar of harmony in the song's key, tiled across the whole pattern. */
export function composeHarmony(key: string, scale: ScaleId): Pick<Project, "drums" | "melodies"> {
  const pcs = pitchClasses(key, scale);
  const at = (degree: number, octave: number) => `${pcs[((degree % pcs.length) + pcs.length) % pcs.length]}${octave}`;
  const degrees = [0, 5, 2, 6];
  const drums = emptyDrums();
  const kick = Array(BAR_STEPS).fill(0);
  const snare = Array(BAR_STEPS).fill(0);
  const hat = Array(BAR_STEPS).fill(0);
  const clap = Array(BAR_STEPS).fill(0);
  const shaker = Array(BAR_STEPS).fill(0);
  const perc = Array(BAR_STEPS).fill(0);
  kick[0] = 0.96;
  kick[8] = 0.88;
  kick[10] = 0.62;
  snare[4] = 0.9;
  snare[12] = 0.86;
  clap[4] = 0.55;
  clap[12] = 0.5;
  perc[14] = 0.7;
  for (let i = 0; i < BAR_STEPS; i++) {
    if (i % 2 === 0) hat[i] = i % 4 === 0 ? 0.62 : 0.38;
    else shaker[i] = 0.32;
  }
  drums.kick = tileNumbers(kick);
  drums.snare = tileNumbers(snare);
  drums.hat = tileNumbers(hat);
  drums.clap = tileNumbers(clap);
  drums.shaker = tileNumbers(shaker);
  drums.perc = tileNumbers(perc);

  const bass: MelodicCell[] = Array.from({ length: BAR_STEPS }, () => ({ note: "", velocity: 0.84 }));
  const keys: MelodicCell[] = Array.from({ length: BAR_STEPS }, () => ({ note: "", velocity: 0.72 }));
  const strings: MelodicCell[] = Array.from({ length: BAR_STEPS }, () => ({ note: "", velocity: 0.55 }));
  const brass: MelodicCell[] = Array.from({ length: BAR_STEPS }, () => ({ note: "", velocity: 0.7 }));

  degrees.forEach((degree, chord) => {
    const origin = chord * 4;
    const root = at(degree, 2);
    const fifth = at(degree + 4, 2);
    bass[origin] = { note: root, velocity: 0.9 };
    bass[origin + 2] = { note: fifth, velocity: 0.72 };
    const arp = [at(degree, 3), at(degree + 2, 3), at(degree + 4, 3), at(degree, 4)];
    arp.forEach((note, i) => {
      keys[origin + i] = { note, velocity: i === 0 ? 0.78 : 0.62 };
    });
    const sustain = at(degree, 3);
    for (let i = 0; i < 4; i++) strings[origin + i] = { note: sustain, velocity: 0.48 };
  });
  brass[14] = { note: at(degrees[3] ?? 0, 4), velocity: 0.74 };

  return {
    drums,
    melodies: {
      bass: tileCells(bass),
      keys: tileCells(keys),
      strings: tileCells(strings),
      brass: tileCells(brass),
    },
  };
}

export const DEMO: Project = {
  ...shellProject("Night Drive", "night-drive"),
  ...composeHarmony("A", "minor"),
};

export function freshProject(name: string): Project {
  const project = structuredClone(DEMO);
  project.id = crypto.randomUUID();
  project.name = name;
  project.updatedAt = Date.now();
  project.sing = false;
  project.lyrics = "";
  project.drums = emptyDrums();
  project.drums.kick[0] = 0.95;
  project.drums.kick[8] = 0.9;
  project.drums.snare[4] = 0.88;
  project.drums.snare[12] = 0.84;
  project.melodies = emptyMelodies();
  return project;
}

export function refitHarmony(project: Project): Project {
  const next = structuredClone(project);
  const harmony = composeHarmony(next.key, next.scale);
  next.drums = harmony.drums;
  next.melodies = harmony.melodies;
  return next;
}

export function humanize(project: Project): Project {
  const next = structuredClone(project);
  for (const id of DRUMS) {
    next.drums[id] = next.drums[id].map((velocity, index) => {
      if (velocity <= 0) return 0;
      const wobble = ((index * 17) % 7) * 0.015 - 0.04;
      return clamp(velocity + wobble, 0.28, 1);
    });
  }
  return next;
}

export function euclid(steps: number, pulses: number): boolean[] {
  const out = Array<boolean>(steps).fill(false);
  const count = clamp(Math.round(pulses), 0, steps);
  let acc = 0;
  for (let i = 0; i < steps; i++) {
    acc += count;
    if (acc >= steps) {
      acc -= steps;
      out[i] = true;
    }
  }
  return out;
}

export function paintEuclid(project: Project, drum: DrumId, pulses: number): Project {
  const next = structuredClone(project);
  const len = project.bars * BAR_STEPS;
  const mask = euclid(len, pulses);
  for (let i = 0; i < MAX_STEPS; i++) {
    if (i < len) next.drums[drum][i] = mask[i] ? (drum === "hat" ? 0.48 : 0.86) : 0;
  }
  return next;
}

export function cycleCell(project: Project, inst: InstId, index: number): Project {
  const next = structuredClone(project);
  const octave = inst === "bass" ? 2 : inst === "brass" ? 4 : 3;
  const options = ["", ...scaleTones(next.key, next.scale, octave)];
  const current = next.melodies[inst][index]?.note ?? "";
  const at = options.indexOf(current);
  const note = options[(at + 1) % options.length] ?? "";
  next.melodies[inst][index] = { note, velocity: note ? 0.78 : 0 };
  return next;
}

function finite(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value);
  return clamp(Number.isFinite(number) ? number : fallback, min, max);
}

export function normalizeProject(input: unknown): Project | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Partial<Project>;
  if (typeof raw.name !== "string") return null;
  const base = shellProject(raw.name.slice(0, 80) || "Untitled", "imported01");
  const next: Project = {
    ...base,
    ...raw,
    name: raw.name.slice(0, 80) || "Untitled",
    id: typeof raw.id === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(raw.id) ? raw.id : crypto.randomUUID(),
    bpm: clamp(Number(raw.bpm) || base.bpm, 40, 200),
    swing: clamp(Number(raw.swing) || 0, 0, 0.6),
    bars: raw.bars === 2 || raw.bars === 4 ? raw.bars : 1,
    key: typeof raw.key === "string" ? raw.key : base.key,
    scale: raw.scale === "major" || raw.scale === "dorian" || raw.scale === "pentatonic" ? raw.scale : "minor",
    kit: raw.kit === "tight" || raw.kit === "room" ? raw.kit : "analog",
    sing: Boolean(raw.sing),
    lyrics: typeof raw.lyrics === "string" ? raw.lyrics.slice(0, 400) : "",
    space: {
      delay: clamp(Number(raw.space?.delay ?? base.space.delay), 0, 1),
      feedback: clamp(Number(raw.space?.feedback ?? base.space.feedback), 0, 0.85),
      room: clamp(Number(raw.space?.room ?? base.space.room), 0, 1),
    },
    color: {
      drive: finite(raw.color?.drive, base.color.drive, 0, 1),
      cutoff: finite(raw.color?.cutoff, base.color.cutoff, 0, 1),
      pump: finite(raw.color?.pump, base.color.pump, 0, 1),
    },
    shelf: Array.isArray(raw.shelf)
      ? raw.shelf.slice(0, 12).flatMap((item) => {
          if (!item || typeof item !== "object" || typeof item.name !== "string") return [];
          const drums = emptyDrums();
          for (const id of DRUMS) {
            const row = item.drums?.[id];
            drums[id] = Array.from({ length: BAR_STEPS }, (_, i) => clamp(Number(row?.[i]) || 0, 0, 1));
          }
          return [{
            id: typeof item.id === "string" && item.id.length > 0 ? item.id.slice(0, 80) : crypto.randomUUID(),
            name: item.name.slice(0, 40) || "Groove",
            drums,
          }];
        })
      : [],
    clips: normalizeClips(raw.clips),
    mix: { ...base.mix, ...(raw.mix ?? {}) },
    master: { ...base.master, ...(raw.master ?? {}) },
    drums: emptyDrums(),
    melodies: emptyMelodies(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
  if (raw.drums) {
    for (const id of DRUMS) {
      const row = raw.drums[id];
      if (Array.isArray(row)) {
        next.drums[id] = Array.from({ length: MAX_STEPS }, (_, i) => clamp(Number(row[i]) || 0, 0, 1));
      }
    }
  }
  if (raw.melodies) {
    for (const id of INSTS) {
      const row = raw.melodies[id];
      if (Array.isArray(row)) {
        next.melodies[id] = Array.from({ length: MAX_STEPS }, (_, i) => {
          const cell = row[i];
          if (!cell || typeof cell !== "object") return { note: "", velocity: 0.8 };
          const note = typeof cell.note === "string" ? cell.note.slice(0, 8) : "";
          return { note, velocity: clamp(Number(cell.velocity) || 0.8, 0, 1) };
        });
      }
    }
  }
  return next;
}

export function detectPitch(buffer: Float32Array, sampleRate: number): number | null {
  let energy = 0;
  for (let i = 0; i < buffer.length; i++) energy += buffer[i] * buffer[i];
  energy = Math.sqrt(energy / buffer.length);
  if (energy < 0.015) return null;
  const minLag = Math.floor(sampleRate / 900);
  const maxLag = Math.min(Math.floor(sampleRate / 70), buffer.length - 2);
  let bestLag = 0;
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const end = buffer.length - lag;
    for (let i = 0; i < end; i += 2) corr += buffer[i] * buffer[i + lag];
    if (corr > best) {
      best = corr;
      bestLag = lag;
    }
  }
  if (!bestLag || best < 0.02) return null;
  return sampleRate / bestLag;
}

export function classifyHit(freq: Uint8Array, sampleRate: number): DrumId {
  let num = 0;
  let den = 0;
  for (let i = 1; i < freq.length; i++) {
    const mag = freq[i] / 255;
    const hz = (i * sampleRate) / (freq.length * 2);
    num += hz * mag;
    den += mag;
  }
  const centroid = den > 0 ? num / den : 0;
  if (centroid < 280) return "kick";
  if (centroid < 900) return "tom";
  if (centroid < 1800) return "snare";
  if (centroid < 3200) return "clap";
  if (centroid < 6200) return "hat";
  return "shaker";
}
