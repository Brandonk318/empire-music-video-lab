export const DRUMS = ["kick", "snare", "hat", "clap", "tom", "perc", "shaker", "cow"] as const;
export type DrumId = (typeof DRUMS)[number];

export const INSTS = ["bass", "keys", "strings", "brass"] as const;
export type InstId = (typeof INSTS)[number];

export const CHANNELS = ["drums", "bass", "keys", "strings", "brass", "vox", "sample"] as const;
export type ChannelId = (typeof CHANNELS)[number];

export const KEYS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;
export const SCALES = ["minor", "major", "dorian", "pentatonic"] as const;
export type ScaleId = (typeof SCALES)[number];
export type KitId = "analog" | "tight" | "room";

export const MAX_STEPS = 64;
export const BAR_STEPS = 16;

export type MelodicCell = { note: string; velocity: number };

export type EqState = { low: number; mid: number; high: number };
export type CompState = { threshold: number; ratio: number; attack: number; release: number };

export type ChannelMix = {
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  eq: EqState;
  comp: CompState;
};

export type SpaceMix = { delay: number; feedback: number; room: number };

export type ColorMix = { drive: number; cutoff: number; pump: number };

export type SceneClip = {
  id: string;
  name: string;
  drums: Record<DrumId, number[]>;
  melodies: Record<InstId, MelodicCell[]>;
};

export type ShelfGroove = {
  id: string;
  name: string;
  drums: Record<DrumId, number[]>;
};

export type MasterMix = {
  gain: number;
  low: number;
  mid: number;
  high: number;
  threshold: number;
  ratio: number;
  limit: number;
};

export type Project = {
  id: string;
  name: string;
  bpm: number;
  swing: number;
  bars: 1 | 2 | 4;
  key: string;
  scale: ScaleId;
  kit: KitId;
  sing: boolean;
  lyrics: string;
  space: SpaceMix;
  color: ColorMix;
  shelf: ShelfGroove[];
  clips: SceneClip[];
  drums: Record<DrumId, number[]>;
  melodies: Record<InstId, MelodicCell[]>;
  mix: Record<ChannelId, ChannelMix>;
  master: MasterMix;
  updatedAt: number;
};

export const DRUM_LABEL: Record<DrumId, string> = {
  kick: "Kick",
  snare: "Snare",
  hat: "Hat",
  clap: "Clap",
  tom: "Tom",
  perc: "Rim",
  shaker: "Shake",
  cow: "Bell",
};

export const INST_LABEL: Record<InstId, string> = {
  bass: "Bass",
  keys: "Keys",
  strings: "Strings",
  brass: "Brass",
};

export const CHANNEL_LABEL: Record<ChannelId, string> = {
  drums: "Drums",
  bass: "Bass",
  keys: "Keys",
  strings: "Strings",
  brass: "Brass",
  vox: "Vox",
  sample: "Tape",
};

export const GM_DRUM: Record<number, DrumId> = {
  35: "kick",
  36: "kick",
  38: "snare",
  40: "snare",
  42: "hat",
  44: "hat",
  46: "hat",
  39: "clap",
  45: "tom",
  47: "tom",
  48: "tom",
  37: "perc",
  69: "shaker",
  70: "shaker",
  56: "cow",
};

export function patternLength(bars: number): number {
  return bars * BAR_STEPS;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function strip(volume: number): ChannelMix {
  return {
    volume,
    pan: 0,
    mute: false,
    solo: false,
    eq: { low: 0, mid: 0, high: 0 },
    comp: { threshold: -22, ratio: 2, attack: 0.012, release: 0.22 },
  };
}

export function defaultMix(): Record<ChannelId, ChannelMix> {
  return {
    drums: strip(-2),
    bass: strip(-4),
    keys: strip(-8),
    strings: strip(-14),
    brass: strip(-10),
    vox: strip(-8),
    sample: strip(-6),
  };
}

export function defaultSpace(): SpaceMix {
  return { delay: 0.14, feedback: 0.32, room: 0.1 };
}

export function defaultColor(): ColorMix {
  return { drive: 0, cutoff: 1, pump: 0 };
}

export function defaultMaster(): MasterMix {
  return { gain: -3, low: 0, mid: 0, high: 0.5, threshold: -16, ratio: 2.4, limit: -1.2 };
}

export function emptyDrums(): Record<DrumId, number[]> {
  return {
    kick: Array(MAX_STEPS).fill(0),
    snare: Array(MAX_STEPS).fill(0),
    hat: Array(MAX_STEPS).fill(0),
    clap: Array(MAX_STEPS).fill(0),
    tom: Array(MAX_STEPS).fill(0),
    perc: Array(MAX_STEPS).fill(0),
    shaker: Array(MAX_STEPS).fill(0),
    cow: Array(MAX_STEPS).fill(0),
  };
}

export function emptyMelodies(): Record<InstId, MelodicCell[]> {
  const row = (): MelodicCell[] => Array.from({ length: MAX_STEPS }, () => ({ note: "", velocity: 0.8 }));
  return { bass: row(), keys: row(), strings: row(), brass: row() };
}

export function shellProject(name: string, id: string): Project {
  return {
    id,
    name,
    bpm: 96,
    swing: 0.08,
    bars: 1,
    key: "A",
    scale: "minor",
    kit: "analog",
    sing: false,
    lyrics: "night city keep the light",
    space: defaultSpace(),
    color: defaultColor(),
    shelf: [],
    clips: [],
    drums: emptyDrums(),
    melodies: emptyMelodies(),
    mix: defaultMix(),
    master: defaultMaster(),
    updatedAt: 0,
  };
}
