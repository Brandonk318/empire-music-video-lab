import { BAR_STEPS, DRUMS, type DrumId, type Project } from "@/studio/types";

export type Groove = {
  id: string;
  name: string;
  blurb: string;
  drums: Record<DrumId, number[]>;
};

function steps(fill: (index: number) => number): number[] {
  return Array.from({ length: BAR_STEPS }, (_, index) => fill(index));
}

function hits(map: Partial<Record<number, number>>): number[] {
  return steps((index) => map[index] ?? 0);
}

function pattern(partial: Partial<Record<DrumId, number[]>>): Record<DrumId, number[]> {
  const drums = {} as Record<DrumId, number[]>;
  for (const id of DRUMS) {
    const row = partial[id];
    drums[id] = steps((index) => row?.[index] ?? 0);
  }
  return drums;
}

export const FACTORY_GROOVES: Groove[] = [
  {
    id: "night",
    name: "Night drive",
    blurb: "Kick, backbeat, a late ghost.",
    drums: pattern({
      kick: hits({ 0: 0.95, 8: 0.95, 10: 0.55 }),
      snare: hits({ 4: 0.88, 12: 0.88 }),
      hat: steps((index) => (index % 2 === 0 ? 0.42 : 0.22)),
      clap: hits({}),
    }),
  },
  {
    id: "floor",
    name: "Four on the floor",
    blurb: "Kick every beat, hats open on the off.",
    drums: pattern({
      kick: hits({ 0: 0.96, 4: 0.96, 8: 0.96, 12: 0.96 }),
      snare: hits({ 4: 0.8, 12: 0.8 }),
      hat: steps((index) => (index % 4 === 0 ? 0.55 : 0.34)),
      perc: hits({}),
    }),
  },
  {
    id: "half",
    name: "Half time",
    blurb: "Snare only on beat three.",
    drums: pattern({
      kick: hits({ 0: 0.95, 10: 0.7 }),
      snare: hits({ 8: 0.92 }),
      hat: steps((index) => (index % 2 === 0 ? 0.4 : 0)),
      tom: hits({}),
    }),
  },
  {
    id: "shuffle",
    name: "Shuffle",
    blurb: "Hats on a swung grid.",
    drums: pattern({
      kick: hits({ 0: 0.9, 8: 0.9 }),
      snare: hits({ 4: 0.84, 12: 0.84 }),
      hat: hits({ 0: 0.62, 3: 0.62, 6: 0.62, 9: 0.62, 12: 0.62, 15: 0.62 }),
      shaker: hits({ 2: 0.3, 6: 0.3, 10: 0.3, 14: 0.3 }),
    }),
  },
];

export function applyGroove(project: Project, groove: Groove, bar: number): Project {
  const next = structuredClone(project);
  if (bar < 0 || bar >= next.bars) return next;
  const origin = bar * BAR_STEPS;
  for (const id of DRUMS) {
    const row = groove.drums[id];
    for (let step = 0; step < BAR_STEPS; step++) {
      next.drums[id][origin + step] = row?.[step] ?? 0;
    }
  }
  return next;
}

export function captureGroove(project: Project, bar: number, name: string): Groove {
  const safeBar = Math.min(project.bars - 1, Math.max(0, Math.trunc(bar)));
  const origin = safeBar * BAR_STEPS;
  const drums = {} as Record<DrumId, number[]>;
  for (const id of DRUMS) {
    const row = project.drums[id] ?? [];
    drums[id] = steps((step) => {
      const velocity = row[origin + step] ?? 0;
      if (!Number.isFinite(velocity)) return 0;
      return Math.min(1, Math.max(0, velocity));
    });
  }
  return {
    id: `shelf-${Date.now()}`,
    name: name.slice(0, 40),
    blurb: "Saved from this song.",
    drums,
  };
}
