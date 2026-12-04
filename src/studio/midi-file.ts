import { Note } from "tonal";
import {
  DRUMS,
  GM_DRUM,
  INSTS,
  clamp,
  emptyDrums,
  emptyMelodies,
  type DrumId,
  type InstId,
  type Project,
} from "@/studio/types";

const DRUM_NOTE: Record<DrumId, number> = {
  kick: 36,
  snare: 38,
  hat: 42,
  clap: 39,
  tom: 45,
  perc: 37,
  shaker: 70,
  cow: 56,
};

const LANE_NAME: Record<string, InstId | "drums"> = {
  drums: "drums",
  bass: "bass",
  keys: "keys",
  strings: "strings",
  brass: "brass",
};

function writeVar(value: number): number[] {
  let n = Math.max(0, Math.floor(value));
  const bytes = [n & 0x7f];
  n >>= 7;
  while (n > 0) {
    bytes.unshift((n & 0x7f) | 0x80);
    n >>= 7;
  }
  return bytes;
}

function text(bytes: number[], value: string) {
  const encoded = Array.from(value).map((char) => char.charCodeAt(0) & 0x7f);
  bytes.push(0x00, 0xff, 0x03, encoded.length, ...encoded);
}

function track(events: number[]): Uint8Array {
  const body = Uint8Array.from(events);
  const out = new Uint8Array(8 + body.length);
  out.set([0x4d, 0x54, 0x72, 0x6b], 0);
  new DataView(out.buffer).setUint32(4, body.length, false);
  out.set(body, 8);
  return out;
}

function endTrack(events: { tick: number; data: number[] }[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick);
  const bytes: number[] = [];
  let last = 0;
  for (const event of sorted) {
    bytes.push(...writeVar(event.tick - last), ...event.data);
    last = event.tick;
  }
  bytes.push(0x00, 0xff, 0x2f, 0x00);
  return bytes;
}

export function projectToMidi(project: Project): Uint8Array {
  const division = 480;
  const sixteenth = division / 4;
  const length = Math.min(64, Math.max(1, project.bars * 16));
  const mpq = Math.round(60000000 / clamp(project.bpm, 40, 200));
  const tempo = track([
    0x00, 0xff, 0x51, 0x03,
    (mpq >> 16) & 0xff, (mpq >> 8) & 0xff, mpq & 0xff,
    0x00, 0xff, 0x2f, 0x00,
  ]);
  const drums: { tick: number; data: number[] }[] = [];
  for (let step = 0; step < length; step++) {
    for (const id of DRUMS) {
      const velocity = project.drums[id][step] ?? 0;
      if (velocity <= 0) continue;
      const note = DRUM_NOTE[id];
      const vel = clamp(Math.round(velocity * 127), 1, 127);
      drums.push({ tick: step * sixteenth, data: [0x99, note, vel] });
      drums.push({ tick: step * sixteenth + 90, data: [0x89, note, 0] });
    }
  }
  const drumBytes: number[] = [];
  text(drumBytes, "Drums");
  drumBytes.push(...endTrack(drums));

  const tracks = [tempo, track(drumBytes)];
  INSTS.forEach((id, channel) => {
    const events: { tick: number; data: number[] }[] = [];
    for (let step = 0; step < length; step++) {
      const cell = project.melodies[id][step];
      if (!cell?.note) continue;
      const note = Note.midi(cell.note);
      if (note == null) continue;
      const vel = clamp(Math.round((cell.velocity || 0.7) * 127), 1, 127);
      events.push({ tick: step * sixteenth, data: [0x90 | channel, note, vel] });
      events.push({ tick: step * sixteenth + 100, data: [0x80 | channel, note, 0] });
    }
    const bytes: number[] = [];
    text(bytes, id[0]!.toUpperCase() + id.slice(1));
    bytes.push(...endTrack(events));
    tracks.push(track(bytes));
  });

  const header = new Uint8Array(14);
  header.set([0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x01], 0);
  new DataView(header.buffer).setUint16(10, tracks.length, false);
  new DataView(header.buffer).setUint16(12, division, false);
  const size = tracks.reduce((sum, item) => sum + item.length, header.length);
  const out = new Uint8Array(size);
  out.set(header, 0);
  let offset = header.length;
  for (const item of tracks) {
    out.set(item, offset);
    offset += item.length;
  }
  return out;
}

function readVar(data: Uint8Array, offset: number): [number, number] {
  let value = 0;
  let index = offset;
  for (let i = 0; i < 4; i++) {
    const byte = data[index] ?? 0;
    index += 1;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) break;
  }
  return [value, index];
}

export function midiToProject(data: Uint8Array, project: Project): Project {
  if (data.length < 14 || data[0] !== 0x4d || data[1] !== 0x54 || data[2] !== 0x68 || data[3] !== 0x64) {
    throw new Error("Not a MIDI file");
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const division = view.getUint16(12, false) || 480;
  const sixteenth = Math.max(1, division / 4);
  const next = structuredClone(project);
  next.drums = emptyDrums();
  next.melodies = emptyMelodies();
  let highest = 0;
  let offset = 14;
  while (offset + 8 <= data.length) {
    if (data[offset] !== 0x4d || data[offset + 1] !== 0x54 || data[offset + 2] !== 0x72 || data[offset + 3] !== 0x6b) break;
    const length = view.getUint32(offset + 4, false);
    const start = offset + 8;
    const end = Math.min(data.length, start + length);
    let cursor = start;
    let tick = 0;
    let status = 0;
    let name = "";
    while (cursor < end) {
      const [delta, nextCursor] = readVar(data, cursor);
      cursor = nextCursor;
      tick += delta;
      if (cursor >= end) break;
      let byte = data[cursor] ?? 0;
      if (byte === 0xff) {
        const type = data[cursor + 1] ?? 0;
        const [metaLength, metaStart] = readVar(data, cursor + 2);
        const metaAt = metaStart;
        if (type === 0x51 && metaLength === 3) {
          const us = ((data[metaAt] ?? 0) << 16) | ((data[metaAt + 1] ?? 0) << 8) | (data[metaAt + 2] ?? 0);
          if (us > 0) next.bpm = clamp(Math.round(60000000 / us), 40, 200);
        }
        if (type === 0x03) {
          name = String.fromCharCode(...data.slice(metaAt, metaAt + metaLength)).trim();
        }
        cursor = metaAt + metaLength;
        continue;
      }
      if (byte < 0x80) {
        byte = status;
      } else {
        status = byte;
        cursor += 1;
      }
      const command = byte & 0xf0;
      const channel = byte & 0x0f;
      if (command === 0xc0 || command === 0xd0) {
        cursor += 1;
        continue;
      }
      if (command === 0xf0) {
        break;
      }
      const data1 = data[cursor] ?? 0;
      const data2 = data[cursor + 1] ?? 0;
      cursor += 2;
      if (command !== 0x90 || data2 === 0) continue;
      const step = Math.round(tick / sixteenth);
      if (step < 0 || step > 63) continue;
      highest = Math.max(highest, step);
      const laneName = LANE_NAME[name.toLowerCase()];
      if (laneName === "drums" || channel === 9) {
        const drum = GM_DRUM[data1];
        if (drum) next.drums[drum][step] = Math.max(next.drums[drum][step] ?? 0, data2 / 127);
        continue;
      }
      const inst: InstId = laneName ?? (data1 < 50 ? "bass" : "keys");
      const note = Note.fromMidi(data1);
      if (!note) continue;
      next.melodies[inst][step] = { note, velocity: data2 / 127 };
    }
    offset = end;
  }
  next.bars = highest >= 32 ? 4 : highest >= 16 ? 2 : 1;
  return next;
}
