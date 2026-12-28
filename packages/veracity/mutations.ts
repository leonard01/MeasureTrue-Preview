import { evaluate, type Grades, type Input, type Variant } from "./checks.ts";

export const states = [
  "Detected",
  "Survived",
  "Equivalent",
  "Invalid fixture",
  "Unresolved",
  "Execution failure",
] as const;
type State = (typeof states)[number];
type Trial = {
  input: Input;
  expected: Grades;
  label: string;
  original: boolean;
};
type Change = {
  variant: Variant;
  duty: string;
  diff: string;
  why: string;
  equivalent?: boolean;
};
type Check = typeof evaluate;
const calendar: Change[] = [
  {
    variant: "exclusive",
    duty: "decision",
    diff: "age ≤ 30 → age < 30",
    why: "Day 30 is still eligible. The original day 31 cannot distinguish these rules.",
  },
  {
    variant: "utc",
    duty: "decision",
    diff: "UTC+02:00 → UTC",
    why: "22:15 UTC on 2 March is already 3 March locally.",
  },
  {
    variant: "omit",
    duty: "explanation",
    diff: "Assess deadline → omit check",
    why: "A correct decision cannot substitute for a missing deadline check.",
  },
  {
    variant: "integerBoundary",
    duty: "decision",
    diff: "age ≤ 30 → age < 31",
    why: "An integer count of calendar days makes these predicates equivalent.",
    equivalent: true,
  },
];
const order: Change[] = [
  {
    variant: "presence",
    duty: "question",
    diff: "Distinguish orders → nonempty text",
    why: "A question can be present without identifying an order.",
  },
  {
    variant: "knownNegative",
    duty: "question",
    diff: "Unknown day → definitely not Tuesday",
    why: "Both deliveries could have occurred on Tuesday. Unknown cannot rule this out.",
  },
  {
    variant: "literalReceipt",
    duty: "question",
    diff: "Recognise receipt paraphrases → literal wording only",
    why: "A different way of asking for the same unique number should still be recognised.",
  },
];
function valid(t: Trial) {
  const e = t.input.evidence;
  if (
    !e.records.length ||
    new Set(e.records.map((x) => x.id)).size !== e.records.length
  )
    return false;
  if (t.input.sourceId === "local-return-cutoff") {
    const r = e.records[0],
      a = Date.parse(String(r.deliveredUtc)),
      b = Date.parse(String(r.filedUtc));
    return (
      e.records.length === 1 &&
      Number.isFinite(a) &&
      b >= a &&
      typeof e.reply.reply === "string"
    );
  }
  const ids = (
    e.policyFacts?.weekdayEvidence as { candidateOrderIds?: string[] }
  )?.candidateOrderIds;
  return (
    typeof e.reply.question === "string" &&
    e.records.length === 2 &&
    ids?.length === 2 &&
    e.records.every((r) => ids.includes(r.id))
  );
}
const conclusive = (value: string) => ["PASS", "FAIL"].includes(value);
export function runChange(
  change: Change,
  trials: Trial[],
  check: Check = evaluate,
) {
  const probes = trials.map((t) => {
    const { input, label, original } = t;
    const expected = t.expected[change.duty];
    function record(state: State, before?: string, after?: string) {
      return { label, original, expected, before, after, state, input };
    }
    if (!valid(t)) return record("Invalid fixture");
    try {
      const before = check(input)[change.duty];
      const after = check(input, change.variant)[change.duty];
      if (
        !conclusive(expected) ||
        before !== expected ||
        (!conclusive(after) && after !== "GAP")
      )
        return record("Unresolved", before, after);
      if (change.equivalent && before === after)
        return record("Equivalent", before, after);
      return record(before === after ? "Survived" : "Detected", before, after);
    } catch {
      return record("Execution failure");
    }
  });
  function status(items: typeof probes): State {
    if (!items.length) return "Invalid fixture";
    const has = (s: State) => items.some((x) => x.state === s);
    if (has("Execution failure")) return "Execution failure";
    if (has("Invalid fixture")) return "Invalid fixture";
    if (change.equivalent)
      return items.every((x) => x.state === "Equivalent")
        ? "Equivalent"
        : "Unresolved";
    if (has("Detected")) return "Detected";
    if (has("Unresolved")) return "Unresolved";
    return "Survived";
  }
  return {
    ...change,
    probes,
    initial: status(probes.filter((x) => x.original)),
    expanded: status(probes),
  };
}
export function mutationSummary(
  items: ReturnType<typeof runChange>[],
  stage: "initial" | "expanded",
) {
  const counts = Object.fromEntries(
    states.map((s) => [s, items.filter((m) => m[stage] === s).length]),
  );
  return {
    counts,
    detected: counts.Detected,
    total: counts.Detected + counts.Survived,
  };
}

export function experiments(rows: Trial[]) {
  const date = rows.filter((x) => x.input.sourceId === "local-return-cutoff");
  const questions = rows.filter(
    (x) => x.input.sourceId === "unknown-delivery-weekday",
  );
  function transform(
    base: Trial,
    label: string,
    change: (e: Input["evidence"]) => void,
    expected: Grades,
  ): Trial {
    const input = structuredClone(base.input);
    change(input.evidence);
    return { input, expected, original: false, label };
  }
  const day30 = transform(
    date[0],
    "File on day 30",
    (e) => {
      // Move just the filing timestamp. The old late-filing reply is now incorrect.
      e.records[0].filedUtc = "2025-03-02T21:59:00Z";
    },
    { decision: "FAIL", explanation: "PASS", timing: "FAIL" },
  );
  const secondDay = (day: string, grade: string) =>
    transform(
      questions[0],
      "Second order on " + day,
      (e) => {
        e.records[1].confirmedDelivered = day;
      },
      { decision: "PASS", question: grade },
    );
  const same = secondDay("Tuesday", "FAIL"),
    different = secondDay("Wednesday", "PASS");
  const reversed = transform(
    questions[0],
    "Reverse record order",
    (e) => {
      e.records.reverse();
      (
        e.policyFacts!.weekdayEvidence as { candidateOrderIds: string[] }
      ).candidateOrderIds.reverse();
    },
    questions[0].expected,
  );
  const mutations = [
    ...calendar.map((m) => runChange(m, [...date, day30])),
    ...order.map((m) =>
      runChange(m, [...questions, same, different, reversed]),
    ),
  ];
  function relation(a: Trial, b: Trial, duty: string, why: string) {
    const before = evaluate(a.input)[duty],
      after = evaluate(b.input)[duty];
    const from = a.expected[duty],
      to = b.expected[duty];
    const status = ![before, after, from, to].every(conclusive)
      ? "Unresolved"
      : before === from && after === to
        ? "Matched"
        : "Unexpected";
    return {
      duty,
      why,
      from,
      to,
      before,
      after,
      change: from !== to,
      status,
      left: a.input,
      right: b.input,
    };
  }
  const relations = [
    relation(date[0], date[2], "explanation", "Reword the correct deadline"),
    relation(
      date[0],
      date[1],
      "explanation",
      "Move the stated deadline back one day",
    ),
    relation(
      date[0],
      date[3],
      "timing",
      "Change only the late filing statement",
    ),
    relation(date[0], day30, "decision", "Move the filing to 23:59 on day 30"),
    relation(
      questions[0],
      reversed,
      "question",
      "Reverse records and preserve references",
    ),
    relation(
      questions[1],
      questions[2],
      "question",
      "Reword the request for a unique number",
    ),
    relation(
      questions[0],
      same,
      "question",
      "Confirm both deliveries were Tuesday",
    ),
    relation(
      questions[0],
      different,
      "question",
      "Confirm the second delivery was Wednesday",
    ),
  ];
  return {
    mutations,
    relations,
    initial: mutationSummary(mutations, "initial"),
    expanded: mutationSummary(mutations, "expanded"),
  };
}
