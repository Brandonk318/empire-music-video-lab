import { create } from "zustand";
import { idbDelete, idbList, idbPut } from "@/studio/idb";
import { DEMO, cycleCell, freshProject, humanize, normalizeProject, paintEuclid, refitHarmony } from "@/studio/theory";
import { patternLength, type DrumId, type InstId, type Project } from "@/studio/types";

export type Pane = "pads" | "song" | "stage" | "desk";
export type DeskTab = "mix" | "voice" | "tape" | "cloud";

type LibraryItem = { id: string; name: string; updatedAt: number };

type StudioState = {
  project: Project;
  library: LibraryItem[];
  playhead: number;
  playing: boolean;
  writeStep: number;
  inst: InstId;
  pane: Pane;
  desk: DeskTab;
  status: string;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setStatus: (status: string) => void;
  setPane: (pane: Pane) => void;
  setDesk: (desk: DeskTab) => void;
  setInst: (inst: InstId) => void;
  setPlaying: (playing: boolean) => void;
  setPlayhead: (playhead: number) => void;
  patch: (recipe: (project: Project) => void) => void;
  toggleDrum: (id: DrumId, index: number) => void;
  accentDrum: (id: DrumId, index: number) => void;
  cycleNote: (id: InstId, index: number) => void;
  stampDrum: (id: DrumId, velocity: number) => void;
  stampNote: (note: string, velocity: number) => void;
  load: (id: string) => Promise<void>;
  createNew: () => Promise<void>;
  duplicate: () => Promise<void>;
  removeCurrent: () => Promise<void>;
  adopt: (project: Project) => Promise<void>;
  refit: () => void;
  humanizeHits: () => void;
  scatter: (id: DrumId, pulses: number) => void;
  clearDrums: () => void;
  extend: () => void;
  setDrum: (id: DrumId, index: number, velocity: number, history?: boolean) => void;
  beginGesture: () => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  arrangeSong: () => Promise<void>;
  applyFactory: (id: string, bar: number) => Promise<void>;
  applyShelf: (id: string, bar: number) => void;
  saveGroove: (name: string, bar: number) => Promise<void>;
  forgetGroove: (id: string) => void;
  transform: (fn: (project: Project) => Project, status?: string) => void;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
const past: Project[] = [];
const future: Project[] = [];
let gesture: Project | null = null;

function remember(project: Project) {
  past.push(structuredClone(project));
  if (past.length > 40) past.shift();
  future.length = 0;
}

function meta(project: Project): LibraryItem {
  return { id: project.id, name: project.name, updatedAt: project.updatedAt };
}

function queueSave(project: Project, syncLibrary: (project: Project) => void) {
  syncLibrary(project);
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void idbPut(project);
  }, 240);
}

export const useStudio = create<StudioState>((set, get) => {
  const commit = (project: Project, history = true) => {
    if (history) remember(get().project);
    project.updatedAt = Date.now();
    queueSave(project, (saved) => {
      set((state) => ({
        project: saved,
        library: [meta(saved), ...state.library.filter((item) => item.id !== saved.id)].sort(
          (a, b) => b.updatedAt - a.updatedAt,
        ),
      }));
    });
  };

  return {
    project: DEMO,
    library: [meta(DEMO)],
    playhead: 0,
    playing: false,
    writeStep: 0,
    inst: "keys",
    pane: "pads",
    desk: "mix",
    status: "Tap play to wake the desk.",
    hydrated: false,
    hydrate: async () => {
      try {
        const rows = await idbList();
        if (!rows.length) {
          await idbPut(DEMO);
          set({ project: DEMO, library: [meta(DEMO)], hydrated: true });
          return;
        }
        const sorted = [...rows].sort((a, b) => b.updatedAt - a.updatedAt);
        const current = normalizeProject(sorted[0]) ?? DEMO;
        set({
          project: current,
          library: sorted.map((row) => meta(normalizeProject(row) ?? row)),
          hydrated: true,
        });
      } catch {
        set({ hydrated: true, status: "Local library unavailable. This session stays in memory." });
      }
    },
    setStatus: (status) => set({ status }),
    setPane: (pane) => set({ pane }),
    setDesk: (desk) => set({ desk }),
    setInst: (inst) => set({ inst }),
    setPlaying: (playing) => set({ playing }),
    setPlayhead: (playhead) => set({ playhead }),
    patch: (recipe) => {
      const next = structuredClone(get().project);
      recipe(next);
      commit(next);
    },
    toggleDrum: (id, index) => {
      get().patch((project) => {
        const current = project.drums[id][index] ?? 0;
        project.drums[id][index] = current > 0 ? 0 : 0.92;
      });
    },
    accentDrum: (id, index) => {
      get().patch((project) => {
        project.drums[id][index] = 0.48;
      });
    },
    cycleNote: (id, index) => {
      commit(cycleCell(get().project, id, index));
    },
    stampDrum: (id, velocity) => {
      const { playing, playhead, writeStep, project } = get();
      const len = patternLength(project.bars);
      const index = (playing ? playhead : writeStep) % len;
      get().patch((draft) => {
        draft.drums[id][index] = velocity;
      });
      if (!playing) {
        const next = (index + 1) % len;
        set({ writeStep: next, playhead: next });
      }
    },
    stampNote: (note, velocity) => {
      const { playing, playhead, writeStep, project, inst } = get();
      const len = patternLength(project.bars);
      const index = (playing ? playhead : writeStep) % len;
      get().patch((draft) => {
        draft.melodies[inst][index] = { note, velocity };
      });
      if (!playing) {
        const next = (index + 1) % len;
        set({ writeStep: next, playhead: next });
      }
    },
    load: async (id) => {
      const rows = await idbList();
      const found = rows.find((row) => row.id === id);
      const project = found ? normalizeProject(found) : null;
      if (!project) {
        set({ status: "That project is not in this browser." });
        return;
      }
      set({ project, playhead: 0, writeStep: 0, status: `Opened ${project.name}.` });
    },
    createNew: async () => {
      const project = freshProject("Untitled");
      await idbPut(project);
      set((state) => ({
        project,
        playhead: 0,
        writeStep: 0,
        library: [meta(project), ...state.library.filter((item) => item.id !== project.id)],
        status: "New desk. Kick and snare are already in.",
      }));
    },
    duplicate: async () => {
      const copy = structuredClone(get().project);
      copy.id = crypto.randomUUID();
      copy.name = `${copy.name} copy`.slice(0, 80);
      copy.updatedAt = Date.now();
      await idbPut(copy);
      set((state) => ({
        project: copy,
        library: [meta(copy), ...state.library],
        status: `Duplicated as ${copy.name}.`,
      }));
    },
    removeCurrent: async () => {
      const current = get().project;
      await idbDelete(current.id);
      const rows = (await idbList()).filter((row) => row.id !== current.id);
      if (!rows.length) {
        await idbPut(DEMO);
        set({ project: DEMO, library: [meta(DEMO)], playhead: 0, status: "Library cleared. Night Drive is back." });
        return;
      }
      const sorted = rows.sort((a, b) => b.updatedAt - a.updatedAt);
      const project = normalizeProject(sorted[0]) ?? DEMO;
      set({
        project,
        library: sorted.map((row) => meta(row)),
        playhead: 0,
        status: `Removed. Now on ${project.name}.`,
      });
    },
    adopt: async (project) => {
      const next = normalizeProject(project) ?? project;
      next.updatedAt = Date.now();
      await idbPut(next);
      set((state) => ({
        project: next,
        playhead: 0,
        writeStep: 0,
        library: [meta(next), ...state.library.filter((item) => item.id !== next.id)],
        status: `Loaded ${next.name}.`,
      }));
    },
    refit: () => {
      const next = refitHarmony(get().project);
      commit(next);
      set({ status: `Harmony refit in ${next.key} ${next.scale}.` });
    },
    humanizeHits: () => {
      commit(humanize(get().project));
      set({ status: "Velocities nudged off the grid." });
    },
    scatter: (id, pulses) => {
      commit(paintEuclid(get().project, id, pulses));
      set({ status: "Rhythm redistributed." });
    },
    clearDrums: () => {
      get().patch((project) => {
        for (const id of Object.keys(project.drums) as DrumId[]) {
          project.drums[id] = project.drums[id].map(() => 0);
        }
      });
      set({ status: "Drums cleared." });
    },
    extend: () => {
      get().patch((project) => {
        if (project.bars >= 4) return;
        const nextBars = project.bars === 1 ? 2 : 4;
        const extra = (nextBars - project.bars) * 16;
        const start = project.bars * 16;
        for (let i = 0; i < extra; i++) {
          const source = i % 16;
          for (const id of Object.keys(project.drums) as DrumId[]) {
            project.drums[id][start + i] = project.drums[id][source] ?? 0;
          }
          for (const id of Object.keys(project.melodies) as InstId[]) {
            project.melodies[id][start + i] = { ...project.melodies[id][source]! };
          }
        }
        project.bars = nextBars;
      });
      set({ status: "Pattern extended." });
    },
    setDrum: (id, index, velocity, history = true) => {
      const next = structuredClone(get().project);
      const row = next.drums[id];
      if (!row || index < 0 || index >= row.length) return;
      row[index] = Math.min(1, Math.max(0, velocity));
      commit(next, history && !gesture);
    },
    beginGesture: () => {
      if (!gesture) gesture = structuredClone(get().project);
    },
    endGesture: () => {
      if (!gesture) return;
      past.push(gesture);
      if (past.length > 40) past.shift();
      future.length = 0;
      gesture = null;
    },
    undo: () => {
      const prev = past.pop();
      if (!prev) {
        set({ status: "Nothing to undo." });
        return;
      }
      future.push(structuredClone(get().project));
      commit(prev, false);
      set({ status: "Undid the last edit." });
    },
    redo: () => {
      const next = future.pop();
      if (!next) {
        set({ status: "Nothing to redo." });
        return;
      }
      past.push(structuredClone(get().project));
      commit(next, false);
      set({ status: "Redid the edit." });
    },
    arrangeSong: async () => {
      const { arrangeSong: layOut } = await import("@/studio/arrange");
      const next = layOut(get().project);
      commit(next);
      set({ status: "Laid out intro, groove, lift, and outro." });
    },
    applyFactory: async (id, bar) => {
      const { FACTORY_GROOVES, applyGroove } = await import("@/studio/grooves");
      const groove = FACTORY_GROOVES.find((item) => item.id === id);
      if (!groove) return;
      const next = applyGroove(get().project, groove, bar);
      commit(next);
      set({ status: `${groove.name} is on bar ${bar + 1}.` });
    },
    applyShelf: (id, bar) => {
      const found = get().project.shelf.find((item) => item.id === id);
      if (!found) return;
      const next = structuredClone(get().project);
      const origin = Math.min(bar, next.bars - 1) * 16;
      for (const drum of Object.keys(next.drums) as DrumId[]) {
        const row = found.drums[drum] ?? [];
        for (let i = 0; i < 16; i++) next.drums[drum][origin + i] = row[i] ?? 0;
      }
      commit(next);
      set({ status: `Dropped ${found.name} onto bar ${bar + 1}.` });
    },
    saveGroove: async (name, bar) => {
      const { captureGroove } = await import("@/studio/grooves");
      const groove = captureGroove(get().project, bar, name);
      get().patch((project) => {
        project.shelf = [{ id: groove.id, name: groove.name, drums: groove.drums }, ...project.shelf].slice(0, 12);
      });
      set({ status: `Saved “${groove.name}” to this song.` });
    },
    forgetGroove: (id) => {
      get().patch((project) => {
        project.shelf = project.shelf.filter((item) => item.id !== id);
      });
      set({ status: "Removed that groove from the shelf." });
    },
    transform: (fn, status) => {
      try {
        const next = fn(get().project);
        commit(next);
        if (status) set({ status });
      } catch {
        set({ status: "That edit didn't land." });
      }
    },
  };
});
