import { BAR_STEPS, type Project } from "@/studio/types";

/** A cousin of this bar: hats push late, a ghost snare, and a shaker. Your other bars stay. */
export function cousinBar(project: Project, bar: number): Project {
  const next = structuredClone(project);
  const origin = Math.max(0, Math.min(next.bars - 1, bar | 0)) * BAR_STEPS;
  for (let i = 0; i < BAR_STEPS; i++) {
    const step = origin + i;
    const hat = next.drums.hat[step] ?? 0;
    if (hat > 0 && i % 2 === 0 && i + 1 < BAR_STEPS && (next.drums.hat[step + 1] ?? 0) < 0.2) {
      next.drums.hat[step + 1] = Math.min(1, hat * 0.7);
      if (hat < 0.75) next.drums.hat[step] = 0;
    }
    if ((i === 6 || i === 14) && (next.drums.snare[step] ?? 0) < 0.2) next.drums.snare[step] = 0.4;
    if (i % 4 === 2 && (next.drums.shaker[step] ?? 0) < 0.2) next.drums.shaker[step] = 0.34;
  }
  return next;
}
