import { Note } from "tonal";
import { INSTS, type Project } from "@/studio/types";
import { pitchClasses } from "@/studio/theory";

/** Pull every written note onto the nearest tone in the song's scale. */
export function lockNotes(project: Project): Project {
  const next = structuredClone(project);
  const allowed = new Set(
    pitchClasses(next.key, next.scale)
      .map((pc) => Note.chroma(pc))
      .filter((chroma): chroma is number => chroma != null),
  );
  if (!allowed.size) return next;
  for (const id of INSTS) {
    for (const cell of next.melodies[id]) {
      if (!cell.note) continue;
      const midi = Note.midi(cell.note);
      if (midi == null) {
        cell.note = "";
        continue;
      }
      const chroma = ((midi % 12) + 12) % 12;
      if (allowed.has(chroma)) continue;
      let best = midi;
      let dist = 99;
      for (let candidate = midi - 6; candidate <= midi + 6; candidate++) {
        const nextChroma = ((candidate % 12) + 12) % 12;
        if (!allowed.has(nextChroma)) continue;
        const gap = Math.abs(candidate - midi);
        if (gap < dist) {
          dist = gap;
          best = candidate;
        }
      }
      cell.note = Note.fromMidi(best) ?? cell.note;
    }
  }
  return next;
}
