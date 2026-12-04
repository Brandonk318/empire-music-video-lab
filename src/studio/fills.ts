import { BAR_STEPS, type Project } from "@/studio/types";

/** A short tom-and-snare turnaround on the last beat of one bar. The rest of the bar stays. */
export function drumFill(project: Project, bar: number): Project {
  const next = structuredClone(project);
  const safe = Math.max(0, Math.min(next.bars - 1, bar | 0));
  const origin = safe * BAR_STEPS;
  for (let i = 12; i < BAR_STEPS; i++) {
    const step = origin + i;
    next.drums.hat[step] = Math.max(next.drums.hat[step] ?? 0, i === 15 ? 0.35 : 0.62);
    if (i < 15) next.drums.tom[step] = 0.78 - (i - 12) * 0.1;
  }
  next.drums.snare[origin + 14] = Math.max(next.drums.snare[origin + 14] ?? 0, 0.8);
  next.drums.snare[origin + 15] = Math.max(next.drums.snare[origin + 15] ?? 0, 0.96);
  next.drums.clap[origin + 14] = Math.max(next.drums.clap[origin + 14] ?? 0, 0.42);
  next.drums.kick[origin + 15] = 0;
  return next;
}
