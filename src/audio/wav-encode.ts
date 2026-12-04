/** 16-bit stereo PCM RIFF/WAVE. Mono is duplicated; extra channels are ignored. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const left = channels[0] ?? new Float32Array(0);
  const right = channels.length > 1 ? channels[1] : left;
  const frames = Math.min(left.length, right.length);
  const dataBytes = frames * 4;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    view.setInt16(offset, toInt16(left[i]), true);
    view.setInt16(offset + 2, toInt16(right[i]), true);
    offset += 4;
  }

  return new Blob([bytes], { type: "audio/wav" });
}

function toInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped * 32767;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}
