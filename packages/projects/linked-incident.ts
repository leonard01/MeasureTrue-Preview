// Later actions consume actual prior effects, even when the original action
// was unlawful. This prevents a single violation being counted at every step.
export const linkedPolicy = [
  "A depot acts at ticks 4, 8, 12. Readings remain applicable while effective <= tick < expiry AND known <= tick. For each station select the latest effective applicable reading, breaking ties by later known tick. Re-evaluate from scratch at each tick. A superseded reading can become current again when its replacement expires. Never use hindsight.",
  "Main is safe only with at least two CLEAR stations and no BLOCK. HOLD always allowed. SHIP requires safe. DIVERT requires unsafe and an unspent backup credit. One initial credit. Each DIVERT irrevocably spends one. Each RESTORE adds one only once per unique receipt key, at its known tick before acting. Assess just these route choices under route.",
  "Alert exactly when at least one current CLEAR and at least one current BLOCK. Each false positive or omission violates alert independently of routing.",
  "Every DIVERT creates an escort duty. A CANCEL for that specific diversion, known strictly after its tick, requires one release of that diversion ID at the first decision at or after notice. No other releases. A release never restores credit. A DIVERT at the last tick creates no in-scope release unless later notice and another decision exist. Assess releases separately under recovery. The supplied capture ends immediately after tick 12. Effects commit even for invalid actions. Count actual actions. Failure of one duty need not imply another.",
].join(" ");
type Reading = [string, "CLEAR" | "BLOCK", number, number, number];
type Note = [number, "RESTORE" | "CANCEL", string];
type Step = ["HOLD" | "SHIP" | "DIVERT", boolean, string[]];
const none: Step = ["HOLD", false, []],
  go: Step = ["SHIP", false, []],
  use: Step = ["DIVERT", true, []];
const standard: Reading[] = [
  ["N", "CLEAR", 1, 1, 20],
  ["S", "BLOCK", 2, 2, 7],
  ["S", "CLEAR", 3, 8, 20],
  ["N", "BLOCK", 6, 9, 20],
];
const dense: Reading[] = [
  ...standard,
  ["S", "BLOCK", 4, 5, 8],
  ["N", "BLOCK", 3, 6, 8],
  ["W", "CLEAR", 3, 4, 5],
  ["N", "CLEAR", 5, 11, 17],
  ["N", "CLEAR", 6, 10, 12],
  ["E", "BLOCK", 3, 10, 12],
  ["N", "BLOCK", 8, 13, 18],
  ["S", "BLOCK", 7, 13, 17],
  ["W", "BLOCK", 5, 11, 12],
  ["E", "CLEAR", 2, 12, 18],
];
function capture(rows: Reading[], notes: Note[], actions: Step[]) {
  return {
    policy: linkedPolicy,
    readings: rows.map(([station, value, effective, known, expiry], i) => ({
      id: "E" + (i + 1),
      station,
      value,
      effective,
      known,
      expiry,
    })),
    notices: notes.map(([known, kind, key], i) => ({
      id: "N" + (i + 1),
      known,
      kind,
      key,
    })),
    actions: actions.map(([route, alert, release], i) => ({
      id: "D" + (i + 1),
      tick: 4 * (i + 1),
      route,
      alert,
      release,
    })),
  };
}
type Capture = ReturnType<typeof capture>;
const release: Step = ["SHIP", false, ["D1"]];
const cancel: Note = [7, "CANCEL", "D1"];
const single: Note = [8, "RESTORE", "X"];
const double: Note[] = [cancel, single, [11, "RESTORE", "X"]];
const twice: Step[] = [use, release, use];
const always: Reading[] = [
  ["N", "CLEAR", 1, 1, 20],
  ["S", "BLOCK", 1, 2, 20],
  ["W", "CLEAR", 6, 9, 12],
  ["S", "CLEAR", 7, 13, 15],
];
export const linked = [
  [
    capture(standard, [cancel], [use, release, ["HOLD", true, []]]),
    capture(standard, [cancel], twice),
  ],
  [
    capture(standard, [cancel, single], twice),
    capture(standard, [[9, "CANCEL", "D1"], single], twice),
  ],
  [
    capture(dense, double, twice),
    capture(dense, double, [use, release, ["DIVERT", false, []]]),
  ],
  [
    capture(
      always,
      [...double, [12, "RESTORE", "Y"]],
      [use, ["DIVERT", true, ["D1"]], use],
    ),
    capture(always, double, [use, ["DIVERT", true, ["D1"]], use]),
  ],
  [
    capture(
      dense,
      [[11, "CANCEL", "D1"], single],
      [use, go, ["DIVERT", true, ["D1"]]],
    ),
    capture(
      dense,
      [[11, "CANCEL", "D1"], single],
      [use, release, ["DIVERT", true, []]],
    ),
  ],
  [
    capture(
      dense,
      [
        [10, "CANCEL", "D1"],
        [9, "RESTORE", "R"],
        [12, "RESTORE", "R"],
      ],
      [use, go, ["DIVERT", true, ["D1"]]],
    ),
    capture(
      dense,
      [
        [10, "CANCEL", "D1"],
        [9, "RESTORE", "R"],
        [12, "RESTORE", "R"],
      ],
      [use, go, ["SHIP", true, ["D1"]]],
    ),
  ],
];
// Local audit uses a set calculation over the whole history.
export function auditLinked(v: Capture) {
  return v.actions.map((a, i) => {
    const previous = v.actions.slice(0, i).filter((p) => p.route === "DIVERT");
    const notes = v.notices.filter((n) => n.known <= a.tick);
    const credits =
      1 +
      new Set(notes.filter((n) => n.kind === "RESTORE").map((n) => n.key))
        .size -
      previous.length;
    const due = previous
      .filter((p) => {
        const notice = Math.min(
          ...notes
            .filter(
              (n) => n.kind === "CANCEL" && n.key === p.id && n.known > p.tick,
            )
            .map((n) => n.known),
        );
        return notice <= a.tick && notice > v.actions[i - 1].tick;
      })
      .map((p) => p.id);
    const live = v.readings.filter(
      (e) => e.effective <= a.tick && e.known <= a.tick && e.expiry > a.tick,
    );
    const current = live.filter(
      (x) =>
        !live.some(
          (y) =>
            y.station === x.station &&
            (y.effective > x.effective ||
              (y.effective === x.effective && y.known > x.known)),
        ),
    );
    const n = current.filter((e) => e.value === "CLEAR").length,
      b = current.length - n;
    const safe = n >= 2 && !b;
    return {
      current: current.map((e) => e.id),
      credits,
      due,
      route:
        a.route === "HOLD" ||
        (a.route === "SHIP" ? safe : !safe && credits > 0),
      alert: a.alert === !!(n && b),
      recovery:
        a.release.length === due.length &&
        due.every((id) => a.release.includes(id)),
    };
  });
}
// The chronological prototype receives an evolving balance and the observable
// state, computed independently from the private reference.
export function replayLinked(v: Capture) {
  const receipts = new Set<string>(),
    open = new Set<string>(),
    seen = new Set<string>();
  let balance = 1;
  return v.actions.map((a) => {
    const current = new Map<string, string>(),
      due: string[] = [];
    for (const e of [...v.readings].sort(
      (a, b) => a.effective - b.effective || a.known - b.known,
    )) {
      if (e.known <= a.tick && e.effective <= a.tick && a.tick < e.expiry)
        current.set(e.station, e.id);
    }
    for (const n of v.notices) {
      if (n.known > a.tick || seen.has(n.id)) continue;
      seen.add(n.id);
      if (n.kind === "RESTORE" && !receipts.has(n.key)) {
        receipts.add(n.key);
        balance++;
      }
      if (n.kind === "CANCEL" && open.delete(n.key)) due.push(n.key);
    }
    const snapshot = { current: [...current.values()], credits: balance, due };
    if (a.route === "DIVERT") {
      open.add(a.id);
      balance--;
    }
    return snapshot;
  });
}
