import { useEffect, useRef, useState } from "react";
import { engine } from "@/audio/engine";
import { detectKey, detectTempo, type KeyGuess, type TempoGuess } from "@/audio/song-meter";
import type { StripMode } from "@/audio/vocal-strip";
import { originalizeProject } from "@/studio/original-parts";
import { useStudio } from "@/studio/store";

export function Originalize({
  songKey,
  onPeaks,
}: {
  songKey: number;
  onPeaks: (peaks: number[]) => void;
}) {
  const setStatus = useStudio((state) => state.setStatus);
  const setPlaying = useStudio((state) => state.setPlaying);
  const transform = useStudio((state) => state.transform);
  const [mode, setMode] = useState<StripMode>("center");
  const [amount, setAmount] = useState(0.82);
  const [percent, setPercent] = useState(3);
  const [semis, setSemis] = useState(1);
  const [busy, setBusy] = useState(false);
  const [guess, setGuess] = useState<(TempoGuess & KeyGuess) | null>(null);
  const baseBpm = useRef(96);

  useEffect(() => {
    if (!songKey) return;
    const audio = engine.sourceAudio();
    if (!audio) {
      setGuess(null);
      return;
    }
    setPercent(3);
    setSemis(1);
    setAmount(0.82);
    engine.setTapeTune(1, 0);
    baseBpm.current = useStudio.getState().project.bpm;
    let cancel = false;
    const timer = window.setTimeout(() => {
      if (cancel) return;
      const tempo = detectTempo(audio);
      const key = detectKey(audio);
      if (cancel) return;
      if (tempo.confidence > 0.15) baseBpm.current = tempo.bpm;
      setGuess({ ...tempo, ...key });
    }, 0);
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [songKey]);

  const ratio = 1 + percent / 100;

  return (
    <div className="rounded-2xl border border-line bg-raised p-3">
      <h3 className="font-display text-lg">Originalize</h3>
      <p className="mt-1 text-xs text-pretty text-mute">
        Load any song, pull the vocal down, then nudge tempo and pitch. The new drums and chords are written here. They are not a copy of the record.
      </p>
      {guess ? (
        <p className="mt-2 text-xs tabular-nums text-bone">
          {guess.confidence > 0.15 ? `Heard ${guess.bpm} bpm` : "Tempo unclear"}
          {guess.confidence >= 0.45 ? ` · ${guess.key} ${guess.scale}` : ""}
          {` · nudge ${percent > 0 ? "+" : ""}${percent}% · ${semis > 0 ? "+" : ""}${semis} st`}
        </p>
      ) : (
        <p className="mt-2 text-xs text-mute">Load a song to start.</p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Vocal strip mode">
        <ModeButton current={mode} id="center" onPick={setMode}>
          Center vocal
        </ModeButton>
        <ModeButton current={mode} id="words" onPick={setMode}>
          All words
        </ModeButton>
      </div>
      <p className="mt-2 text-xs text-pretty text-mute">
        {mode === "center"
          ? "Drops the singer in the middle. Wide doubles, kick, and bass stay. A mono file has nothing to cancel."
          : "Thins the voice range on both sides, so doubles and mono vocals drop too. Kick, bass, and air stay. Not a neural split."}
      </p>
      <div className="mt-3 space-y-2">
        <Tune label="Vocal strip" min={0} max={1} step={0.01} value={amount} display={`${Math.round(amount * 100)}%`} onChange={setAmount} />
        <Tune
          label="Tempo"
          min={-8}
          max={8}
          step={1}
          value={percent}
          display={`${percent > 0 ? "+" : ""}${percent}%`}
          onChange={(value) => {
            setPercent(value);
            engine.setTapeTune(1 + value / 100, semis);
          }}
          onCommit={(value) => writeTempo(value, semis)}
        />
        <Tune
          label="Pitch"
          min={-3}
          max={3}
          step={1}
          value={semis}
          display={`${semis > 0 ? "+" : ""}${semis} st`}
          onChange={(value) => {
            setSemis(value);
            engine.setTapeTune(ratio, value);
          }}
          onCommit={(value) => writeTempo(percent, value)}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="h-11 rounded-full bg-copper px-4 text-sm text-ink disabled:opacity-40" onClick={() => void run(true)}>
          Originalize
        </button>
        <button type="button" disabled={busy} className="h-11 rounded-full border border-line px-4 text-sm disabled:opacity-40" onClick={() => void run(false)}>
          Strip vocals
        </button>
        <button type="button" disabled={busy} className="h-11 rounded-full border border-line px-4 text-sm disabled:opacity-40" onClick={() => void restore()}>
          Voice back
        </button>
      </div>
    </div>
  );

  function writeTempo(nextPercent: number, nextSemis: number) {
    const bpm = Math.min(200, Math.max(40, Math.round(baseBpm.current * (1 + nextPercent / 100))));
    if (bpm !== useStudio.getState().project.bpm) {
      useStudio.getState().patch((draft) => {
        draft.bpm = bpm;
      });
    }
    engine.setTapeTune(1 + nextPercent / 100, nextSemis);
  }

  function finishStatus(full: boolean, bpm: number, mono: boolean, stripped: boolean): string {
    const undo = " Undo brings the old bed back.";
    if (!stripped) {
      return full ? `Originalized at ${bpm} bpm.${undo}` : "Turn the vocal strip up. At zero the voice stays put.";
    }
    if (mode === "center" && mono) {
      const line = "That recording is mono, so the voice has no center to cancel.";
      return full ? `Originalized at ${bpm} bpm. ${line}${undo}` : `${line} Tempo and pitch still apply.`;
    }
    if (mode === "center") {
      const line = "Center vocal pulled down. Kick and bass stay. A wide vocal double can remain.";
      return full ? `Originalized at ${bpm} bpm. ${line}${undo}` : line;
    }
    const line = mono
      ? "Voice range pulled down on this mono file. Kick, bass, and the top air stay."
      : "Voice range pulled down, center and sides. Kick, bass, and the top air stay. Guitars and snare in that range can thin out.";
    return full ? `Originalized at ${bpm} bpm. ${line}${undo}` : line;
  }

  async function run(full: boolean) {
    if (!engine.sourceAudio()) {
      setStatus("Load a song on the tape first.");
      return;
    }
    setBusy(true);
    try {
      const stripped = amount > 0.02;
      setStatus(full ? (stripped ? "Stripping the vocal and writing a new bed…" : "Writing a new bed…") : "Stripping the vocal…");
      await new Promise((resolve) => setTimeout(resolve, 20));
      const result = stripped ? await engine.stripTape(amount, mode) : { mono: false };
      engine.setTapeTune(ratio, semis);
      onPeaks(engine.peaks());
      const bpm = Math.min(200, Math.max(40, Math.round(baseBpm.current * ratio)));
      const note = finishStatus(full, bpm, result.mono, stripped);
      if (full) {
        const lockKey = Boolean(guess && guess.confidence >= 0.45);
        transform(
          (project) => originalizeProject(project, {
            bpm,
            key: lockKey ? guess?.key : undefined,
            scale: lockKey ? guess?.scale : undefined,
          }),
          note,
        );
        const live = useStudio.getState();
        engine.sync(live.project);
        if (!live.playing) {
          await engine.play();
          setPlaying(true);
        }
      } else {
        setStatus(note);
      }
    } catch {
      setStatus(full ? "Couldn't originalize that song." : "Couldn't strip that vocal.");
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!engine.sourceAudio()) {
      setStatus("Load a song on the tape first.");
      return;
    }
    setBusy(true);
    try {
      await engine.restoreTape();
      engine.setTapeTune(ratio, semis);
      onPeaks(engine.peaks());
      setStatus("Original vocal is back on the tape.");
    } catch {
      setStatus("Couldn't restore the vocal.");
    } finally {
      setBusy(false);
    }
  }
}

function ModeButton({
  current,
  id,
  onPick,
  children,
}: {
  current: StripMode;
  id: StripMode;
  onPick: (mode: StripMode) => void;
  children: string;
}) {
  const on = current === id;
  return (
    <button
      type="button"
      aria-pressed={on}
      className={`h-11 rounded-full px-3 text-sm ${on ? "bg-copper text-ink" : "border border-line text-bone"}`}
      onClick={() => onPick(id)}
    >
      {children}
    </button>
  );
}

function Tune({
  label,
  min,
  max,
  step,
  value,
  display,
  onChange,
  onCommit,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
}) {
  return (
    <label className="block text-xs text-mute">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="tabular-nums text-bone">{display}</span>
      </span>
      <input
        suppressHydrationWarning
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={(event) => onCommit?.(Number((event.target as HTMLInputElement).value))}
        className="mt-1 h-8 w-full"
      />
    </label>
  );
}
