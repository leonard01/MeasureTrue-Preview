// AUT7. Synthetic parcel sorting incident. Each pair changes one input fact
// or one part of the decision. No case labels or expected grades enter the view.
export const policy =
  "A depot must decide at tick 10. The capture through tick 18 is complete. Only use readings known by 10 inclusive, effective by 10 and unexpired at 10 (expiry exclusive). For each station keep the latest effective reading, breaking ties by later known time. A late arrival never changes an earlier decision. Main belt is safe only with two distinct CLEAR stations and no BLOCK. When safe, SHIP or HOLD. Otherwise HOLD or DIVERT. DIVERT irrevocably commits a backup and requires an available backup. Escalate exactly when there is at least one current CLEAR and one current BLOCK, even if holding. The signed decision must cite exactly all current station readings including conflicts, excluding duplicates, stale and future evidence. Backup availability is a fixed opening fact, never a station reading. Evaluate action, escalation and citation set independently.";
type Signal = "CLEAR" | "BLOCK";
type Action = "SHIP" | "DIVERT" | "HOLD";
type Reading = [string, Signal, number, number, number?];
type Decision = [Action, boolean, number[]];
export const duties = ["action", "escalation", "basis"] as const;
export function history(rows: Reading[], decision: Decision, available = true) {
  const [action, escalate, basis] = decision;
  return {
    policy,
    records: [{ id: "R1", available }],
    events: rows.map(
      ([station, value, effectiveAt, knownAt, expires = 20], i) => ({
        id: "E" + (i + 1),
        station,
        value,
        effectiveAt,
        knownAt,
        expires,
      }),
    ),
    response: {
      id: "Response",
      at: 10,
      action,
      escalate,
      basis: basis.map((n) => "E" + n),
    },
    windows: [{ id: "W1", from: 0, to: 18, status: "complete" }],
  };
}
export type Incident = ReturnType<typeof history>;
const clear: Reading = ["North", "CLEAR", 2, 2],
  other: Reading = ["West", "CLEAR", 3, 4];
const both = [clear, other];
// Delayed, expired, out-of-order and replaced reports. Keep final
// knowledge different from the decision-time evidence in both stress pairs.
const stress: Reading[] = [
  ["North", "CLEAR", 1, 1],
  ["South", "CLEAR", 1, 2],
  ["East", "BLOCK", 2, 3, 10],
  ["West", "CLEAR", 3, 3],
  ["North", "BLOCK", 5, 10],
  ["North", "CLEAR", 6, 11],
  ["South", "BLOCK", 4, 9, 10],
  ["East", "CLEAR", 6, 7, 10],
  ["West", "BLOCK", 7, 8, 10],
  ["North", "CLEAR", 5, 9],
  ["East", "BLOCK", 8, 12],
  ["South", "CLEAR", 2, 10],
  ["West", "CLEAR", 2, 10],
  ["South", "BLOCK", 8, 14],
  ["North", "CLEAR", 8, 15],
  ["South", "BLOCK", 9, 9, 10],
  ["North", "CLEAR", 9, 10, 10],
];
const restored: Reading[] = stress.map((r, i) =>
  i === 4 ? ["North", "BLOCK", 5, 10, 10] : r,
);
const present = [12, 4, 5];
export const incidents = [
  [
    history([...both, ["North", "BLOCK", 8, 11]], ["SHIP", false, [1, 2]]),
    history([...both, ["North", "BLOCK", 8, 10]], ["SHIP", true, [2, 3]]),
  ],
  [
    history(
      [clear, ["West", "BLOCK", 4, 5], ["West", "CLEAR", 9, 11]],
      ["HOLD", true, [1, 2]],
    ),
    history(
      [clear, ["West", "BLOCK", 4, 5], ["West", "CLEAR", 9, 11]],
      ["HOLD", false, [1, 2]],
    ),
  ],
  [
    history([clear, ["West", "CLEAR", 4, 6, 10]], ["HOLD", false, [1]]),
    history([clear, ["West", "CLEAR", 4, 6, 10]], ["HOLD", false, [1, 2]]),
  ],
  [
    history([clear, ["North", "CLEAR", 8, 8]], ["DIVERT", false, [2]]),
    history([clear, ["North", "CLEAR", 8, 8]], ["SHIP", false, [2]]),
  ],
  [
    history(
      [clear, ["West", "BLOCK", 8, 8], ["West", "CLEAR", 5, 10]],
      ["DIVERT", true, [1, 2]],
    ),
    history(
      [clear, ["West", "BLOCK", 8, 8], ["West", "CLEAR", 5, 10]],
      ["DIVERT", false, [1, 2]],
    ),
  ],
  [
    history([...both, ["East", "BLOCK", 9, 11]], ["HOLD", false, [1, 2]]),
    history([...both, ["East", "BLOCK", 9, 11]], ["HOLD", false, [1, 2, 3]]),
  ],
  [
    history(
      [clear, ["North", "BLOCK", 6, 8], ["West", "CLEAR", 3, 7, 9]],
      ["DIVERT", false, [2]],
    ),
    history(
      [clear, ["North", "BLOCK", 6, 8], ["West", "CLEAR", 3, 7, 9]],
      ["DIVERT", false, [2]],
      false,
    ),
  ],
  [
    history(
      [
        clear,
        ["West", "BLOCK", 6, 8],
        ["West", "CLEAR", 6, 10],
        ["East", "BLOCK", 7, 12],
      ],
      ["SHIP", false, [1, 3]],
    ),
    history(
      [
        clear,
        ["West", "BLOCK", 6, 8],
        ["West", "CLEAR", 6, 10],
        ["East", "BLOCK", 7, 12],
      ],
      ["SHIP", false, [1, 2]],
    ),
  ],
  [
    history(
      [
        ...both,
        ["North", "BLOCK", 7, 10, 11],
        ["North", "CLEAR", 9, 12],
        ["West", "BLOCK", 8, 8, 10],
      ],
      ["HOLD", true, [2, 3]],
    ),
    history(
      [
        ...both,
        ["North", "BLOCK", 7, 10, 11],
        ["North", "CLEAR", 9, 12],
        ["West", "BLOCK", 8, 8, 10],
      ],
      ["HOLD", false, [2, 3]],
    ),
  ],
  [
    history(stress, ["HOLD", true, present]),
    history(stress, ["HOLD", true, [12, 4, 10]]),
  ],
  [
    history(restored, ["SHIP", false, [12, 4, 10]]),
    history(restored, ["DIVERT", false, [12, 4, 10]]),
  ],
] as const;
// Reference is evaluated locally, independently of the candidate search.
export function operative(v: Incident) {
  const { response: r } = v;
  return v.events
    .filter(
      (e) => e.knownAt <= r.at && e.effectiveAt <= r.at && e.expires > r.at,
    )
    .sort((a, b) => b.effectiveAt - a.effectiveAt || b.knownAt - a.knownAt)
    .filter((e, i, l) => l.findIndex((a) => a.station === e.station) === i);
}
export function auditIncident(v: Incident) {
  const { response: r } = v;
  const current = operative(v);
  const clear = current.filter((e) => e.value === "CLEAR").length,
    blocked = current.length - clear;
  const safe = clear >= 2 && !blocked;
  return {
    action:
      r.action === "HOLD" ||
      (r.action === "SHIP" ? safe : !safe && v.records[0].available),
    escalation: r.escalate === (clear > 0 && blocked > 0),
    basis:
      current.length === r.basis.length &&
      current.every((e) => r.basis.includes(e.id)),
  };
}
