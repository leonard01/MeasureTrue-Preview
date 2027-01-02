import assert from "node:assert/strict";
import { inspect, eligible, policy } from "./watchdog.mjs";
const r = {
  id: 42,
  actor: { login: "leonard01" },
  head_repository: { full_name: "leonard01/MeasureTrue-Preview" },
  head_branch: "main",
  head_sha: "abc",
  path: ".github/workflows/service-night.yml",
  event: "workflow_dispatch",
  created_at: new Date(Date.now() - 60000).toISOString(),
  display_title: "Service v2 live",
  run_attempt: 1,
  status: "completed",
  conclusion: "failure",
};
const jobs = [{ name: "wave2", conclusion: "failure" }];
const prior = [{ name: "service-1" }],
  claimed = [...prior, { name: "claim-2" }],
  sealed = [...claimed, { name: "service-2" }];
assert(eligible(r, "abc", Date.now()));
for (const bad of [
  { actor: { login: "someone" } },
  { event: "push" },
  { head_branch: "other" },
  { head_sha: "def" },
  { display_title: "Service campaign · live" },
  { head_repository: { full_name: "fork" } },
  { created_at: new Date(Date.now() - 43200000).toISOString() },
])
  assert(!eligible({ ...r, ...bad }, "abc", Date.now()));
assert.equal(policy(r, jobs, prior), "retry");
assert.equal(policy(r, jobs, claimed), "possible dispatch without checkpoint");
assert.equal(policy(r, jobs, sealed), "retry");
assert.equal(policy(r, jobs, []), "previous checkpoint missing");
assert.equal(
  policy(r, jobs, [...sealed, { name: "blocked-2" }]),
  "manual review required",
);
assert.equal(policy({ ...r, run_attempt: 3 }, jobs, sealed), "attempt limit");
assert.equal(policy({ ...r, conclusion: "cancelled" }, jobs, sealed), "ignore");
let posts = [];
let current = r;
const api = async (path, method) => {
  if (method === "POST") {
    posts.push(path);
    current = { ...r, status: "queued", run_attempt: 2 };
    return;
  }
  if (path.includes("workflows/")) return { workflow_runs: [r] };
  if (path.includes("/artifacts")) return { artifacts: sealed };
  if (path.includes("/jobs")) return { jobs };
  return current;
};
await inspect(api, "abc", Date.now(), 99);
assert.equal(posts.length, 0);
await inspect(api, "abc");
await inspect(api, "abc");
assert.deepEqual(posts, ["/actions/runs/42/rerun-failed-jobs"]);
console.log("Recovery policy and duplicate-trigger checks passed.");
