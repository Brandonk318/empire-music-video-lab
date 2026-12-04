import {
  BAR_STEPS,
  DRUMS,
  INSTS,
  clamp,
  type DrumId,
  type InstId,
  type MelodicCell,
  type Project,
  type SceneClip,
} from "@/studio/types";

export function normalizeClips(input: unknown): SceneClip[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 12).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Partial<SceneClip>;
    if (typeof raw.name !== "string") return [];
    const drums = {} as Record<DrumId, number[]>;
    for (const id of DRUMS) {
      const row = raw.drums?.[id];
      drums[id] = Array.from({ length: BAR_STEPS }, (_, index) => clamp(Number(row?.[index]) || 0, 0, 1));
    }
    const melodies = {} as Record<InstId, MelodicCell[]>;
    for (const id of INSTS) {
      const row = raw.melodies?.[id];
      melodies[id] = Array.from({ length: BAR_STEPS }, (_, index) => {
        const cell = row?.[index];
        const note = cell && typeof cell.note === "string" ? cell.note.slice(0, 8) : "";
        return { note, velocity: clamp(Number(cell?.velocity) || 0.8, 0, 1) };
      });
    }
    return [{
      id: typeof raw.id === "string" && raw.id.length > 0 ? raw.id.slice(0, 80) : crypto.randomUUID(),
      name: raw.name.slice(0, 40) || "Scene",
      drums,
      melodies,
    }];
  });
}

export function captureClip(project: Project, bar: number, name: string): SceneClip {
  const origin = Math.max(0, Math.min(project.bars - 1, bar | 0)) * BAR_STEPS;
  const drums = {} as Record<DrumId, number[]>;
  for (const id of DRUMS) {
    drums[id] = Array.from({ length: BAR_STEPS }, (_, index) => clamp(project.drums[id][origin + index] ?? 0, 0, 1));
  }
  const melodies = {} as Record<InstId, MelodicCell[]>;
  for (const id of INSTS) {
    melodies[id] = Array.from({ length: BAR_STEPS }, (_, index) => {
      const cell = project.melodies[id][origin + index];
      return { note: cell?.note ?? "", velocity: clamp(cell?.velocity ?? 0.8, 0, 1) };
    });
  }
  return {
    id: `clip-${Date.now()}`,
    name: name.trim().slice(0, 40) || "Scene",
    drums,
    melodies,
  };
}

export function applyClip(project: Project, clip: SceneClip, bar: number): Project {
  const next = structuredClone(project);
  const origin = Math.max(0, Math.min(next.bars - 1, bar | 0)) * BAR_STEPS;
  for (const id of DRUMS) {
    const row = clip.drums[id] ?? [];
    for (let index = 0; index < BAR_STEPS; index++) next.drums[id][origin + index] = clamp(Number(row[index]) || 0, 0, 1);
  }
  for (const id of INSTS) {
    const row = clip.melodies[id] ?? [];
    for (let index = 0; index < BAR_STEPS; index++) {
      const cell = row[index];
      next.melodies[id][origin + index] = {
        note: typeof cell?.note === "string" ? cell.note.slice(0, 8) : "",
        velocity: clamp(Number(cell?.velocity) || 0.8, 0, 1),
      };
    }
  }
  return next;
}
