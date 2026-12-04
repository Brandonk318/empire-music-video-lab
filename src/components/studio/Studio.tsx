import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Play, Square } from "lucide-react";
import { UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { engine } from "@/audio/engine";
import { bridge } from "@/studio/bridge";
import { stageClock } from "@/studio/stage-clock";
import { createTapTempo } from "@/studio/tap-tempo";
import { useStudio, type Pane } from "@/studio/store";
import { scaleTones } from "@/studio/theory";
import { DRUMS, KEYS, SCALES } from "@/studio/types";
import { Bench } from "@/components/studio/Bench";
import { Pads, Sequencer } from "@/components/studio/Perform";
import { StageCanvas } from "@/components/studio/StageCanvas";

const PANES: { id: Pane; label: string }[] = [
  { id: "pads", label: "Pads" },
  { id: "song", label: "Song" },
  { id: "stage", label: "Stage" },
  { id: "desk", label: "Desk" },
];

export function Studio() {
  const project = useStudio((state) => state.project);
  const status = useStudio((state) => state.status);
  const playing = useStudio((state) => state.playing);
  const pane = useStudio((state) => state.pane);
  const patch = useStudio((state) => state.patch);
  const setPane = useStudio((state) => state.setPane);
  const setPlaying = useStudio((state) => state.setPlaying);
  const setPlayhead = useStudio((state) => state.setPlayhead);
  const setStatus = useStudio((state) => state.setStatus);
  const playhead = useStudio((state) => state.playhead);
  const undo = useStudio((state) => state.undo);
  const redo = useStudio((state) => state.redo);
  const hydrate = useStudio((state) => state.hydrate);
  const [stageOn, setStageOn] = useState(false);
  const [click, setClick] = useState(false);
  const [countIn, setCountIn] = useState(false);
  const [countLeft, setCountLeft] = useState(0);
  const taps = useRef(createTapTempo());
  const countRef = useRef(false);
  countRef.current = countIn;

  useEffect(() => {
    setStageOn(true);
    void hydrate();
    engine.setStepHandler((index) => useStudio.getState().setPlayhead(index));
    engine.setCapture({
      onDrum: (id, velocity) => useStudio.getState().stampDrum(id, velocity),
      onNote: (note, velocity) => useStudio.getState().stampNote(note, velocity),
    });
    engine.sync(useStudio.getState().project);
    const unsubscribe = useStudio.subscribe((state, previous) => {
      if (state.project !== previous.project) engine.sync(state.project);
    });
    let frame = 0;
    let lastCount = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      engine.tickMeters();
      if (stageClock.counting !== lastCount) {
        lastCount = stageClock.counting;
        setCountLeft(lastCount);
      }
      const video = bridge.video;
      if (video && useStudio.getState().playing && Number.isFinite(video.duration) && video.duration > 0) {
        const at = engine.seconds() % video.duration;
        if (Math.abs(video.currentTime - at) > 0.28) video.currentTime = at;
        if (video.paused) void video.play().catch(() => undefined);
      }
    };
    frame = requestAnimationFrame(loop);
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (event.code === "Space") {
        event.preventDefault();
        void (async () => {
          const live = useStudio.getState();
          if (live.playing) {
            engine.stop();
            live.setPlaying(false);
            live.setPlayhead(0);
            live.setStatus("Stopped.");
            return;
          }
          try {
            engine.sync(live.project);
            await engine.play({ countIn: countRef.current });
            useStudio.getState().setPlaying(true);
            useStudio.getState().setStatus(countRef.current ? "Counting in." : "Rolling.");
          } catch {
            useStudio.getState().setStatus("The audio engine couldn't start.");
          }
        })();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.code === "KeyZ") {
        event.preventDefault();
        if (event.shiftKey) useStudio.getState().redo();
        else useStudio.getState().undo();
        return;
      }
      if (event.repeat) return;
      const drumAt = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8"].indexOf(event.code);
      if (drumAt >= 0) {
        const id = DRUMS[drumAt];
        if (!id) return;
        void engine.previewDrum(id);
        useStudio.getState().stampDrum(id, 0.92);
        return;
      }
      const toneAt = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK"].indexOf(event.code);
      if (toneAt >= 0) {
        const live = useStudio.getState();
        const octave = live.inst === "bass" ? 2 : 3;
        const note = scaleTones(live.project.key, live.project.scale, octave)[toneAt];
        if (!note) return;
        void engine.previewNote(live.inst, note);
        live.stampNote(note, 0.8);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      engine.stop();
      engine.stopMic();
    };
    // Transport toggle reads the store live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrate]);

  const show = (id: Pane) => (pane === id ? "block" : "hidden lg:block");

  return (
    <main className="min-h-dvh bg-ink text-bone">
      <header className="sticky top-0 z-20 border-b border-line bg-ink/95 px-3 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2">
          <div className="mr-1 flex items-center gap-2">
            <span className="inline-block size-3 rotate-45 bg-copper" aria-hidden />
            <span className="font-display text-xl tracking-wide">ENGINEER 9</span>
          </div>
          <input
            aria-label="Project name"
            value={project.name}
            onChange={(event) => patch((draft) => { draft.name = event.target.value.slice(0, 80); })}
            className="h-11 w-36 rounded-full border border-line bg-panel px-3 text-sm sm:w-44"
          />
          <label className="flex h-11 items-center gap-2 rounded-full border border-line bg-panel px-3 text-xs text-mute">
            BPM
            <input
              aria-label="Tempo"
              type="number"
              min={40}
              max={200}
              value={project.bpm}
              onChange={(event) => patch((draft) => { draft.bpm = Math.min(200, Math.max(40, Number(event.target.value) || 96)); })}
              className="w-14 bg-transparent text-sm text-bone tabular-nums outline-none"
            />
          </label>
          <select
            aria-label="Key"
            value={project.key}
            onChange={(event) => patch((draft) => { draft.key = event.target.value; })}
            className="h-11 rounded-full border border-line bg-panel px-3 text-sm"
          >
            {KEYS.map((key) => (
              <option key={key} value={key}>{key}</option>
            ))}
          </select>
          <select
            aria-label="Scale"
            value={project.scale}
            onChange={(event) => patch((draft) => { draft.scale = event.target.value as typeof project.scale; })}
            className="h-11 rounded-full border border-line bg-panel px-3 text-sm"
          >
            {SCALES.map((scale) => (
              <option key={scale} value={scale}>{scale}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void toggleTransport()}
            className="grid size-12 place-items-center rounded-full bg-copper text-ink"
            aria-label={playing ? "Stop" : "Play"}
          >
            {playing ? <Square className="size-4 fill-current" /> : <Play className="size-5 fill-current" />}
          </button>
          <p className="w-16 text-center text-sm tabular-nums text-bone" aria-live="polite">
            {countLeft > 0 ? `Count ${countLeft}` : `${Math.floor(playhead / 16) + 1}.${Math.floor((playhead % 16) / 4) + 1}.${(playhead % 4) + 1}`}
          </p>
          <button type="button" className="h-11 rounded-full border border-line px-3 text-xs" onClick={tapTempo}>
            Tap
          </button>
          <button
            type="button"
            aria-pressed={click}
            onClick={() => {
              const next = !click;
              setClick(next);
              engine.setClick(next);
              setStatus(next ? "Click is on." : "Click is off.");
            }}
            className={`h-11 rounded-full px-3 text-xs ${click ? "bg-copper text-ink" : "border border-line"}`}
          >
            Click
          </button>
          <button
            type="button"
            aria-pressed={countIn}
            onClick={() => {
              setCountIn((value) => !value);
              setStatus(!countIn ? "One bar count-in." : "Count-in off.");
            }}
            className={`h-11 rounded-full px-3 text-xs ${countIn ? "bg-bone text-ink" : "border border-line"}`}
          >
            Count
          </button>
          <button type="button" className="h-11 rounded-full border border-line px-3 text-xs" onClick={undo}>
            Undo
          </button>
          <button type="button" className="hidden h-11 rounded-full border border-line px-3 text-xs sm:inline" onClick={redo}>
            Redo
          </button>
          <p className="min-w-0 flex-1 truncate text-xs text-mute">{status}</p>
          <AuthSlot />
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-3 px-3 py-3 pb-24 lg:grid-cols-12 lg:pb-6">
        <div className={`${show("pads")} lg:col-span-3`}>
          <Pads />
        </div>
        <div className="min-w-0 space-y-3 lg:col-span-6">
          <div className={`${show("stage")} stage-well h-56 overflow-hidden rounded-2xl border border-line lg:block lg:h-64`}>
            {stageOn ? <StageCanvas /> : <div className="h-full w-full" />}
          </div>
          <div className={show("song")}>
            <Sequencer />
          </div>
        </div>
        <div className={`${show("desk")} min-w-0 lg:col-span-3`}>
          <Bench />
        </div>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-ink lg:hidden">
        {PANES.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPane(item.id)}
            className={`h-14 text-sm ${pane === item.id ? "text-copper" : "text-mute"}`}
          >
            {item.label}
          </button>
        ))}
      </nav>
    </main>
  );

  function tapTempo() {
    const bpm = taps.current.tap();
    if (!bpm) {
      setStatus("Tap again to set the tempo.");
      return;
    }
    const next = Math.min(200, Math.max(40, bpm));
    patch((draft) => {
      draft.bpm = next;
    });
    setStatus(`Tempo ${next}.`);
  }

  async function toggleTransport() {
    if (useStudio.getState().playing) {
      engine.stop();
      setPlaying(false);
      setPlayhead(0);
      setStatus("Stopped.");
      return;
    }
    try {
      engine.sync(useStudio.getState().project);
      await engine.play({ countIn });
      setPlaying(true);
      setStatus(countIn ? "Counting in." : "Rolling.");
    } catch {
      setStatus("The audio engine couldn't start.");
    }
  }
}

function AuthSlot() {
  const { user, isPending } = useCurrentUserState();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || isPending) return <div className="h-9 w-24 rounded-full bg-panel" aria-hidden />;
  if (!user) {
    return (
      <Link to="/login" className="inline-flex h-11 items-center rounded-full border border-line px-4 text-sm">
        Sign in
      </Link>
    );
  }
  return (
    <div className="max-w-48 overflow-hidden">
      <UserButton />
    </div>
  );
}

