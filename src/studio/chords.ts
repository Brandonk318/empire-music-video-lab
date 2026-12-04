import { MAX_STEPS, type InstId, type Project, type ScaleId } from "@/studio/types";
import { pitchClasses } from "@/studio/theory";

export type ChordVoicing = Record<InstId, string>;

/** Root, color, and fifth spread across the band so each note stays editable. */
export function chordVoicing(key: string, scale: ScaleId, degree: number): ChordVoicing {
  const pcs = pitchClasses(key, scale);
  const count = Math.max(1, pcs.length);
  const at = (offset: number, octave: number) => {
    const pc = pcs[(((degree + offset) % count) + count) % count] ?? "C";
    return `${pc}${octave}`;
  };
  return {
    bass: at(0, 2),
    keys: at(2, 3),
    strings: at(4, 3),
    brass: at(0, 4),
  };
}

export function stackChord(project: Project, step: number, degree: number): Project {
  const next = structuredClone(project);
  const index = Math.max(0, Math.min(MAX_STEPS - 1, step | 0));
  const chord = chordVoicing(next.key, next.scale, degree);
  (Object.keys(chord) as InstId[]).forEach((id) => {
    next.melodies[id][index] = { note: chord[id], velocity: id === "brass" ? 0.6 : 0.78 };
  });
  return next;
}
