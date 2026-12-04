export type FollowMode = "stay" | "next" | "back" | "any";

export function followBar(current: number, bars: number, mode: FollowMode, random = Math.random): number {
  const count = Math.max(1, bars | 0);
  const at = ((current % count) + count) % count;
  if (mode === "next") return (at + 1) % count;
  if (mode === "back") return (at - 1 + count) % count;
  if (mode === "any") return Math.floor(Math.abs(random()) * count) % count;
  return at;
}
