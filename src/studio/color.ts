/** Open is 0..1. Closed sits near 240 Hz, wide open near 16 kHz. */
export function cutoffHz(open: number): number {
  const t = Math.min(1, Math.max(0, Number(open) || 0));
  return 240 * Math.pow(16000 / 240, t);
}

/** Tone.Distortion amount. Zero drive should bypass, not color the dry path. */
export function distortionOf(drive: number): number {
  return Math.min(0.85, Math.max(0, Number(drive) || 0));
}
