import { useEffect, useRef, useState, type ReactNode } from "react";
import { engine } from "@/audio/engine";
import { clearBar, copyBar } from "@/studio/bar-edit";
import { chordVoicing, stackChord } from "@/studio/chords";
import { drumFill } from "@/studio/fills";
import { type FollowMode } from "@/studio/follow";
import { applyClip, captureClip } from "@/studio/scenes";
import { useStudio } from "@/studio/store";
import { scaleTones } from "@/studio/theory";
import { BAR_STEPS, DRUMS, DRUM_LABEL, INSTS, INST_LABEL, type DrumId, type InstId, type KitId } from "@/studio/types";
import { cousinBar } from "@/studio/variations";

const KITS: { id: KitId; label: string }[] = [
  { id: "analog", label: "Analog" },
  { id: "tight", label: "Tight" },
  { id: "room", label: "Room" },
];

const SECTIONS = ["Intro", "Groove", "Lift", "Outro"];
const FACTORY = [
  ["night", "Night"],
  ["floor", "Floor"],
  ["half", "Half"],
  ["shuffle", "Shuffle"],
] as const;
const CHORDS = [
  [0, "I"],
  [3, "IV"],
  [4, "V"],
  [5, "VI"],
] as const;

export function Pads() {
  const kit = useStudio((state) => state.project.kit);
  const patch = useStudio((state) => state.patch);
  const [hot, setHot] = useState<DrumId | null>(null);

  return (
    <section className="rounded-2xl border border-line bg-panel p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl">Pads</h2>
        <div className="flex rounded-full border border-line p-1">
          {KITS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => patch((project) => { project.kit = item.id; })}
              className={`h-9 rounded-full px-3 text-xs ${kit === item.id ? "bg-copper text-ink" : "text-mute"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {DRUMS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setHot(id);
              window.setTimeout(() => setHot((current) => (current === id ? null : current)), 120);
              void engine.previewDrum(id);
            }}
            className={`pad-key flex h-16 flex-col items-start justify-end rounded-2xl border px-2 pb-2 text-left lg:h-20 ${
              hot === id ? "border-copper bg-copper text-ink" : "border-line bg-raised text-bone"
            }`}
            data-hot={hot === id}
          >
            <span className="text-sm font-medium">{DRUM_LABEL[id]}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 hidden text-xs text-mute md:block">Keys 1–8 fire the pads. Space rolls the transport.</p>
    </section>
  );
}

export function Sequencer() {
  const project = useStudio((state) => state.project);
  const playhead = useStudio((state) => state.playhead);
  const playing = useStudio((state) => state.playing);
  const inst = useStudio((state) => state.inst);
  const setInst = useStudio((state) => state.setInst);
  const accentDrum = useStudio((state) => state.accentDrum);
  const cycleNote = useStudio((state) => state.cycleNote);
  const stampNote = useStudio((state) => state.stampNote);
  const extend = useStudio((state) => state.extend);
  const setDrum = useStudio((state) => state.setDrum);
  const beginGesture = useStudio((state) => state.beginGesture);
  const endGesture = useStudio((state) => state.endGesture);
  const arrange = useStudio((state) => state.arrangeSong);
  const applyFactory = useStudio((state) => state.applyFactory);
  const applyShelf = useStudio((state) => state.applyShelf);
  const saveGroove = useStudio((state) => state.saveGroove);
  const transform = useStudio((state) => state.transform);
  const setStatus = useStudio((state) => state.setStatus);
  const [bar, setBar] = useState(0);
  const [loopOn, setLoopOn] = useState(false);
  const [follow, setFollow] = useState<FollowMode>("stay");
  const paint = useRef<{ id: DrumId; value: number } | null>(null);
  const view = Math.min(bar, project.bars - 1);
  const origin = view * BAR_STEPS;

  useEffect(() => {
    if (playing) setBar(Math.floor(playhead / BAR_STEPS) % project.bars);
  }, [playhead, playing, project.bars]);

  useEffect(() => {
    engine.setLoopBar(loopOn ? view : null);
    engine.setFollow(follow);
  }, [loopOn, view, follow]);

  useEffect(() => {
    const up = () => {
      if (!paint.current) return;
      paint.current = null;
      endGesture();
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [endGesture]);

  const tones = scaleTones(project.key, project.scale, inst === "bass" ? 2 : 3);

  return (
    <section className="min-w-0 rounded-2xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl">Song</h2>
        <div className="flex items-center gap-2">
          {Array.from({ length: project.bars }, (_, index) => (
            <button
              key={index}
              type="button"
              onClick={() => setBar(index)}
              className={`h-9 rounded-full px-3 text-xs ${view === index ? "bg-copper text-ink" : "bg-raised text-mute"}`}
            >
              {SECTIONS[index] ?? index + 1}
            </button>
          ))}
          <button type="button" onClick={extend} disabled={project.bars >= 4} className="h-9 rounded-full border border-line px-3 text-xs text-mute disabled:opacity-40">
            Extend
          </button>
          <button type="button" data-action="song-form" onClick={() => void arrange()} className="h-9 rounded-full border border-line px-3 text-xs">
            Song form
          </button>
        </div>
      </div>
      <div
        className="step-grid mt-3 overflow-x-auto"
        onPointerDown={(event) => {
          const hit = (event.target as HTMLElement).closest("[data-drum]");
          if (!hit) return;
          const id = hit.getAttribute("data-drum") as DrumId;
          const step = Number(hit.getAttribute("data-step"));
          if (!id || Number.isNaN(step)) return;
          event.preventDefault();
          beginGesture();
          const on = (project.drums[id][step] ?? 0) > 0;
          const value = on ? 0 : 0.92;
          paint.current = { id, value };
          setDrum(id, step, value, false);
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!paint.current) return;
          const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-drum]");
          if (!hit) return;
          const id = hit.getAttribute("data-drum") as DrumId;
          const step = Number(hit.getAttribute("data-step"));
          if (id !== paint.current.id || Number.isNaN(step)) return;
          setDrum(id, step, paint.current.value, false);
        }}
      >
        <div className="min-w-max space-y-1">
          {DRUMS.map((id) => (
            <Lane key={id} label={DRUM_LABEL[id]}>
              {Array.from({ length: BAR_STEPS }, (_, index) => {
                const step = origin + index;
                const on = (project.drums[id][step] ?? 0) > 0;
                const ghost = (project.drums[id][step] ?? 0) > 0 && (project.drums[id][step] ?? 0) < 0.6;
                const here = playhead === step;
                return (
                  <button
                    key={step}
                    type="button"
                    data-drum={id}
                    data-step={step}
                    aria-pressed={on}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      accentDrum(id, step);
                    }}
                    className={`h-8 min-w-0 rounded-md ${on ? (ghost ? "bg-copper/55" : "bg-copper") : "bg-raised"} ${here ? "ring-2 ring-bone" : ""}`}
                  />
                );
              })}
            </Lane>
          ))}
          {INSTS.map((id) => (
            <Lane key={id} label={INST_LABEL[id]} selected={inst === id} onSelect={() => setInst(id)}>
              {Array.from({ length: BAR_STEPS }, (_, index) => {
                const step = origin + index;
                const cell = project.melodies[id][step];
                const on = Boolean(cell?.note);
                const here = playhead === step;
                return (
                  <button
                    key={step}
                    type="button"
                    onClick={() => {
                      setInst(id);
                      cycleNote(id, step);
                    }}
                    className={`h-8 min-w-0 rounded-md text-[10px] leading-none ${
                      on ? "bg-bone text-ink" : "bg-raised text-mute"
                    } ${here ? "ring-2 ring-copper" : ""}`}
                  >
                    {cell?.note ? cell.note.replace(/[0-9]/g, "") : ""}
                  </button>
                );
              })}
            </Lane>
          ))}
        </div>
      </div>
      <div className="mt-3 flex gap-1 overflow-x-auto">
        {tones.map((note) => (
          <button
            key={note}
            type="button"
            onClick={() => {
              void engine.previewNote(inst, note);
              stampNote(note, 0.8);
            }}
            className="h-11 shrink-0 rounded-full border border-line bg-raised px-3 text-xs"
          >
            {note}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-mute">Drag a drum lane to paint. Right-click for a ghost hit. Chords land on every instrument, so you can edit each note.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={loopOn}
          onClick={() => {
            const next = !loopOn;
            setLoopOn(next);
            setStatus(next ? `Looping ${SECTIONS[view] ?? "this bar"}.` : "Playing the whole song.");
          }}
          className={`h-11 rounded-full px-3 text-xs ${loopOn ? "bg-copper text-ink" : "border border-line"}`}
        >
          Loop bar
        </button>
        <label className="flex h-11 items-center gap-2 rounded-full border border-line px-3 text-xs text-mute">
          Follow
          <select
            aria-label="Follow"
            value={follow}
            onChange={(event) => setFollow(event.target.value as FollowMode)}
            className="bg-transparent text-bone outline-none"
          >
            <option value="stay">Stay</option>
            <option value="next">Next</option>
            <option value="back">Back</option>
            <option value="any">Any</option>
          </select>
        </label>
        <button type="button" className="h-11 rounded-full border border-line px-3 text-xs" onClick={() => transform((draft) => drumFill(draft, view), `Fill on ${SECTIONS[view] ?? "this bar"}.`)}>
          Fill
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-3 text-xs" onClick={() => transform((draft) => cousinBar(draft, view), "Variation is on this bar.")}>
          Vary
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-3 text-xs" onClick={() => transform((draft) => copyBar(draft, view), "Copied this bar forward.")}>
          Copy
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-3 text-xs" onClick={() => transform((draft) => clearBar(draft, view), "Cleared this bar.")}>
          Clear
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {CHORDS.map(([degree, label]) => (
          <button key={label} type="button" className="h-11 rounded-full bg-raised px-3 text-xs" onClick={() => dropChord(degree, label)}>
            {label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {FACTORY.map(([id, label]) => (
          <button key={id} type="button" className="h-10 rounded-full border border-line px-3 text-xs" onClick={() => void applyFactory(id, view)}>
            {label}
          </button>
        ))}
        <button
          type="button"
          className="h-10 rounded-full bg-raised px-3 text-xs"
          onClick={() => void saveGroove(`${SECTIONS[view] ?? "Bar"} ${project.shelf.length + 1}`, view)}
        >
          Save bar
        </button>
        <button type="button" className="h-10 rounded-full bg-raised px-3 text-xs" onClick={saveScene}>
          Save scene
        </button>
      </div>
      {project.shelf.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {project.shelf.map((groove) => (
            <button key={groove.id} type="button" className="h-10 rounded-full bg-raised px-3 text-xs" onClick={() => applyShelf(groove.id, view)}>
              {groove.name}
            </button>
          ))}
        </div>
      ) : null}
      {(project.clips ?? []).length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {(project.clips ?? []).map((clip) => (
            <span key={clip.id} className="inline-flex items-center gap-1">
              <button type="button" className="h-10 rounded-full border border-line px-3 text-xs" onClick={() => transform((draft) => applyClip(draft, clip, view), `${clip.name} is on this bar.`)}>
                {clip.name}
              </button>
              <button
                type="button"
                aria-label={`Remove ${clip.name}`}
                className="h-10 rounded-full border border-line px-3 text-xs text-mute"
                onClick={() => transform((draft) => ({ ...draft, clips: draft.clips.filter((item) => item.id !== clip.id) }), "Scene removed.")}
              >
                Drop
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );

  function dropChord(degree: number, label: string) {
    const live = useStudio.getState();
    const length = live.project.bars * BAR_STEPS;
    const step = (live.playing ? live.playhead : live.writeStep) % length;
    const chord = chordVoicing(live.project.key, live.project.scale, degree);
    void engine.previewNote("bass", chord.bass);
    void engine.previewNote("keys", chord.keys);
    void engine.previewNote("strings", chord.strings);
    void engine.previewNote("brass", chord.brass);
    live.transform((draft) => stackChord(draft, step, degree), `${label} chord across the band.`);
  }

  function saveScene() {
    const name = `${SECTIONS[view] ?? "Bar"} scene`;
    transform((draft) => {
      const clip = captureClip(draft, view, name);
      return { ...draft, clips: [clip, ...(draft.clips ?? [])].slice(0, 12) };
    }, `Saved “${name}”. It stays with this song.`);
  }
}

function Lane({
  label,
  children,
  selected,
  onSelect,
}: {
  label: string;
  children: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onSelect} className={`w-16 shrink-0 text-left text-xs ${selected ? "text-copper" : "text-mute"}`}>
        {label}
      </button>
      <div className="grid min-w-0 flex-1 gap-0.5" style={{ gridTemplateColumns: "repeat(16, minmax(0, 1fr))" }}>{children}</div>
    </div>
  );
}
