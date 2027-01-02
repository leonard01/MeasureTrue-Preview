// No client or campaign secrets. Only rerun failed jobs of the latest trusted
// dispatch on this revision. Never dispatch a fresh campaign or retry a call.
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const repo = "leonard01/MeasureTrue-Preview";
const file = "service-night.yml";
const route =
  "/actions/workflows/" +
  file +
  "/runs?branch=main&event=workflow_dispatch&per_page=30";
export const limit = 3;
export function eligible(r, sha, now) {
  return (
    r?.path === ".github/workflows/" + file &&
    r.event === "workflow_dispatch" &&
    r.head_repository?.full_name === repo &&
    r.head_branch === "main" &&
    r.head_sha === sha &&
    r.actor?.login === "leonard01" &&
    ["Service v2 live", "Service v2 recovery drill"].includes(
      r.display_title,
    ) &&
    Number.isSafeInteger(r.id) &&
    Number.isInteger(r.run_attempt) &&
    r.run_attempt >= 1 &&
    Date.parse(r.created_at) <= now &&
    now < Date.parse(r.created_at) + 43200000 - 330000
  );
}
const active = (r) =>
  ["queued", "in_progress", "waiting", "pending", "requested"].includes(
    r.status,
  );
export function policy(r, jobs, artifacts) {
  if (
    r.status !== "completed" ||
    !["failure", "timed_out"].includes(r.conclusion)
  )
    return "ignore";
  if (r.run_attempt >= limit) return "attempt limit";
  const bad = jobs.filter((j) =>
    ["failure", "timed_out", "startup_failure"].includes(j.conclusion),
  );
  if (bad.length !== 1 || jobs.some((j) => j.conclusion === "cancelled"))
    return "ambiguous job state";
  const job = bad[0];
  if (["controls", "preflight"].includes(job.name)) return "retry";
  const m = /^wave([1-9]|1[0-4])$/.exec(job.name);
  if (!m) return "unknown job";
  const part = Number(m[1]);
  const has = (name) => artifacts.some((a) => a.name === name && !a.expired);
  if (part > 1 && !has("service-" + (part - 1)))
    return "previous checkpoint missing";
  if (has("blocked-" + part)) return "manual review required";
  if (has("service-" + part)) return "retry";
  if (
    has("claim-" + part) ||
    job.steps?.some(
      (s) => s.name === "Measure" && s.started_at && s.conclusion !== "skipped",
    )
  )
    return "possible dispatch without checkpoint";
  return "retry";
}
export async function inspect(api, sha, now = Date.now(), target) {
  const list = (await api(route)).workflow_runs;
  const r = list.find((x) => eligible(x, sha, now));
  if (!r || (target && r.id !== target)) return "No eligible campaign";
  if (active(r)) {
    const jobs = (await api("/actions/runs/" + r.id + "/jobs?per_page=100"))
      .jobs;
    const activeJob = jobs.find((j) => j.status === "in_progress");
    if (activeJob && now - Date.parse(activeJob.started_at) > 68 * 60000)
      throw Error(
        "Long-running job on run " +
          r.id +
          ". Check the job timeout. No parallel work started.",
      );
    return "Run " + r.id + " is active";
  }
  if (!["failure", "timed_out"].includes(r.conclusion))
    return "No failed campaign";
  if (list.some((x) => x.id !== r.id && active(x)))
    return "Another campaign is active";
  const path = "/actions/runs/" + r.id;
  const jobs = (await api(path + "/jobs?per_page=100")).jobs;
  const artifacts = (await api(path + "/artifacts?per_page=100")).artifacts;
  const decision = policy(r, jobs, artifacts);
  if (decision !== "retry")
    throw Error("Run " + r.id + " held for review. " + decision);
  const latest = await api(path);
  if (
    !eligible(latest, sha, Date.now()) ||
    latest.run_attempt !== r.run_attempt ||
    latest.status !== "completed" ||
    latest.conclusion !== r.conclusion
  )
    return "Run changed";
  await api(path + "/rerun-failed-jobs", "POST");
  return (
    "Requested recovery of failed jobs in run " +
    r.id +
    " after attempt " +
    r.run_attempt
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const env = process.env;
  assert.equal(env.GITHUB_REPOSITORY, repo);
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  const api = async (path, method = "GET") => {
    const res = await fetch("https://api.github.com/repos/" + repo + path, {
      method,
      redirect: "error",
      headers: {
        Authorization: "Bearer " + env.GH_TOKEN,
        Accept: "application/vnd.github+json",
      },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw Error("GitHub " + method + " returned " + res.status);
    return method === "GET" ? res.json() : null;
  };
  const target = env.TRIGGER_ID ? Number(env.TRIGGER_ID) : undefined;
  const result = await inspect(api, env.GITHUB_SHA, Date.now(), target);
  console.log(result);
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, result + "\n");
}
