import { BAR_STEPS, DRUMS, INSTS, type Project } from "@/studio/types";

function grow(bars: Project["bars"], to: number): Project["bars"] {
  if (to < bars) return bars;
  if (to <= 1) return 2;
  return 4;
}

/** Copy one bar forward, extending a 1-bar loop to 2 and a 2-bar loop to 4. */
export function copyBar(project: Project, from: number): Project {
  const next = structuredClone(project);
  const src = Math.max(0, Math.min(next.bars - 1, from | 0));
  let dst = src + 1;
  if (dst > 3) dst = 0;
  if (dst >= next.bars) next.bars = grow(next.bars, dst);
  if (dst >= next.bars) dst = next.bars - 1;
  const origin = src * BAR_STEPS;
  const target = dst * BAR_STEPS;
  for (const id of DRUMS) {
    for (let i = 0; i < BAR_STEPS; i++) next.drums[id][target + i] = next.drums[id][origin + i] ?? 0;
  }
  for (const id of INSTS) {
    for (let i = 0; i < BAR_STEPS; i++) {
      const cell = next.melodies[id][origin + i];
      next.melodies[id][target + i] = { note: cell?.note ?? "", velocity: cell?.velocity ?? 0.8 };
    }
  }
  return next;
}

export function clearBar(project: Project, bar: number): Project {
  const next = structuredClone(project);
  const origin = Math.max(0, Math.min(next.bars - 1, bar | 0)) * BAR_STEPS;
  for (const id of DRUMS) {
    for (let i = 0; i < BAR_STEPS; i++) next.drums[id][origin + i] = 0;
  }
  for (const id of INSTS) {
    for (let i = 0; i < BAR_STEPS; i++) next.melodies[id][origin + i] = { note: "", velocity: 0.8 };
  }
  return next;
}
