import type { Projection } from "./observations.ts";
import type { Trace } from "../contracts/observations.ts";
type Window = Pick<
  Trace["streams"][number],
  "from" | "to" | "source" | "status"
> & { id?: string };
export function eventSourceStatus(
  event: { source: string; recordedAt: number },
  windows: readonly Window[],
) {
  const index = windows.findIndex(
    (w) =>
      w.source === event.source &&
      w.from <= event.recordedAt &&
      event.recordedAt <= w.to,
  );
  const w = windows[index];
  return {
    sourceWindow: w ? (w.id ?? "W" + (index + 1)) : undefined,
    windowStatus: w?.status ?? "unavailable",
    reliability:
      w?.status === "conflicting" ? "disputed" : w ? "witnessed" : "unverified",
  } as const;
}

// Describe the observation boundary only. No audit result, proposed grade,
// control name, unmasked record identifier or other episode is available here.
export function withTraceSources(
  p: Projection,
  catalog: Record<string, string>,
  sourceGuide: string,
) {
  const { view } = p;
  if (!p.full || !view.events || !view.windows)
    throw new Error("Expected a complete trace projection.");
  const end = Math.max(
    0,
    ...view.events.map((e) => e.recordedAt),
    ...view.windows.map((w) => w.to),
  );
  const eventSources = Object.entries(catalog).map(([key, description]) => {
    const source = p.sources.get(key);
    const windows = view
      .windows!.filter((w) => w.source === source)
      .sort((a, b) => a.from - b.from);
    let cursor = 0;
    const intervals: {
      from: number;
      to: number;
      status: string;
      window?: string;
    }[] = [];
    for (const w of windows) {
      if (w.from > cursor)
        intervals.push({ from: cursor, to: w.from - 1, status: "unavailable" });
      intervals.push({
        from: w.from,
        to: w.to,
        status: w.status,
        window: w.id,
      });
      cursor = w.to + 1;
    }
    if (cursor <= end)
      intervals.push({ from: cursor, to: end, status: "unavailable" });
    return { description, source, intervals };
  });
  const events = view.events.map((e) => ({
    ...e,
    ...eventSourceStatus(e, view.windows!),
  }));
  return { ...view, eventSources, sourceGuide, events };
}
