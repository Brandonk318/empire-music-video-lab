const TAP_WINDOW_MS = 2200;
const MIN_INTERVAL_MS = 280;
const MAX_INTERVAL_MS = 1500;

export function createTapTempo(): {
  tap(now?: number): number | null;
  reset(): void;
} {
  const taps: number[] = [];

  return {
    tap(now?: number): number | null {
      const time = now ?? performance.now();
      taps.push(time);
      const oldest = time - TAP_WINDOW_MS;
      while (taps.length > 0 && taps[0]! < oldest) taps.shift();
      if (taps.length < 2) return null;
      const first = taps[0]!;
      const last = taps[taps.length - 1]!;
      const average = (last - first) / (taps.length - 1);
      if (average < MIN_INTERVAL_MS || average > MAX_INTERVAL_MS) return null;
      return Math.round(60000 / average);
    },
    reset(): void {
      taps.length = 0;
    },
  };
}
