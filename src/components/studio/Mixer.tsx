import { useEffect, useState } from "react";
import { engine } from "@/audio/engine";
import { useStudio } from "@/studio/store";
import { gainForTarget } from "@/studio/lufs-target";
import { CHANNELS, CHANNEL_LABEL, type ChannelId } from "@/studio/types";

export function Mixer() {
  const project = useStudio((state) => state.project);
  const patch = useStudio((state) => state.patch);
  const setStatus = useStudio((state) => state.setStatus);
  const meters = useMeters();

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-raised p-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-lg">Master</h3>
          <Meter value={meters[7] ?? 0} />
        </div>
        <Slider
          label="Level"
          min={-24}
          max={6}
          step={0.5}
          value={project.master.gain}
          onChange={(gain) => patch((draft) => { draft.master.gain = gain; })}
        />
        <Slider
          label="Swing"
          min={0}
          max={0.5}
          step={0.01}
          value={project.swing}
          onChange={(swing) => patch((draft) => { draft.swing = swing; })}
        />
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Slider label="Low" min={-12} max={8} step={0.5} value={project.master.low} onChange={(low) => patch((draft) => { draft.master.low = low; })} />
          <Slider label="Mid" min={-12} max={8} step={0.5} value={project.master.mid} onChange={(mid) => patch((draft) => { draft.master.mid = mid; })} />
          <Slider label="High" min={-12} max={8} step={0.5} value={project.master.high} onChange={(high) => patch((draft) => { draft.master.high = high; })} />
        </div>
        <Slider
          label="Compress"
          min={-40}
          max={0}
          step={1}
          value={project.master.threshold}
          onChange={(threshold) => patch((draft) => { draft.master.threshold = threshold; })}
        />
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Slider label="Delay" min={0} max={0.8} step={0.01} value={project.space?.delay ?? 0} onChange={(delay) => patch((draft) => { draft.space = { delay, feedback: draft.space?.feedback ?? 0.32, room: draft.space?.room ?? 0.1 }; })} />
          <Slider label="Repeat" min={0} max={0.85} step={0.01} value={project.space?.feedback ?? 0.32} onChange={(feedback) => patch((draft) => { draft.space = { delay: draft.space?.delay ?? 0.14, feedback, room: draft.space?.room ?? 0.1 }; })} />
          <Slider label="Room" min={0} max={0.8} step={0.01} value={project.space?.room ?? 0.1} onChange={(room) => patch((draft) => { draft.space = { delay: draft.space?.delay ?? 0.14, feedback: draft.space?.feedback ?? 0.32, room }; })} />
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Slider label="Drive" min={0} max={1} step={0.01} value={project.color?.drive ?? 0} onChange={(drive) => patch((draft) => { draft.color = { drive, cutoff: draft.color?.cutoff ?? 1, pump: draft.color?.pump ?? 0 }; })} />
          <Slider label="Filter" min={0} max={1} step={0.01} value={project.color?.cutoff ?? 1} onChange={(cutoff) => patch((draft) => { draft.color = { drive: draft.color?.drive ?? 0, cutoff, pump: draft.color?.pump ?? 0 }; })} />
          <Slider label="Pump" min={0} max={1} step={0.01} value={project.color?.pump ?? 0} onChange={(pump) => patch((draft) => { draft.color = { drive: draft.color?.drive ?? 0, cutoff: draft.color?.cutoff ?? 1, pump }; })} />
        </div>
        <p className="mt-2 text-xs text-mute">Filter wide open is 1. Pump ducks the bass, keys, and strings when the kick hits.</p>
        <Loudness />
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="h-11 rounded-full bg-copper px-4 text-sm text-ink"
            onClick={() => {
              const gain = engine.balanceGain();
              if (gain == null) {
                setStatus("Play a few bars, then balance loudness.");
                return;
              }
              patch((draft) => { draft.master.gain = Math.round(gain * 10) / 10; });
              setStatus("Master nudged toward a steadier level.");
            }}
          >
            Balance loudness
          </button>
          <button
            type="button"
            className="h-11 rounded-full border border-line px-4 text-sm"
            onClick={() => {
              const reading = engine.loudness();
              const gain = gainForTarget(reading.momentary, project.master.gain);
              if (gain == null) {
                setStatus("Play until the meter moves, then aim for −14.");
                return;
              }
              patch((draft) => { draft.master.gain = gain; });
              setStatus("Master moved toward −14 from this moment. Not a gated integrated meter.");
            }}
          >
            Aim −14
          </button>
        </div>
      </div>
      {CHANNELS.map((id, index) => (
        <ChannelRow key={id} id={id} meter={meters[index] ?? 0} />
      ))}
    </div>
  );
}

function ChannelRow({ id, meter }: { id: ChannelId; meter: number }) {
  const mix = useStudio((state) => state.project.mix[id]);
  const patch = useStudio((state) => state.patch);
  return (
    <div className="rounded-2xl border border-line p-3">
      <div className="flex items-center gap-3">
        <div className="w-16 text-sm">{CHANNEL_LABEL[id]}</div>
        <Meter value={meter} />
        <div className="min-w-0 flex-1">
          <Slider
            label="Vol"
            min={-36}
            max={6}
            step={0.5}
            value={mix.volume}
            onChange={(volume) => patch((draft) => { draft.mix[id].volume = volume; })}
          />
        </div>
        <button
          type="button"
          aria-pressed={mix.mute}
          onClick={() => patch((draft) => { draft.mix[id].mute = !draft.mix[id].mute; })}
          className={`h-11 w-11 rounded-full text-xs ${mix.mute ? "bg-copper text-ink" : "bg-raised text-mute"}`}
        >
          M
        </button>
        <button
          type="button"
          aria-pressed={mix.solo}
          onClick={() => patch((draft) => { draft.mix[id].solo = !draft.mix[id].solo; })}
          className={`h-11 w-11 rounded-full text-xs ${mix.solo ? "bg-bone text-ink" : "bg-raised text-mute"}`}
        >
          S
        </button>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-mute">Tone and pan</summary>
        <Slider label="Pan" min={-1} max={1} step={0.01} value={mix.pan} onChange={(pan) => patch((draft) => { draft.mix[id].pan = pan; })} />
        <div className="grid grid-cols-3 gap-2">
          <Slider label="Low" min={-12} max={8} step={0.5} value={mix.eq.low} onChange={(low) => patch((draft) => { draft.mix[id].eq.low = low; })} />
          <Slider label="Mid" min={-12} max={8} step={0.5} value={mix.eq.mid} onChange={(mid) => patch((draft) => { draft.mix[id].eq.mid = mid; })} />
          <Slider label="High" min={-12} max={8} step={0.5} value={mix.eq.high} onChange={(high) => patch((draft) => { draft.mix[id].eq.high = high; })} />
        </div>
        <Slider
          label="Thresh"
          min={-40}
          max={0}
          step={1}
          value={mix.comp.threshold}
          onChange={(threshold) => patch((draft) => { draft.mix[id].comp.threshold = threshold; })}
        />
      </details>
    </div>
  );
}

function Loudness() {
  const [readout, setReadout] = useState({ momentary: -70, peak: -70 });
  useEffect(() => {
    let frame = 0;
    let last = 0;
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (time - last < 120) return;
      last = time;
      setReadout(engine.loudness());
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);
  const quiet = readout.momentary <= -60;
  return (
    <p className="mt-2 text-xs tabular-nums text-mute">
      {quiet ? "Play to measure" : `${readout.momentary.toFixed(1)} LUFS`}
      <span className="mx-1.5">·</span>
      {readout.peak <= -60 ? "— peak" : `${readout.peak.toFixed(1)} dB peak`}
    </p>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block text-xs text-mute">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="tabular-nums text-bone">{Number(value).toFixed(step < 1 ? 2 : 0)}</span>
      </span>
      <input
        suppressHydrationWarning
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 h-8 w-full"
      />
    </label>
  );
}

function Meter({ value }: { value: number }) {
  const height = Math.max(6, Math.min(100, Math.round(value * 320)));
  return (
    <div className="flex h-14 w-2 items-end overflow-hidden rounded-full bg-ink" aria-hidden>
      <div className="w-full bg-copper" style={{ height: `${height}%` }} />
    </div>
  );
}

function useMeters() {
  const [meters, setMeters] = useState<number[]>(() => Array(8).fill(0));
  useEffect(() => {
    let frame = 0;
    let last = 0;
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (time - last < 80) return;
      last = time;
      setMeters(Array.from(engine.levels));
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);
  return meters;
}
