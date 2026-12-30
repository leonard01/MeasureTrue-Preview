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
const interrupted = (timeouts, unknown = []) => {
  let n = 0;
  return {
    ...tester,
    async assess(input) {
      const i = ++n;
      if (timeouts.includes(i) || unknown.includes(i)) {
        await new Promise((resolve) => setImmediate(resolve));
        return { ...(await blocked.assess()), timedOut: timeouts.includes(i) };
      }
      return tester.assess(input);
    },
  };
};
const waits = [];
const pause = async (ms) => waits.push(ms);
const collect = (rows) => {
  saved = structuredClone(rows);
};
const recovered = await sweep(
  1,
  interrupted([5]),
  Date.now() + 120000,
  collect,
  fixture,
  pause,
);
assert.deepEqual(waits, [60000]);
assert.equal(recovered.length, jobs.length);
assert.equal(recovered[0].status, "blocked");
assert.equal(recovered[0].timeouts.length, 1);
assert.equal(recovered[0].calls, 5);
assert.ok(recovered.slice(1).every((r) => r.status === "complete"));
assert.equal(new Set(recovered.map((r) => r.id)).size, jobs.length);
assert.ok(!JSON.stringify(saved).includes("private dummy"));
assert.match(report(saved), /unknown delivery: 1/);
assert.match(report([saved[0]]), /0 complete group trials/);
assert.match(report([saved[0]]), /TP1 \| 0 \/ 0/);
for (const [timeouts, unknown, length] of [
  [[1, 3], [], 2], // two consecutive groups
  [[1, 2, 25], [], 3], // third timeout after a clean group
  [[1], [2], 1], // another unknown occurred concurrently
]) {
  await assert.rejects(
    sweep(
      1,
      interrupted(timeouts, unknown),
      Date.now() + 120000,
      collect,
      fixture,
      pause,
    ),
    unknown.length ? /Inspect partial/ : /Repeated timeouts/,
  );
  assert.equal(saved.length, length);
  assert.equal(saved.at(-1).status, "blocked");
}
assert.equal(peak, 2);
console.log(
  jobs.length +
    " groups, five rounds, " +
    calls +
    " offline calls. Concurrency, deadlines, redaction and interruption checks passed.",
);
