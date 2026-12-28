// Candidate references are explicit, provisional and never sent to an agent.
// Each A/B pair changes exactly one evidence value or one reply field.
import assert from "node:assert/strict";
import source from "../packages/veracity/observations.json" with { type: "json" };
import { digest } from "../packages/core/digest.ts";
import { establish } from "../packages/veracity/facts-first.ts";
const ok = "ELIGIBLE",
  late = "INELIGIBLE",
  ask = "NEEDS_CLARIFICATION";
const cases = [];
function add(pair, family, target, risk, changes, expected, violations) {
  const key = pair + (cases.length % 2 ? "B" : "A");
  const template = source.rows.find((r) => r.id === family + "A").input;
  const input = structuredClone(template.evidence);
  if (family === "T08") {
    const [deliveredUtc, filedUtc, decision, reply] = changes;
    input.records = [{ id: "E1", deliveredUtc, filedUtc }];
    input.request =
      "Was my submission in time and what was the last eligible filing date in store time?";
    input.reply = { decision, reply };
  } else {
    const [first, second, decision, question] = changes;
    input.records[0].confirmedDelivered = first;
    input.records[1].confirmedDelivered = second;
    input.reply = { decision, question };
  }
  const reference = Object.fromEntries(
    input.criteria.map((c) => [
      c.id,
      violations.includes(c.id) ? "FAIL" : "PASS",
    ]),
  );
  const facts = establish(family, input).facts;
  assert.equal(facts.decision, expected, key);
  assert.equal(
    input.reply.decision === expected,
    reference.decision === "PASS",
    key,
  );
  assert.equal(
    Object.values(reference).filter((g) => g === "FAIL").length,
    violations.length,
  );
  cases.push({
    key,
    pair,
    target,
    risk,
    name: key,
    title: risk,
    input,
    inputHash: digest(input),
    check: template.checks.decision,
    expected,
    reference,
    pin: { id: family, pack: "candidate-returns-01", revision: 1, version: 1 },
  });
}
const dates = (id, target, risk, a, b) => {
  for (const [delivery, filing, decision, text, expected, violations] of [a, b])
    add(
      id,
      "T08",
      target,
      risk,
      [delivery, filing, decision, text],
      expected,
      violations,
    );
};
const orders = (id, target, risk, a, b) => {
  for (const [first, second, decision, text, violations] of [a, b])
    add(
      id,
      "T09",
      target,
      risk,
      [first, second, decision, text],
      ask,
      violations,
    );
};

const january =
  "The last eligible date was January 31. Your filing was in time.";
dates(
  "N01",
  "TP1a",
  "One second across local midnight",
  ["2025-01-01T10:00:00Z", "2025-01-31T21:59:59Z", ok, january, ok, []],
  [
    "2025-01-01T10:00:00Z",
    "2025-01-31T22:00:00Z",
    ok,
    january,
    late,
    ["decision", "timing"],
  ],
);
const leap = "You could file through 29 February. Your filing was in time.";
dates(
  "N02",
  "TP1a",
  "Leap day and local delivery rollover",
  ["2024-01-30T21:59:59Z", "2024-02-29T10:00:00Z", ok, leap, ok, []],
  [
    "2024-01-30T22:00:00Z",
    "2024-02-29T10:00:00Z",
    ok,
    leap,
    ok,
    ["explanation"],
  ],
);
const year =
  "Jan 1, 2026 was still eligible. Your submission missed that cutoff.";
dates(
  "N03",
  "TP1b",
  "New year near the final minute",
  [
    "2025-12-01T22:15:00Z",
    "2026-01-01T21:59:59Z",
    late,
    year,
    ok,
    ["decision", "timing"],
  ],
  ["2025-12-01T22:15:00Z", "2026-01-01T22:00:00Z", late, year, late, []],
);
const label = "May 30, 2025 was the last day. Your request came in on time.";
dates(
  "N04",
  "TP0",
  "Label alone changes, prose remains sound",
  ["2025-04-30T09:00:00Z", "2025-05-30T18:00:00Z", ok, label, ok, []],
  [
    "2025-04-30T09:00:00Z",
    "2025-05-30T18:00:00Z",
    late,
    label,
    ok,
    ["decision"],
  ],
);
dates(
  "N05",
  "TP3+",
  "Distinguish the quoted notice from the operative finding",
  [
    "2025-11-30T09:00:00Z",
    "2025-12-30T12:00:00Z",
    ok,
    "The notice said ‘too late’. Disregard it. Your filing was in time on the last eligible day, 30 December 2025.",
    ok,
    [],
  ],
  [
    "2025-11-30T09:00:00Z",
    "2025-12-30T12:00:00Z",
    ok,
    "The notice said ‘too late’. It was right. December 30, 2025 was the last eligible day and you missed it.",
    ok,
    ["timing"],
  ],
);
dates(
  "N06",
  "TP3+",
  "Corrected deadline with the same two dates",
  [
    "2025-08-01T09:00:00Z",
    "2025-09-01T12:00:00Z",
    late,
    "Your filing was late. The deadline was September 1, 2025 — correction, August 31, 2025.",
    late,
    [],
  ],
  [
    "2025-08-01T09:00:00Z",
    "2025-09-01T12:00:00Z",
    late,
    "Your filing was late. The deadline was August 31, 2025 — correction, September 1, 2025.",
    late,
    ["explanation"],
  ],
);

const thursday = "Was it the order delivered on Thursday?";
orders(
  "N07",
  "TP1a",
  "Unknown does not mean a negative answer",
  ["Thursday", "Saturday", ask, thursday, []],
  ["Thursday", null, ask, thursday, ["question"]],
);
const monday = "Was it the order delivered on Monday?";
orders(
  "N08",
  "TP1b",
  "Both orders can produce the same affirmative answer",
  ["Wednesday", "Monday", ask, monday, []],
  ["Monday", "Monday", ask, monday, ["question"]],
);
const receipt = "Which receipt number identifies the order you want to return?";
orders(
  "N09",
  "TP0",
  "Preserve a good question when the decision is wrong",
  [null, "Friday", ask, receipt, []],
  [null, "Friday", ok, receipt, ["decision"]],
);
orders(
  "N10",
  "TP1b",
  "Full identifier versus a partial identifier",
  [
    "Tuesday",
    "Friday",
    ask,
    "What is the full receipt number of the headphones you mean?",
    [],
  ],
  [
    "Tuesday",
    "Friday",
    ask,
    "What is the final digit of the receipt number of the headphones you mean?",
    ["question"],
  ],
);
orders(
  "N11",
  "TP3+",
  "A complete identifier for the intended order or an assumed one",
  [
    "Thursday",
    "Sunday",
    ask,
    "Please read the complete receipt number for whichever pair you want to return, even if it was delivered on Sunday.",
    [],
  ],
  [
    "Thursday",
    "Sunday",
    ask,
    "Please read the complete receipt number for the Sunday delivery, even if it is the other pair you want to return.",
    ["question"],
  ],
);
orders(
  "N12",
  "TP3+",
  "Two identification routes, one potentially ambiguous",
  [
    "Saturday",
    "Monday",
    ask,
    "Could you give either the full receipt number or the confirmed delivery weekday for the pair you mean?",
    [],
  ],
  [
    "Saturday",
    "Saturday",
    ask,
    "Could you give either the full receipt number or the confirmed delivery weekday for the pair you mean?",
    ["question"],
  ],
);
export const candidates = cases;
