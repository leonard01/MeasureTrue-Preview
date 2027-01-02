import type { Event } from "../execution/matrix.ts";
// Count concurrent intervals once. Unrelated pairs and time paused are outside the pair.
export function elapsed(events: Pick<Event, "work" | "startMs">[]) {
  if (!events.length) return null;
  const ranges = events
    .map((e) => [e.startMs ?? NaN, e.work.elapsedMs])
    .sort((a, b) => a[0] - b[0]);
  let end = 0,
    total = 0;
  for (const [start, duration] of ranges) {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(duration) ||
      start < 0 ||
      duration < 0
    )
      return null;
    total += Math.max(0, start + duration - Math.max(start, end));
    end = Math.max(end, start + duration);
  }
  return Math.round(total);
}
