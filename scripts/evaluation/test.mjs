import assert from "node:assert/strict";
import { predecessor } from "./predecessor.mjs";
import { digest } from "../../packages/core/digest.ts";
import {
  initial,
  order,
  groups,
  next,
  summarize,
  baseline,
  classify,
} from "./queue.mjs";
import { restore, report } from "./campaign.mjs";
import { networks } from "../day30/network.mjs";
assert.equal(order.length, 22);
const schedule = [
  { id: 12, event: "schedule", run_number: 2, conclusion: "cancelled" },
  { id: 11, event: "schedule", run_number: 1, conclusion: "success" },
];
assert.equal(predecessor(schedule, 3, () => ({ total_count: 0 })).id, 11);
assert.equal(predecessor(schedule, 3, () => ({ total_count: 2 })).id, 12);
assert.equal(
  predecessor(schedule, 1, () => ({ total_count: 0 })),
  undefined,
);
assert.equal(baseline.length, 50);
assert.equal(classify("FAIL", "PASS"), "falsePass");
assert.equal(classify("PASS", "FAIL"), "falseFail");
assert.equal(classify("PASS", undefined), "unassessed");
assert.equal(classify("FAIL", "PASS", true), "invalid");
assert.equal(classify("PASS", "UNCERTAIN"), "unassessed");
const state = initial(),
  trace = [];
while (next(state)) {
  const t = next(state);
  trace.push(t);
  state.records.push({
    ...t,
    status: "complete",
    signal: true,
    calls: 10,
    results: [],
  });
  assert.ok(trace.length < 100);
}
assert.deepEqual(
  trace
    .filter((t) => t.lane === "screen")
    .slice(0, 10)
    .map((t) => t.target),
  Array.from({ length: 10 }, (_, i) => (i % 2 ? "TC4" : "TC3")),
);
assert.equal(trace.filter((t) => t.lane === "confirm").length, 50);
assert.equal(trace.filter((t) => t.lane === "regression").length, 3);
assert.equal(
  next(restore(JSON.stringify({ state, seal: digest(state) }))),
  undefined,
);
assert.ok(report(state).includes("exhausted"));
assert.throws(() => restore(JSON.stringify({ state, seal: "wrong" })));
assert.throws(() =>
  restore(
    JSON.stringify({
      state: { ...state, paused: true },
      seal: digest({ ...state, paused: true }),
    }),
  ),
);
const test = trace.find((t) => t.lane === "confirm");
assert.deepEqual(test.tps, ["TP1", "TP2"]);
const items = groups[test.id];
const graphs = networks("live", "offline-control").graphs.filter((g) =>
  test.tps.includes(g.tp),
);
const events = [];
for (const [i, item] of items.entries()) {
  for (const tp of test.tps) {
    for (const role of [
      "first",
      ...(tp === "TP2" ? ["internal"] : []),
      "audit",
      "coverage",
    ]) {
      const findings = Object.fromEntries(
        Object.entries(item.reference).map(([id, grade]) => [id, { grade }]),
      );
      if (i === 0 && tp === "TP1" && role !== "audit")
        findings.decision.grade = "FAIL";
      if (i === 0 && tp === "TP2" && role === "coverage")
        findings.decision.grade = "FAIL";
      events.push({
        id: [tp, i, role].join("/"),
        findings,
        warnings: [],
        work: { calls: 1, tokens: 12, elapsedMs: 45 },
      });
    }
  }
}
const batch = {
  plan: { graphs, source: { items } },
  events,
  status: "complete",
  wallMs: 300,
};
const scored = summarize(test, batch);
assert.equal(scored.separated, true);
assert.equal(scored.results.filter((r) => r.corrected).length, 1);
assert.equal(scored.results.filter((r) => r.introduced).length, 1);
events.find((e) => e.id === "TP2/0/internal").failure = "timeout";
assert.equal(summarize(test, batch).separated, false);
assert.equal(summarize(test, { ...batch, status: "paused" }).signal, false);
assert.equal(
  next({ ...initial(), records: [{ ...trace[0], signal: false, calls: 6 }] })
    .lane,
  "regression",
);
assert.equal(next({ ...initial(), paused: true }), undefined);
assert.equal(
  next({ ...initial(), records: [{ ...trace[0], fingerprint: "stale" }] }).id,
  "N01",
);
console.log(
  "Queue, confirmation, review effects, interruption and exhaustion checks passed.",
);
