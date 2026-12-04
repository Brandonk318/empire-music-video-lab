import { chordVoicing } from "@/studio/chords";
import { FACTORY_GROOVES, applyGroove } from "@/studio/grooves";
import { BAR_STEPS, DRUMS, INSTS, clamp, type Project, type ScaleId } from "@/studio/types";
import { cousinBar } from "@/studio/variations";

export type OriginalBed = {
  bpm: number;
  key?: string;
  scale?: ScaleId;
};

/** A new drum and chord bed. It does not transcribe the recording. */
export function originalizeProject(project: Project, bed: OriginalBed): Project {
  let next = structuredClone(project);
  next.bpm = clamp(Math.round(bed.bpm) || next.bpm, 40, 200);
  if (bed.key) next.key = bed.key;
  if (bed.scale === "major" || bed.scale === "minor" || bed.scale === "dorian" || bed.scale === "pentatonic") {
    next.scale = bed.scale;
  }
  next.sing = false;
  next.bars = 4;
  next.swing = Math.max(next.swing, 0.05);
  for (const id of DRUMS) {
    for (let step = 0; step < next.drums[id].length; step++) next.drums[id][step] = 0;
  }
  for (const id of INSTS) {
    for (let step = 0; step < next.melodies[id].length; step++) {
      next.melodies[id][step] = { note: "", velocity: 0.8 };
    }
  }
  const groove = FACTORY_GROOVES.find((item) => item.id === (next.bpm >= 112 ? "half" : "floor")) ?? FACTORY_GROOVES[0];
  if (groove) {
    for (let bar = 0; bar < next.bars; bar++) next = applyGroove(next, groove, bar);
  }
  next = cousinBar(next, 2);
  const degrees = next.scale === "major" ? [0, 4, 5, 3] : [0, 5, 3, 4];
  for (let bar = 0; bar < next.bars; bar++) {
    const origin = bar * BAR_STEPS;
    const chord = chordVoicing(next.key, next.scale, degrees[bar] ?? 0);
    for (let step = 0; step < BAR_STEPS; step++) {
      next.melodies.strings[origin + step] = { note: chord.strings, velocity: 0.34 };
      if (step % 4 === 0) {
        next.melodies.bass[origin + step] = { note: chord.bass, velocity: 0.82 };
        next.melodies.keys[origin + step] = { note: chord.keys, velocity: 0.58 };
      }
      if (step === 0 || step === 8) {
        next.melodies.brass[origin + step] = { note: chord.brass, velocity: step === 0 ? 0.42 : 0.28 };
      }
    }
  }
  return next;
}
