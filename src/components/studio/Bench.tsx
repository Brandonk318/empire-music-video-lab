import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { engine } from "@/audio/engine";
import { askStudio } from "@/server/assistant.functions";
import { listCloudProjects, saveCloudProject, type CloudProject } from "@/server/projects.functions";
import { bridge } from "@/studio/bridge";
import { normalizeProject } from "@/studio/theory";
import { lockNotes } from "@/studio/scale-lock";
import { useStudio } from "@/studio/store";
import { DRUMS, DRUM_LABEL } from "@/studio/types";
import { Mixer } from "@/components/studio/Mixer";
import { Originalize } from "@/components/studio/Originalize";

type SpeechCtor = new () => {
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
};

export function Bench() {
  const desk = useStudio((state) => state.desk);
  const setDesk = useStudio((state) => state.setDesk);
  return (
    <section className="rounded-2xl border border-line bg-panel p-3">
      <div className="grid grid-cols-4 gap-1 rounded-full bg-ink p-1" role="tablist">
        {(
          [
            ["mix", "Mix"],
            ["voice", "Voice"],
            ["tape", "Tape"],
            ["cloud", "Cloud"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={desk === id}
            onClick={() => setDesk(id)}
            className={`h-10 rounded-full text-xs ${desk === id ? "bg-copper text-ink" : "text-mute"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {desk === "mix" ? <Mixer /> : null}
        {desk === "voice" ? <VoiceBench /> : null}
        {desk === "tape" ? <TapeBench /> : null}
        {desk === "cloud" ? <CloudBench /> : null}
      </div>
    </section>
  );
}

function VoiceBench() {
  const project = useStudio((state) => state.project);
  const patch = useStudio((state) => state.patch);
  const setStatus = useStudio((state) => state.setStatus);
  const refit = useStudio((state) => state.refit);
  const humanizeHits = useStudio((state) => state.humanizeHits);
  const scatter = useStudio((state) => state.scatter);
  const clearDrums = useStudio((state) => state.clearDrums);
  const [print, setPrint] = useState(false);
  const [prompt, setPrompt] = useState("Give the hats a night-drive pattern and a bass answer.");
  const [reply, setReply] = useState("");
  const [asking, setAsking] = useState(false);
  const [ollamaUrl, setOllamaUrl] = useState("http://127.0.0.1:11434");
  const [model, setModel] = useState("llama3.2");

  useEffect(() => {
    engine.setCapture({ print });
  }, [print]);

  return (
    <div className="space-y-3">
      <label className="block text-xs text-mute">
        Lyric line
        <textarea
          value={project.lyrics}
          onChange={(event) => patch((draft) => { draft.lyrics = event.target.value.slice(0, 400); })}
          rows={2}
          className="mt-1 w-full rounded-2xl border border-line bg-raised p-3 text-sm text-bone"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={project.sing}
          onClick={() => patch((draft) => { draft.sing = !draft.sing; })}
          className={`h-11 rounded-full px-4 text-sm ${project.sing ? "bg-copper text-ink" : "border border-line text-bone"}`}
        >
          {project.sing ? "Vox is singing" : "Sing the keys"}
        </button>
        <button type="button" onClick={dictate} className="h-11 rounded-full border border-line px-4 text-sm">
          Dictate
        </button>
        <button
          type="button"
          onClick={() => {
            if (!reply) {
              setStatus("Ask for a note first, then speak it.");
              return;
            }
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(reply);
            utterance.rate = 0.96;
            window.speechSynthesis.speak(utterance);
          }}
          className="h-11 rounded-full border border-line px-4 text-sm"
        >
          Speak reply
        </button>
      </div>
      <p className="text-xs text-pretty text-mute">
        Vox print is an on-device formant singer on the keys line. Dictate uses this browser’s speech engine. Whisper, Piper, and DiffSinger checkpoints are too heavy to ship in the page, so the desk does the same jobs locally.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void listen("hits")}>
          Beatbox
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void listen("pitch")}>
          Pitch to MIDI
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => engine.stopMic()}>
          Mic off
        </button>
        <button
          type="button"
          aria-pressed={print}
          onClick={() => setPrint((value) => !value)}
          className={`h-11 rounded-full px-4 text-sm ${print ? "bg-copper text-ink" : "border border-line"}`}
        >
          {print ? "Printing hits" : "Print into song"}
        </button>
        <button
          type="button"
          className="h-11 rounded-full border border-line px-4 text-sm"
          onClick={() => {
            void engine.enableMidi().then((message) => setStatus(message)).catch(() => setStatus("MIDI permission was blocked."));
          }}
        >
          Connect MIDI
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["piano", "Piano"],
            ["strings", "Strings"],
            ["trumpet", "Trumpet"],
            ["choir", "Choir"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="h-11 rounded-full border border-line px-4 text-sm"
            onClick={() => {
              setStatus(`Loading ${label.toLowerCase()} samples…`);
              void engine
                .loadSoundfont(id)
                .then(() => setStatus(`${label} samples are on the desk.`))
                .catch(() => setStatus("Those samples didn't load. The synth voice stays on."));
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="h-11 rounded-full bg-raised px-4 text-sm" onClick={refit}>Refit harmony</button>
        <button type="button" className="h-11 rounded-full bg-raised px-4 text-sm" onClick={humanizeHits}>Humanize</button>
        <button type="button" className="h-11 rounded-full bg-raised px-4 text-sm" onClick={() => scatter("hat", 11)}>Scatter hats</button>
        <button type="button" className="h-11 rounded-full bg-raised px-4 text-sm" onClick={() => scatter("kick", 4)}>Four kicks</button>
        <button type="button" className="h-11 rounded-full bg-raised px-4 text-sm" onClick={clearDrums}>Clear drums</button>
      </div>
      <label className="block text-xs text-mute">
        Ask the desk
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={2}
          className="mt-1 w-full rounded-2xl border border-line bg-raised p-3 text-sm text-bone"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={asking} className="h-11 rounded-full bg-copper px-4 text-sm text-ink disabled:opacity-50" onClick={() => void askGrok()}>
          {asking ? "Thinking" : "Ask Engineer"}
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void askLocal()}>
          Ask local model
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={ollamaUrl}
          onChange={(event) => setOllamaUrl(event.target.value)}
          aria-label="Local model URL"
          className="h-11 rounded-full border border-line bg-raised px-3 text-sm"
        />
        <input
          value={model}
          onChange={(event) => setModel(event.target.value)}
          aria-label="Local model name"
          className="h-11 rounded-full border border-line bg-raised px-3 text-sm"
        />
      </div>
      {reply ? <p className="text-sm text-pretty text-bone">{reply}</p> : null}
      <p className="text-xs text-mute">
        Local model expects Ollama on your machine with open origins. Drums: {DRUMS.map((id) => DRUM_LABEL[id]).slice(0, 3).join(", ")} and the rest live on the pads.
      </p>
    </div>
  );

  function dictate() {
    const host = window as Window & { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
    const Ctor = host.SpeechRecognition ?? host.webkitSpeechRecognition;
    if (!Ctor) {
      setStatus("This browser has no speech recognition.");
      return;
    }
    const recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript ?? "";
      if (!text) return;
      patch((draft) => { draft.lyrics = text.slice(0, 400); });
      setStatus("Lyric captured.");
    };
    recognition.onerror = () => setStatus("Dictation stopped.");
    recognition.start();
    setStatus("Listening for a lyric.");
  }

  async function listen(mode: "hits" | "pitch") {
    try {
      await engine.startMic(mode);
      setStatus(mode === "hits" ? "Beatbox into the drums. Turn on print to write them." : "Sing a note. It quantizes into the key.");
    } catch {
      setStatus("Microphone permission was blocked.");
    }
  }

  async function askGrok() {
    setAsking(true);
    try {
      const result = await askStudio({
        data: {
          prompt,
          context: `${project.name}, ${project.bpm} bpm, key ${project.key} ${project.scale}, ${project.bars} bar pattern. Lyrics: ${project.lyrics}`,
        },
      });
      if (!result.ok) {
        setReply("");
        setStatus(result.error);
        return;
      }
      setReply(result.text);
      setStatus("Note from the desk.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setStatus(message.toLowerCase().includes("unauthorized") ? "Sign in to ask the studio assistant." : "The assistant didn't answer.");
    } finally {
      setAsking(false);
    }
  }

  async function askLocal() {
    setAsking(true);
    try {
      const response = await fetch(`${ollamaUrl.replace(/\/$/, "")}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          messages: [{ role: "user", content: `${prompt}\nSong: ${project.key} ${project.scale} at ${project.bpm} bpm.` }],
        }),
      });
      if (!response.ok) throw new Error("bad status");
      const body = (await response.json()) as { message?: { content?: string }; response?: string };
      const text = body.message?.content ?? body.response ?? "";
      if (!text) throw new Error("empty");
      setReply(text);
      setStatus("Answer from the local model.");
    } catch {
      setStatus("Couldn't reach a local model. Start Ollama and allow this origin, or ask Engineer.");
    } finally {
      setAsking(false);
    }
  }
}

function TapeBench() {
  const setStatus = useStudio((state) => state.setStatus);
  const playing = useStudio((state) => state.playing);
  const setPlaying = useStudio((state) => state.setPlaying);
  const adopt = useStudio((state) => state.adopt);
  const project = useStudio((state) => state.project);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [takes, setTakes] = useState<Array<{ id: string; name: string; duration: number }>>([]);
  const [songKey, setSongKey] = useState(0);
  const cameraRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const midiRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    void refreshTakes();
  }, [project.id]);

  return (
    <div className="space-y-3">
      <input
        ref={fileRef}
        type="file"
        accept="audio/*,video/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void takeFile(file);
          event.target.value = "";
        }}
      />
      <input
        ref={midiRef}
        type="file"
        accept=".mid,.midi,audio/midi"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importMidi(file);
          event.target.value = "";
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="h-11 rounded-full bg-copper px-4 text-sm text-ink" onClick={() => fileRef.current?.click()}>
          Load audio or video
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void toggleCamera()}>
          {cameraOn ? "Close camera" : "Open camera"}
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void bounce()}>
          Bounce loop
        </button>
      </div>
      <Originalize songKey={songKey} onPeaks={setPeaks} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void renderWav(false)}>
          WAV
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void renderStem("drums")}>
          Drums stem
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void renderStem("music")}>
          Music stem
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void renderWav(true)}>
          Keep take
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void shareFile()}>
          Listen file
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void exportMidi()}>
          MIDI out
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => midiRef.current?.click()}>
          MIDI in
        </button>
        <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => useStudio.getState().transform((draft) => lockNotes(draft), "Notes locked to the key.")}>
          Lock to key
        </button>
      </div>
      <Waveform peaks={peaks} />
      {videoUrl ? (
        <video
          src={videoUrl}
          playsInline
          muted
          className="aspect-video w-full rounded-2xl bg-ink"
          ref={(node) => {
            bridge.video = node;
          }}
        />
      ) : null}
      <video ref={cameraRef} playsInline muted autoPlay className={`aspect-video w-full rounded-2xl bg-ink ${cameraOn ? "" : "hidden"}`} />
      <p className="text-xs text-pretty text-mute">
        Stems, WAV, MIDI, and the listen file are written on this device. Nothing waits on an export queue. A full ffmpeg transcode needs isolation headers that would break this preview.
      </p>
      {takes.length ? (
        <div className="space-y-2">
          {takes.map((take) => (
            <div key={take.id} className="flex items-center gap-2">
              <button type="button" className="h-10 flex-1 rounded-full bg-raised px-3 text-left text-xs" onClick={() => void audition(take.id)}>
                {take.name}
              </button>
              <button type="button" className="h-10 rounded-full border border-line px-3 text-xs" onClick={() => void dropTake(take.id)}>
                Drop
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );

  async function refreshTakes() {
    try {
      const { listTakes } = await import("@/studio/takes");
      const rows = await listTakes(project.id);
      setTakes(rows.map((row) => ({ id: row.id, name: row.name, duration: row.duration })));
    } catch {
      setTakes([]);
    }
  }

  function download(blob: Blob, extension: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${project.name.replace(/[^\w-]+/g, "-").toLowerCase() || "engineer-9"}${extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function renderWav(keep: boolean) {
    try {
      if (!playing) {
        engine.sync(project);
        await engine.play();
        setPlaying(true);
      }
      setStatus(keep ? "Recording a take…" : "Rendering WAV…");
      const blob = await engine.renderWav();
      download(blob, ".wav");
      if (keep) {
        const { saveTake } = await import("@/studio/takes");
        const id = crypto.randomUUID();
        await saveTake(
          { id, projectId: project.id, name: `Take ${new Date().toLocaleTimeString()}`, createdAt: Date.now(), duration: blob.size },
          await blob.arrayBuffer(),
        );
        await refreshTakes();
        setStatus("WAV saved, and the take is on the shelf.");
        return;
      }
      setStatus("WAV is ready.");
    } catch {
      setStatus("Couldn't render WAV.");
    }
  }

  async function renderStem(which: "drums" | "music") {
    try {
      if (!playing) {
        engine.sync(project);
        await engine.play();
        setPlaying(true);
      }
      setStatus(which === "drums" ? "Rendering the drum stem…" : "Rendering the music stem…");
      const blob = await engine.renderStem(which);
      download(blob, which === "drums" ? "-drums.wav" : "-music.wav");
      setStatus(which === "drums" ? "Drum stem is ready." : "Music stem is ready.");
    } catch {
      setStatus("Couldn't render that stem.");
    }
  }

  async function shareFile() {
    try {
      const { buildShareHtml } = await import("@/studio/share-page");
      download(new Blob([buildShareHtml(project)], { type: "text/html" }), ".html");
      setStatus("Listen file saved. It plays in any browser.");
    } catch {
      setStatus("Couldn't build the listen file.");
    }
  }

  async function exportMidi() {
    try {
      const { projectToMidi } = await import("@/studio/midi-file");
      const bytes = projectToMidi(project);
      const copy = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(copy).set(bytes);
      download(new Blob([copy], { type: "audio/midi" }), ".mid");
      setStatus("MIDI file saved.");
    } catch {
      setStatus("Couldn't write MIDI.");
    }
  }

  async function importMidi(file: File) {
    try {
      const { midiToProject } = await import("@/studio/midi-file");
      const next = midiToProject(new Uint8Array(await file.arrayBuffer()), project);
      await adopt(next);
      setStatus("MIDI landed on the lanes.");
    } catch {
      setStatus("That file isn't a MIDI song this desk can read.");
    }
  }

  async function audition(id: string) {
    try {
      const { loadTakeWav } = await import("@/studio/takes");
      const wav = await loadTakeWav(id);
      if (!wav) {
        setStatus("That take is gone.");
        return;
      }
      const audio = await engine.decodeFile(wav);
      await engine.loadSample(audio);
      setPeaks(engine.peaks());
      setSongKey((key) => key + 1);
      setStatus("Take is looping on the tape channel.");
    } catch {
      setStatus("Couldn't play that take.");
    }
  }

  async function dropTake(id: string) {
    try {
      const { deleteTake } = await import("@/studio/takes");
      await deleteTake(id);
      await refreshTakes();
      setStatus("Take dropped.");
    } catch {
      setStatus("Couldn't drop that take.");
    }
  }

  async function takeFile(file: File) {
    if (file.type.startsWith("video")) {
      setVideoUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return URL.createObjectURL(file);
      });
    } else {
      bridge.video = null;
      setVideoUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
    }
    try {
      const audio = await engine.decodeFile(await file.arrayBuffer());
      await engine.loadSample(audio);
      setPeaks(engine.peaks());
      setSongKey((key) => key + 1);
      setStatus(file.type.startsWith("video") ? "Picture and audio are on the tape channel." : "Sample is looping on the tape channel.");
    } catch {
      setStatus(file.type.startsWith("video") ? "Picture is in. This file's audio couldn't be decoded." : "Couldn't decode that audio file.");
    }
  }

  async function toggleCamera() {
    if (cameraOn) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (cameraRef.current) cameraRef.current.srcObject = null;
      setCameraOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      streamRef.current = stream;
      if (cameraRef.current) cameraRef.current.srcObject = stream;
      setCameraOn(true);
      setStatus("Camera is live. It stays on this device.");
    } catch {
      setStatus("Camera permission was blocked.");
    }
  }

  async function bounce() {
    try {
      if (!playing) {
        engine.sync(project);
        await engine.play();
        setPlaying(true);
      }
      setStatus("Bouncing one loop…");
      const blob = await engine.recordLoop();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${project.name.replace(/\s+/g, "-").toLowerCase() || "engineer-9"}.webm`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setStatus("Loop bounced.");
    } catch {
      setStatus("Couldn't record the loop.");
    }
  }
}

function Waveform({ peaks }: { peaks: number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const width = canvas.width;
    const height = canvas.height;
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#1e2129";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#e09a4e";
    if (!peaks.length) return;
    const gap = width / peaks.length;
    peaks.forEach((peak, index) => {
      const bar = Math.max(2, peak * (height - 8));
      context.fillRect(index * gap + 1, (height - bar) / 2, Math.max(1, gap - 2), bar);
    });
  }, [peaks]);
  return <canvas ref={ref} width={640} height={96} className="h-16 w-full rounded-2xl" />;
}

function CloudBench() {
  const project = useStudio((state) => state.project);
  const library = useStudio((state) => state.library);
  const load = useStudio((state) => state.load);
  const createNew = useStudio((state) => state.createNew);
  const duplicate = useStudio((state) => state.duplicate);
  const removeCurrent = useStudio((state) => state.removeCurrent);
  const adopt = useStudio((state) => state.adopt);
  const setStatus = useStudio((state) => state.setStatus);
  const { user, isPending } = useCurrentUserState();
  const [mounted, setMounted] = useState(false);
  const [remote, setRemote] = useState<CloudProject[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-display text-lg">On this device</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void createNew()}>New</button>
          <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void duplicate()}>Duplicate</button>
          <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void removeCurrent()}>Delete</button>
          <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={download}>Export</button>
          <button type="button" className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => fileRef.current?.click()}>Import</button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importFile(file);
          }}
        />
        <ul className="mt-3 space-y-1">
          {library.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => void load(item.id)}
                className={`flex h-11 w-full items-center justify-between rounded-full px-3 text-left text-sm ${
                  item.id === project.id ? "bg-copper text-ink" : "bg-raised text-bone"
                }`}
              >
                <span className="truncate">{item.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="font-display text-lg">Cloud library</h3>
        <p className="mt-1 text-xs text-pretty text-mute">
          Sign in and projects copy to your account. After publish they live in the hosted database and follow that login. This browser always keeps the local copy.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {!mounted || isPending ? <div className="h-11 w-28 rounded-full bg-raised" /> : null}
          {mounted && !isPending && !user ? (
            <Link to="/login" className="inline-flex h-11 items-center rounded-full bg-copper px-4 text-sm text-ink">
              Sign in
            </Link>
          ) : null}
          {mounted && !isPending && user ? (
            <>
              <button type="button" disabled={busy} className="h-11 rounded-full bg-copper px-4 text-sm text-ink disabled:opacity-50" onClick={() => void push()}>
                Save to cloud
              </button>
              <button type="button" disabled={busy} className="h-11 rounded-full border border-line px-4 text-sm" onClick={() => void pull()}>
                Refresh cloud
              </button>
            </>
          ) : null}
        </div>
        <ul className="mt-3 space-y-1">
          {remote.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => openRemote(item)} className="flex h-11 w-full items-center rounded-full bg-raised px-3 text-left text-sm">
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-mute">
        Engines in the desk: Tone.js, three.js, tonal, MusyngKite soundfonts, Web MIDI, and the Web Audio API.
      </p>
    </div>
  );

  function download() {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${project.name.replace(/\s+/g, "-").toLowerCase() || "engineer-9"}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function importFile(file: File) {
    try {
      const parsed = normalizeProject(JSON.parse(await file.text()));
      if (!parsed) throw new Error("bad");
      parsed.id = crypto.randomUUID();
      await adopt(parsed);
    } catch {
      setStatus("That file isn't an Engineer 9 session.");
    }
  }

  async function push() {
    setBusy(true);
    try {
      await saveCloudProject({
        data: { id: project.id, name: project.name, payload: JSON.stringify(project) },
      });
      setStatus("Saved to your cloud library.");
      await pull();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setStatus(message.toLowerCase().includes("unauthorized") ? "Sign in to sync this desk." : "Cloud save didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  async function pull() {
    setBusy(true);
    try {
      const rows = await listCloudProjects();
      setRemote(rows);
      setStatus(rows.length ? "Cloud library updated." : "No cloud projects yet.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setStatus(message.toLowerCase().includes("unauthorized") ? "Sign in to see the cloud library." : "Couldn't reach the cloud library.");
    } finally {
      setBusy(false);
    }
  }

  function openRemote(item: CloudProject) {
    try {
      const parsed = normalizeProject(JSON.parse(item.payload));
      if (!parsed) throw new Error("bad");
      void adopt(parsed);
    } catch {
      setStatus("That cloud copy couldn't be read.");
    }
  }
}
