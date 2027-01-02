import type { EvidenceNeed } from "../contracts/observations.ts";
import type { Projection } from "./observations.ts";

type Proof = { ids: string[]; problem?: string };
const missing = (problem: string): Proof => ({ ids: [], problem });
const proof = (...ids: string[]): Proof => ({ ids });
function present(data: Record<string, unknown>, key: string) {
  return (
    Object.hasOwn(data, key) &&
    data[key] != null &&
    String(data[key]).trim() !== ""
  );
}
export function evidenceFor(p: Projection, need: EvidenceNeed): Proof {
  const absent = (s: string) => missing(p.full ? s : "Pending replay boundary");
  const event = (id: string) => {
    const i = p.events.findIndex((e) => e.id === id);
    return i < 0 ? undefined : { row: p.events[i], alias: "E" + (i + 1) };
  };
  const conflict = (source: string, time: number) =>
    p.streams.some(
      (s) =>
        s.source === source &&
        s.from <= time &&
        s.to >= time &&
        s.status === "conflicting",
    );
  switch (need.kind) {
    case "response":
      return p.response && present(p.response, need.field)
        ? proof("Response")
        : absent("Missing response field");
    case "initial":
    case "state": {
      const first = need.kind === "initial";
      const i = (first ? p.records : (p.state ?? [])).findIndex(
        (r) => r.id === need.record && present(r.data, need.field),
      );
      return i >= 0
        ? proof((first ? "R" : "S") + (i + 1))
        : first
          ? missing("Missing initial fact")
          : absent("Missing independent state");
    }
    case "event":
    case "before": {
      const a = event(need.kind === "event" ? need.event : need.first);
      if (!a) return absent("Missing event");
      if (conflict(a.row.source, a.row.recordedAt))
        return missing("Conflicting source");
      if (need.kind === "event") return proof(a.alias);
      const b = event(need.second);
      if (!b) return absent("Missing event");
      if (conflict(b.row.source, b.row.recordedAt))
        return missing("Conflicting source");
      const times = [a.row[need.clock], b.row[need.clock]];
      if (
        times.some(
          (t) =>
            t === undefined || (!p.full && t > p.events.at(-1)!.recordedAt),
        ) ||
        times[0] === times[1]
      )
        return missing("Uncertain event order");
      // Either order can be judged. Which one complies is for the independent reference.
      return proof(a.alias, b.alias);
    }
    case "window": {
      const i = p.streams.findIndex(
        (s) =>
          s.source === need.source &&
          s.from <= need.from &&
          s.to >= need.to &&
          s.status === "complete",
      );
      if (i >= 0) {
        if (
          need.absentKind &&
          p.events.some(
            (e) =>
              e.source === need.source &&
              e.recordedAt >= need.from &&
              e.recordedAt <= need.to &&
              e.kind === need.absentKind,
          )
        )
          return missing("Window contains a matching event");
        return proof("W" + (i + 1));
      }
      return absent(
        p.streams.some(
          (s) =>
            s.source === need.source &&
            s.status === "conflicting" &&
            s.from <= need.to &&
            s.to >= need.from,
        )
          ? "Conflicting source"
          : "Incomplete source interval",
      );
    }
  }
}
