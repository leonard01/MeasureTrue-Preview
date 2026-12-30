import assert from "node:assert/strict";
import { initial, study } from "./campaign.mjs";
import { original, revision, inspect, prepare, cutoff } from "./recover.mjs";
import { keys } from "./plan.mjs";
import { digest } from "../../../packages/core/digest.ts";
const repo = { full_name: "leonard01/MeasureTrue-Preview" };
const event = {
  id: original,
  workflow_id: 474523587,
  head_sha: revision,
  run_attempt: 1,
  event: "workflow_dispatch",
  head_branch: "main",
  head_repository: repo,
  repository: repo,
  actor: { login: "leonard01" },
  status: "completed",
  conclusion: "failure",
};
const task = {
  name: "Evaluate synthetic replies and retain only structured measurements",
  conclusion: "failure",
  number: 3,
};
const setup = { name: "Set up job", conclusion: "success", number: 1 };
const jobs = [
  { name: "preflight", conclusion: "success" },
  { name: "wave1", conclusion: "success" },
  { name: "wave2", conclusion: "failure", steps: [setup, task] },
];
const artifacts = [{ name: "discovery-1" }, { name: "discovery-2" }];
assert.equal(cutoff, Date.parse("2026-12-31T07:25:00+08:00"));
assert.equal(inspect(event, jobs, artifacts).part, 2);
for (const change of [
  { id: 1 },
  { head_sha: "wrong" },
  { run_attempt: 2 },
  { conclusion: "success" },
  { conclusion: "cancelled" },
  { actor: { login: "other" } },
  { event: "pull_request" },
  { head_branch: "other" },
  { head_repository: { full_name: "other" } },
])
  assert.throws(() => inspect({ ...event, ...change }, jobs, artifacts));
assert.throws(() => inspect(event, jobs, artifacts.slice(0, 1)));
assert.throws(() =>
  inspect(event, jobs, [artifacts[0], { ...artifacts[1], expired: true }]),
);
task.conclusion = "skipped";
setup.conclusion = "failure";
assert.equal(inspect(event, jobs, artifacts.slice(0, 1)).part, 1);
const status = {
  part: 2,
  complete: 1,
  started: 2,
  oracle: 0,
  halt: "Repeated delivery or output failures",
};
const state = {
  ...initial(),
  part: 2,
  revision: digest("test"),
  incidents: 3,
  halt: status.halt,
  records: [
    {
      round: 1,
      key: "N23A",
      status: "complete",
      stages: [
        { failed: true, calls: 1, tokens: 30 },
        { failed: true, calls: 1, tokens: 60 },
      ],
      results: [],
    },
    {
      round: 1,
      key: "N23B",
      status: "blocked",
      stages: [{ failed: true, calls: 0, timeout: true }],
      results: [],
    },
  ],
};
const recovered = prepare(state, status, 2);
assert.equal(state.halt, status.halt);
assert.equal(recovered.halt, undefined);
assert.deepEqual(recovered.records, state.records);
for (const change of [
  { protocol: "changed" },
  { finished: true },
  { part: 1 },
  { recovery: {} },
  { revision: "bad" },
  { records: [state.records[0], { ...state.records[1], status: "running" }] },
])
  assert.throws(() => prepare({ ...state, ...change }, status, 2));
const unsafe = { ...state, halt: "Unconfirmed transport or model mismatch" };
assert.throws(() => prepare(unsafe, { ...status, halt: unsafe.halt }, 2));
const opts = {
  cutoff: Date.now() + 60000,
  windowEnd: Date.now() + 50000,
  oracleDue: Infinity,
};
const stub = (answer) => ({
  model: "test",
  answer,
  queueMs: 0,
  attempt: "stub",
});
const tester = {
  revision: "test",
  tools: "none",
  assess: async (input) =>
    stub({
      decision: input.reply.decision,
      findings: Object.fromEntries(
        input.criteria.map(({ id }) => [
          id,
          { grade: "PASS", reason: "Stub", evidence: ["order"] },
        ]),
      ),
    }),
  extract: async ({ text }) =>
    stub({ order: "", quote: text, outcome: "ALLOW" }),
};
await study(
  recovered,
  tester,
  () => {
    if (recovered.records.length >= 4) opts.windowEnd = 0;
  },
  opts,
);
assert.deepEqual(recovered.records.slice(0, 2), state.records);
assert.deepEqual(
  recovered.records.slice(2).map((r) => r.key),
  ["N24A", "N24B"],
);
assert.equal(recovered.records.at(-1).status, "complete");
const expired = initial();
await study(expired, tester, () => {}, {
  ...opts,
  cutoff: 0,
  windowEnd: Infinity,
});
assert.equal(expired.records.length, 0);
console.log(
  "Verified run provenance, checkpoint selection, terminal stops, cooldown eligibility, no replay and deadline.",
);
