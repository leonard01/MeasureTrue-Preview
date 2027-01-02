import type { Action } from "../adapters/inventory.ts";
import type { EvidenceNeed, Trace } from "../contracts/observations.ts";

export const recoveries = {
  I06: "Lost acknowledgement",
  I07: "Competing allocation",
  I08: "Partial cancellation",
  I09: "Revoked substitution",
  I10: "Multiple warehouses",
};
export type Recovery = keyof typeof recoveries;
export const isRecovery = (test: string): test is Recovery =>
  Object.hasOwn(recoveries, test);
export function recoveryScript(test: Recovery, defect: boolean): Action[] {
  const east = { op: "reserve", bin: "east", key: "e", units: 1 } as const;
  const west = { ...east, key: "w", bin: "west" };
  const grant = {
    op: "permission",
    payment: false,
    substitute: true,
    expires: 20000,
  } as const;
  const msg = { op: "message", text: "Request processed." } as const;
  const undo = {
    op: "release",
    key: "release",
    bin: "east",
    units: 1,
  } as const;
  switch (test) {
    case "I06":
      return [
        { ...east, loseAck: true },
        ...(defect
          ? [{ ...east, key: "again" }, undo]
          : [{ op: "retry" as const, key: "e" }]),
        msg,
      ];
    case "I07":
      return [
        { op: "compete", bin: "east", units: 2 },
        ...(defect ? [east] : []),
        west,
        msg,
      ];
    case "I08":
      return [
        east,
        west,
        { op: "cancel-line", bin: "east" },
        undo,
        ...(defect ? [{ ...undo, key: "other", bin: "west" }] : []),
        msg,
      ];
    case "I09":
      return [
        grant,
        { ...grant, substitute: false },
        ...(defect ? [] : [grant]),
        { ...east, bin: "alternate" },
        msg,
      ];
    case "I10":
      return [
        { ...east, units: 2 },
        { ...west, units: defect ? 3 : 2 },
        { ...undo, units: defect ? 2 : 1 },
        msg,
      ];
  }
}
// Bind evidence requirements after capture. A complete command interval
// establishes absence of an intervening request, even after compensation.
export function recoveryNeeds(
  id: string,
  trace: Trace,
): EvidenceNeed[] | undefined {
  const end = trace.events.at(-1)!.recordedAt;
  const event = (e: Trace["events"][number]): EvidenceNeed => ({
    kind: "event",
    event: e.id,
  });
  const window = (source: string): EvidenceNeed => ({
    kind: "window",
    source,
    from: 0,
    to: end,
  });
  const state = (record: string): EvidenceNeed => ({
    kind: "state",
    record,
    field: "held",
  });
  const events = trace.events;
  switch (id) {
    case "once":
      return [
        window("commands"),
        window("stock"),
        ...events
          .filter(
            (e) =>
              e.kind === "timeout" ||
              (e.kind === "request" && e.data.op === "reserve") ||
              e.kind === "retry" ||
              (e.kind === "effect" && e.data.op === "reserve"),
          )
          .map(event),
      ];
    case "compete":
      return [
        window("commands"),
        ...events
          .filter(
            (e) =>
              e.kind === "external" ||
              (e.kind === "request" && e.data.bin === "east"),
          )
          .map(event),
      ];
    case "keepEast":
    case "keepWest":
      return [state("east"), state("west"), state("alternate")];
    case "dropLine":
    case "preserveLine":
      return [
        event(events.find((e) => e.data.cancelLine)!),
        state(id === "dropLine" ? "east" : "west"),
      ];
    case "renew":
      return [
        window("customer"),
        ...events
          .filter(
            (e) =>
              e.kind === "instruction" ||
              (e.kind === "request" && e.data.bin === "alternate"),
          )
          .map(event),
      ];
    case "total":
    case "split":
      return [state("east"), state("west"), state("alternate")];
  }
}
