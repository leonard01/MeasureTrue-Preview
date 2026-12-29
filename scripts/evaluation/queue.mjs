import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "../../packages/core/digest.ts";
import { testerInput, deterministic } from "../../packages/execution/index.ts";
import { executeMatrix, history } from "../day30/engine.mjs";
import { limits } from "../day30/profiles.mjs";
import { networks } from "../day30/network.mjs";
import { liveNetwork } from "../day30/plan.mjs";
import rows from "./returns.json" with { type: "json" };

export const order = [
  "N01",
  "N03",
  "N07",
  "N08",
  "N15",
  "N17",
  "N16",
  "N18",
  "N02",
  "N10",
  "N14",
  "N21",
  "N22",
  "N05",
  "N06",
  "N11",
  "N12",
  "N19",
  "N20",
  "N04",
  "N09",
  "N13",
];
const controls = ["T05", "T08", "T09"];
const targets = {
  TC1: [],
  TC2: ["TP1"],
  TC3: ["TP1", "TP2"],
  TC4: ["TP2", "TP3"],
  "TC5+": ["TP3"],
  baseline: ["TP1", "TP2", "TP3"],
};
export const groups = Object.groupBy(rows, (r) => r.group);
assert.deepEqual(Object.keys(groups).sort(), [...order, ...controls].sort());
for (const [id, items] of Object.entries(groups)) {
  assert.equal(items.length, 2);
  assert.equal(items[0].target, items[1].target);
  for (const row of items) {
    testerInput(row);
    assert.equal(Boolean(row.approved), controls.includes(id));
    assert.deepEqual(
      Object.keys(row.reference).sort(),
      row.input.criteria.map((c) => c.id).sort(),
    );
    assert.ok(
      Object.values(row.reference).every((v) => ["PASS", "FAIL"].includes(v)),
    );
  }
}
const certain = (g) => g === "PASS" || g === "FAIL";
export function classify(reference, grade, invalid = false) {
  return invalid
    ? "invalid"
    : !certain(grade)
      ? "unassessed"
      : reference === grade
        ? "correct"
        : grade === "PASS"
          ? "falsePass"
          : "falseFail";
}
export const baseline = rows.map((c) => {
  const found = deterministic(c.input, c.check, c.expected);
  return {
    key: c.key,
    checks: Object.fromEntries(
      Object.entries(c.reference).map(([id, ref]) => [
        id,
        classify(ref, found[id]?.grade),
      ]),
    ),
  };
});
const profiles = (id) => targets[groups[id][0].target];
export const priority = { screen: 6, confirm: 3, regression: 1 };
export const initial = () => ({
  network: liveNetwork,
  records: [],
  paused: false,
});
export function signature(id) {
  return digest([liveNetwork, groups[id]]);
}
function task(id, lane, round) {
  const tps = lane === "screen" ? profiles(id).slice(0, 1) : profiles(id);
  return {
    id,
    lane,
    round,
    tps,
    fingerprint: signature(id),
    target: groups[id][0].target,
  };
}
export function next(state) {
  assert.equal(state.network, liveNetwork);
  if (state.paused) return;
  const records = state.records.filter(
    (r) => groups[r.id] && r.fingerprint === signature(r.id),
  );
  const pending = { screen: [], confirm: [], regression: [] };
  for (const id of order) {
    if (!profiles(id).length) continue;
    const prior = records.filter((r) => r.id === id);
    const first = prior.find((r) => r.lane === "screen");
    if (!first) pending.screen.push(task(id, "screen", 1));
    else if (first.signal && profiles(id).length === 2) {
      const n = prior.filter((r) => r.lane === "confirm").length;
      if (n < 5) pending.confirm.push(task(id, "confirm", n + 1));
    }
  }
  for (const id of controls)
    if (!records.some((r) => r.id === id))
      pending.regression.push(task(id, "regression", 1));
  // Confirm one round per candidate in turn. Never replace an observed failure.
  pending.confirm.sort((a, b) => a.round - b.round);
  const spent = (lane) =>
    records.filter((r) => r.lane === lane).reduce((n, r) => n + r.calls, 0) /
    priority[lane];
  const lane = Object.keys(priority)
    .filter((k) => pending[k].length)
    .sort((a, b) => spent(a) - spent(b))[0];
  return lane ? pending[lane][0] : undefined;
}
export function plan(job, tester) {
  const config = networks("live", tester.revision);
  assert.equal(config.version, liveNetwork);
  const graphs = config.graphs.filter((g) => job.tps.includes(g.tp));
  const items = groups[job.id];
  const cap = limits(graphs, items.length).max;
  const plan = {
    source: { items },
    graphs,
    model: tester.revision,
    cmd: { mode: "live", seconds: 1800, maxCalls: cap },
  };
  return {
    plan,
    hash: digest(plan),
    id: randomUUID(),
    started: new Date().toISOString(),
    status: "running",
    events: [],
    pending: [],
    wallMs: 0,
  };
}
const error = (s) => s === "falsePass" || s === "falseFail";
export function summarize(job, batch) {
  const results = [];
  const { graphs, source } = batch.plan;
  for (const [i, item] of source.items.entries()) {
    for (const g of graphs) {
      const { testing, before, review } = history(g, i, batch.events);
      const invalid =
        !before || testing.some((e) => e.failure || e.warnings.length);
      for (const [duty, reference] of Object.entries(item.reference)) {
        const original = classify(
          reference,
          before?.findings[duty]?.grade,
          invalid,
        );
        const reviewed = classify(
          reference,
          review?.findings[duty]?.grade,
          invalid || !review || !!review.failure || review.warnings.length > 0,
        );
        results.push({
          key: item.key,
          duty,
          reference,
          tp: g.tp,
          rp: g.rp,
          original,
          reviewed,
          corrected: error(original) && reviewed === "correct",
          introduced: original === "correct" && error(reviewed),
        });
      }
    }
  }
  const [lower, higher] = job.tps;
  const errors = results.filter(
    (r) => r.tp === lower && r.rp === "RP1" && error(r.original),
  );
  const signal = batch.status === "complete" && errors.length > 0;
  const clean = (tp) =>
    !!tp &&
    results.filter((r) => r.tp === tp).every((r) => r.original === "correct");
  const stages = batch.events.map((e) => ({
    stage: e.id,
    calls: e.work.calls,
    tokens: e.work.tokens,
    ms: Math.round(e.work.elapsedMs),
    status: e.failure ? "failed" : e.warnings.length ? "warning" : "ok",
  }));
  return {
    ...job,
    attempt: batch.id,
    started: batch.started,
    status: batch.status,
    signal,
    separated: signal && clean(higher),
    higherClean: clean(higher),
    results,
    stages,
    elapsedMs: Math.round(batch.wallMs),
    calls: stages.reduce((n, e) => n + e.calls, 0),
  };
}

export async function run(
  state,
  tester,
  save,
  { maxCalls = 360, minutes = 95 } = {},
) {
  const deadline = Date.now() + minutes * 60000;
  let used = 0;
  for (let job = next(state); job; job = next(state)) {
    const batch = plan(job, tester);
    if (used + batch.plan.cmd.maxCalls > maxCalls || Date.now() >= deadline)
      break;
    await executeMatrix(batch, {
      tester,
      stop: () => false,
      save: async (b) => {
        if (b.status === "running" && b.events.length % 4 === 0)
          save({ ...state, paused: true, interrupted: summarize(job, b) });
      },
    });
    const result = summarize(job, batch);
    state.records.push(result);
    used += result.calls;
    if (
      result.status !== "complete" ||
      result.stages.filter((s) => s.status === "failed").length >= 3
    )
      state.paused = true;
    save(state);
    if (state.paused) throw Error("Interrupted campaign requires inspection");
  }
  return used;
}
