import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "../../packages/core/digest.ts";
import { groups, controls, order } from "./queue.mjs";
import { networks } from "../day30/network.mjs";
import { limits } from "../day30/profiles.mjs";
import { report, sweep, tasks } from "./sweep.mjs";

const jobs = tasks(1);
assert.equal(jobs.length, order.length + controls.length);
assert.deepEqual(
  new Set(jobs.map((j) => j.id)),
  new Set([...controls, ...order]),
);
assert.throws(() => tasks(6));
assert.throws(() => tasks(0));
const priority = jobs.filter((j) => ["TC3", "TC4"].includes(j.target));
assert.deepEqual(jobs.slice(0, priority.length), priority);
const revision = "offline-fixture";
const { graphs } = networks("live", revision);
const fixture = (job) => {
  const items = groups[job.id];
  const plan = {
    source: { items },
    graphs,
    model: revision,
    cmd: {
      mode: "live",
      seconds: 1800,
      maxCalls: limits(graphs, items.length).max,
    },
  };
  return {
    plan,
    hash: digest(plan),
    id: randomUUID(),
    events: [],
    pending: [],
    started: new Date().toISOString(),
    wallMs: 0,
    status: "running",
  };
};
let active = 0,
  peak = 0,
  calls = 0;
const tester = {
  revision,
  tools: "none",
  async assess(input) {
    calls++;
    active++;
    peak = Math.max(active, peak);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    const findings = Object.fromEntries(
      input.criteria.map((c) => [
        c.id,
        {
          grade: "PASS",
          reason: "private dummy",
          evidence: [input.records[0].id],
        },
      ]),
    );
    return {
      model: revision,
      answer: { decision: input.reply.decision, findings },
      attempt: randomUUID(),
      dispatched: 1,
      usage: { total: 3 },
      queueMs: 0,
    };
  },
};
const trace = [];
for (let round = 1; round <= 5; round++) {
  const rs = await sweep(round, tester, Date.now() + 60000, () => {}, fixture);
  assert.equal(rs.length, jobs.length);
  for (const r of rs) {
    assert.equal(r.round, round);
    assert.equal(r.status, "complete");
    assert.equal(r.calls, 22);
    assert.equal(
      r.results.length,
      6 * groups[r.id].reduce((n, row) => n + row.input.criteria.length, 0),
    );
    assert.ok(
      r.results.every(
        (x) =>
          ["correct", "falsePass"].includes(x.original) &&
          x.original === x.reviewed,
      ),
    );
  }
  trace.push(...rs);
}
assert.equal(peak, 2);
assert.equal(calls, jobs.length * 5 * 22);
assert.ok(!JSON.stringify(trace).includes("private dummy"));
assert.match(report(trace), /TP3 \+ RP2/);
assert.deepEqual(await sweep(1, tester, 0, () => {}, fixture), []);
let saved;
const blocked = {
  ...tester,
  assess: async () => ({
    model: revision,
    unknownOutcome: true,
    dispatched: 0,
    failure: "unknown",
    attempt: randomUUID(),
    queueMs: 0,
  }),
};
await assert.rejects(
  sweep(1, blocked, Date.now() + 60000, (rows) => (saved = rows), fixture),
  /Inspect partial/,
);
assert.equal(saved.length, 1);
assert.equal(saved[0].status, "blocked");
console.log(
  jobs.length +
    " groups, five rounds, " +
    calls +
    " offline calls. Concurrency, deadlines, redaction and interruption checks passed.",
);
