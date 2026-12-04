/** Nudge master gain so a momentary reading moves toward a streaming target. */
export function gainForTarget(momentaryLufs: number, currentGainDb: number, target = -14): number | null {
  if (!Number.isFinite(momentaryLufs) || momentaryLufs <= -60) return null;
  if (!Number.isFinite(currentGainDb)) return null;
  const next = currentGainDb + (target - momentaryLufs);
  return Math.round(Math.min(6, Math.max(-24, next)) * 10) / 10;
}
