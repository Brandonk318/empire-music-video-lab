import { DRUMS, INSTS, type Project } from "@/studio/types";

const BAR = 16;
const LENGTH = 64;

type DrumId = (typeof DRUMS)[number];
type InstId = (typeof INSTS)[number];
type Cell = { note: string; velocity: number };

const SECTIONS = ["Intro", "Groove", "Lift", "Outro"] as const;

export function sectionName(index: number): string {
  return SECTIONS[index] ?? `Bar ${index + 1}`;
}

function takeDrums(row: number[]): number[] {
  return Array.from({ length: BAR }, (_, i) => row[i] ?? 0);
}

function takeCells(row: Cell[]): Cell[] {
  return Array.from({ length: BAR }, (_, i) => {
    const cell = row[i];
    return { note: cell?.note ?? "", velocity: cell?.velocity ?? 0 };
  });
}

function blankCell(): Cell {
  return { note: "", velocity: 0 };
}

export function arrangeSong(project: Project): Project {
  const next = structuredClone(project);

  const sourceDrums = {} as Record<DrumId, number[]>;
  for (const id of DRUMS) sourceDrums[id] = takeDrums(next.drums[id]);

  const sourceMelody = {} as Record<InstId, Cell[]>;
  for (const id of INSTS) sourceMelody[id] = takeCells(next.melodies[id]);

  next.bars = 4;
  for (const id of DRUMS) next.drums[id] = Array.from({ length: LENGTH }, () => 0);
  for (const id of INSTS) next.melodies[id] = Array.from({ length: LENGTH }, blankCell);

  for (let i = 0; i < BAR; i++) next.drums.kick[i] = sourceDrums.kick[i] * 0.75;
  next.drums.hat[0] = 0.32;
  next.drums.hat[8] = 0.32;
  for (const id of INSTS) {
    next.melodies[id][0] = { ...sourceMelody[id][0] };
    next.melodies[id][8] = { ...sourceMelody[id][8] };
  }

  for (let i = 0; i < BAR; i++) {
    for (const id of DRUMS) next.drums[id][BAR + i] = sourceDrums[id][i];
    for (const id of INSTS) next.melodies[id][BAR + i] = { ...sourceMelody[id][i] };
  }

  for (let i = 0; i < BAR; i++) {
    const step = 32 + i;
    for (const id of DRUMS) next.drums[id][step] = next.drums[id][BAR + i];
    for (const id of INSTS) next.melodies[id][step] = { ...next.melodies[id][BAR + i] };
    if (i % 2 === 1 && next.drums.hat[step] <= 0) next.drums.hat[step] = 0.6;
    next.drums.shaker[step] = 0.38;
    next.drums.clap[step] = Math.max(next.drums.clap[step], next.drums.snare[step] * 0.55);
    const keys = next.melodies.keys[step];
    if (keys.note && !next.melodies.brass[step].note) {
      next.melodies.brass[step] = { note: keys.note, velocity: 0.55 };
    }
  }

  next.drums.kick[48] = next.drums.kick[16];
  next.drums.kick[56] = next.drums.kick[24];
  next.drums.snare[56] = 0.72;
  next.drums.hat[48] = 0.28;
  for (let i = 0; i < 8; i++) {
    for (const id of INSTS) next.melodies[id][48 + i] = { ...next.melodies[id][BAR + i] };
  }

  return next;
}
