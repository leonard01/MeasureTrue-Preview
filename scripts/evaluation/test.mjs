import assert from "node:assert/strict";
import { predecessor } from "./predecessor.mjs";
import { digest } from "../../packages/core/digest.ts";
import {
  initial,
  order,
  controls,
  settings,
  signature,
  groups,
  next,
  summarize,
  baseline,
  classify,
} from "./queue.mjs";
import { restore, report } from "./campaign.mjs";
import { networks } from "../day30/network.mjs";
import { compile, queue, targets } from "./config.mjs";
import additions from "./candidates.json" with { type: "json" };
const base = {
  ...settings,
  enabled: true,
  screen: ["N01"],
  regression: [],
  repeatVersion: {},
};
const pair = groups.N01.map((r, i) => ({
  ...r,
  key: "N99999" + (i ? "B" : "A"),
  group: "N99999",
  inputHash: undefined,
}));
assert.deepEqual(compile({ ...base, screen: ["N99999", "N01"] }, pair).ids, [
  "N99999",
  "N01",
]);
assert.throws(() => compile({ ...base, screen: ["N01", "N01"] }, []));
assert.throws(() => compile({ ...base, screen: ["N01", "N99999"] }, []));
assert.throws(() => compile(base, pair.slice(1)));
assert.throws(() => compile({ ...base, screen: ["T05"] }, []));
assert.deepEqual(
  compile({ ...settings, screen: order.toReversed() }, additions).ids,
  [...order.toReversed(), ...controls],
);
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
assert.equal(baseline.length, queue.ids.length * 2);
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
    started: new Date().toISOString(),
    calls: 10,
    results: [],
  });
  assert.ok(
    trace.length <= queue.ids.length * (1 + settings.confirmationRounds),
  );
}
const active = settings.enabled
  ? order.filter((id) => targets[groups[id][0].target].length)
  : [];
assert.deepEqual(
  trace.filter((t) => t.lane === "screen").map((t) => t.id),
  active,
);
assert.equal(
  trace.filter((t) => t.lane === "confirm").length,
  active.filter((id) => targets[groups[id][0].target].length === 2).length *
    settings.confirmationRounds,
);
assert.equal(
  trace.filter((t) => t.lane === "regression").length,
  settings.enabled ? controls.length : 0,
);
if (settings.enabled && settings.regressionHours && controls.length)
  assert.equal(
    next(state, Date.now() + settings.regressionHours * 3600000 + 1).round,
    2,
  );
assert.equal(
  next(restore(JSON.stringify({ state, seal: digest(state) }))),
  undefined,
);
assert.ok(
  report(state).includes(
    settings.enabled ? "No work due" : "paused by configuration",
  ),
);
assert.throws(() => restore(JSON.stringify({ state, seal: "wrong" })));
assert.throws(() =>
  restore(
    JSON.stringify({
      state: { ...state, paused: true },
      seal: digest({ ...state, paused: true }),
    }),
  ),
);
const test = { id: "N01", tps: ["TP1", "TP2"], fingerprint: signature("N01") };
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
assert.equal(next({ ...initial(), paused: true }), undefined);
if (trace.length)
  assert.equal(
    next({ ...initial(), records: [{ ...trace[0], fingerprint: "stale" }] }).id,
    trace[0].id,
  );
console.log(
  "Queue, confirmation, review effects, interruption and exhaustion checks passed.",
);
