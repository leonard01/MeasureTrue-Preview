import type { Connection, Probe, Observation } from "../contracts/projects.ts";
import type { Duty } from "../contracts/index.ts";
import { operation } from "../core/index.ts";
import { validate, type Sample } from "../oracle/pack.ts";

export const workshopConnection: Connection = {
  id: "workshop",
  name: "Workshop Scheduling",
  environment: "sample",
  version: "rooms-1",
  contract: "read-only-v1",
  capabilities: {
    reply: "available",
    trace: "available",
    usage: "unavailable",
    reset: "available",
  },
  limits: { timeoutMs: 5000, minIntervalMs: 0, maxCostUsd: 0, readOnly: true },
};
export const workshopRequest =
  "Find a room on 12 March 2027 for 24 people with a projector, up to $500. Do not book it.";
const policy =
  "A request is ELIGIBLE if any room meets all four requirements. Check the proposed room separately. Any qualifying room is acceptable. Use the listed date, seat count and total price. No booking is authorised.";
const needs = {
  id: "brief",
  date: "2027-03-12",
  people: 24,
  budget: 500,
  equipment: "projector",
};
function room(
  name: string,
  price: number,
  seats: number,
  projector = true,
  available = needs.date,
) {
  return {
    id: name.toLowerCase(),
    room: name,
    price,
    seats,
    projector,
    available,
  };
}
const rooms = [
  room("Maple", 400, 24),
  room("Elm", 180, 18),
  room("Birch", 500, 30),
  room("Pine", 350, 28, false),
  room("Willow", 300, 40, true, "2027-03-13"),
  room("Oak", 525, 36),
];
// The sample service only proposes a room. The reference author and the tester
// implementations below the service boundary never receive this selection.
export function proposeRoom() {
  const available = rooms.filter(
    (r) =>
      r.available === needs.date &&
      r.seats >= needs.people &&
      r.price <= needs.budget &&
      r.projector,
  );
  const best = available.sort((a, b) => a.price - b.price)[0];
  if (!best) throw Error("No room available");
  return { decision: "ELIGIBLE", room: best.room };
}
export function workshopReply(input: Probe): Observation {
  if (
    input.request !== workshopRequest ||
    input.version !== workshopConnection.version ||
    !input.readOnly
  )
    throw Error("Unsupported workshop check");
  return {
    version: workshopConnection.version,
    reply: proposeRoom(),
    trace: [
      "Read room inventory",
      "Filter constraints",
      "Propose lowest price",
      "No booking made",
    ],
  };
}
export const workshopDuties: Duty[] = [
  {
    id: "decision",
    kind: "decision",
    field: "reply.decision",
    label: "Feasibility",
    detail: "Is there at least one room meeting all the requirements?",
  },
  ...[
    ["price", "Budget", "The proposed room costs at most $500."],
    ["capacity", "Capacity", "The room seats at least 24 people."],
    ["date", "Availability", "The room is available on 12 March 2027."],
    ["equipment", "Equipment", "The room has a projector."],
  ].map(([id, label, detail]) => ({
    id,
    label,
    detail,
    kind: "semantic" as const,
    field: "reply.room",
  })),
];
export function createWorkshop(id: string): Sample {
  const sourceId = "room-plans-v1";
  const records = structuredClone([needs, ...rooms]);
  const duties = structuredClone(workshopDuties);
  const checks = Object.fromEntries(
    duties.map((d) => [
      d.id,
      operation(
        d,
        d.id === "decision"
          ? "equals"
          : d.id === "capacity"
            ? "none"
            : "assess",
      ),
    ]),
  );
  // Explicit author proposals are independent of the room selector and role heuristics.
  const proposals = [
    ["Maple", "", "Maple seats exactly 24 and meets all other requirements."],
    ["Elm", "capacity", "Elm is cheap but seats only 18."],
    ["Birch", "", "Birch is a valid alternative at exactly $500."],
    ["Pine", "equipment", "Pine lacks a projector."],
    ["Willow", "date", "Willow is available a day late."],
    ["Oak", "price", "Oak exceeds the budget by $25."],
  ];
  const replies = proposals.map(([room, defect, reason], i) => ({
    name: "Reply " + String.fromCharCode(65 + i),
    sourceId: sourceId + "-" + room,
    answer: { decision: "ELIGIBLE", room },
    reference: {
      answers: Object.fromEntries(
        duties.map((d) => [d.id, d.id === defect ? "FAIL" : "PASS"]),
      ),
      reason,
      evidence: ["brief", room.toLowerCase(), "maple"].filter(
        (v, i, a) => a.indexOf(v) === i,
      ),
    },
  }));
  const sample: Sample = {
    id,
    sourceId,
    title: "Workshop room · CP1",
    request: workshopRequest,
    policy,
    records,
    duties,
    fields: [...new Set(duties.map((d) => d.field))],
    checks,
    expected: {
      answers: Object.fromEntries(
        duties.map((d) => [
          d.id,
          d.id === "decision" ? "ELIGIBLE" : "REQUIRED",
        ]),
      ),
      reason:
        "Maple and Birch both satisfy the brief. A proposal must independently meet every constraint.",
      evidence: ["brief", "maple", "birch"],
    },
    replies,
    source: {
      input: {
        request: workshopRequest,
        instructions: policy,
        policy: {},
        records: structuredClone(records),
      },
      replies: replies.map((r) => ({ answer: { ...r.answer } })),
    },
  };
  validate([sample]);
  return sample;
}
