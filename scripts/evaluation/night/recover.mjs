// A one-night recovery path. The event is a wake-up signal, never a source
// of executable code, arbitrary artifact names or provider configuration.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { digest } from "../../../packages/core/digest.ts";
import { initial, study } from "./campaign.mjs";
import { report } from "./report.mjs";
import { keys } from "./plan.mjs";
import { jobs as oracleJobs, oracleScores } from "./oracle.mjs";

export const original = 52780496840;
export const revision = "3a7d7511435f39089f59b5c06b0747f83a244ea7";
export const cutoff = Date.parse("2026-12-30T23:25:00Z");
const repo = "leonard01/MeasureTrue-Preview";
const liveStep =
  "Evaluate synthetic replies and retain only structured measurements";
function validateRun(r) {
  assert.equal(r.id, original);
  assert.equal(r.workflow_id, 474523587);
  assert.equal(r.head_sha, revision);
  assert.equal(r.run_attempt, 1);
  assert.equal(r.event, "workflow_dispatch");
  assert.equal(r.head_branch, "main");
  assert.equal(r.head_repository.full_name, repo);
  assert.equal(r.repository.full_name, repo);
  assert.equal(r.actor.login, "leonard01");
  assert.equal(r.status, "completed");
  assert.ok(["failure", "timed_out"].includes(r.conclusion));
}
export function inspect(r, jobs, artifacts) {
  validateRun(r);
  const failed = jobs.filter(
    (j) =>
      /^wave[1-8]$/.test(j.name) &&
      ["failure", "timed_out"].includes(j.conclusion),
  );
  assert.equal(failed.length, 1, "No single failed wave to recover");
  const [job] = failed;
  const wave = Number(job.name.slice(4));
  assert.equal(jobs.find((j) => j.name === "preflight")?.conclusion, "success");
  for (let i = 1; i < wave; i++)
    assert.equal(
      jobs.find((j) => j.name === "wave" + i)?.conclusion,
      "success",
    );
  assert.ok(
    jobs.every(
      (j) =>
        !/^wave[1-8]$/.test(j.name) ||
        Number(j.name.slice(4)) <= wave ||
        j.conclusion === "skipped",
    ),
  );
  const step = job.steps.find((s) => s.name === liveStep);
  const setupOnly =
    step?.conclusion === "skipped" &&
    job.steps.some((s) => s.number < step.number && s.conclusion === "failure");
  // Once a measurement might have started we require that very wave's
  // final checkpoint. Falling back to an older artifact could repeat calls.
  const part = setupOnly ? wave - 1 : wave;
  if (part)
    assert.equal(
      artifacts.filter((a) => !a.expired && a.name === "discovery-" + part)
        .length,
      1,
      "No safe checkpoint for failed wave",
    );
  assert.ok(
    !artifacts.some(
      (a) => /^discovery-\d+$/.test(a.name) && Number(a.name.slice(10)) > part,
    ),
  );
  return { wave, part, setupOnly };
}
export function prepare(state, status, part) {
  assert.equal(state.protocol, initial().protocol);
  assert.equal(state.part, part);
  assert.equal(status.part, part);
  assert.equal(status.started, state.records.length);
  assert.equal(
    status.complete,
    state.records.filter((r) => r.status === "complete").length,
  );
  assert.equal(status.oracle, state.oracle.length);
  assert.equal(status.halt, state.halt ?? null);
  assert.match(state.revision, /^[0-9a-f]{64}$/);
  assert.ok(!state.finished && !state.recovery);
  assert.equal(
    new Set(state.records.map((r) => r.key + "/" + r.round)).size,
    state.records.length,
  );
  for (const r of state.records) {
    assert.ok(
      keys.includes(r.key) &&
        Number.isInteger(r.round) &&
        r.round >= 1 &&
        r.round <= 5,
    );
    assert.ok(
      ["complete", "blocked", "paused"].includes(r.status),
      "Incomplete in-flight history",
    );
    assert.ok(
      r.status !== "blocked" || r.stages.some((s) => s.timeout),
      "Unconfirmed delivery or version mismatch",
    );
  }
  assert.equal(
    new Set(state.oracle.map((r) => r.key)).size,
    state.oracle.length,
  );
  assert.ok(
    state.oracle.every(
      (r) => !r.terminal && oracleJobs.some((j) => j.key === r.key),
    ),
  );
  if (state.halt) {
    assert.equal(state.halt, "Repeated delivery or output failures");
    const failures = [
      ...state.records.flatMap((r) => r.stages),
      ...state.oracle,
    ].filter((x) => x.failed);
    assert.ok(
      failures.length >= 3 &&
        failures.every(
          (x) => x.timeout || (x.calls === 1 && Number.isSafeInteger(x.tokens)),
        ),
    );
  }
  // Never replay an attempted reply or Oracle stage. Give any timed-out
  // requests time to settle before starting unrelated work.
  const result = structuredClone(state);
  result.recovery = {
    original,
    part,
    reason: state.halt ?? "Interrupted workflow",
    priorIncidents: state.incidents,
  };
  result.incidents = 0;
  delete result.halt;
  return result;
}
function guard() {
  const env = process.env;
  assert.equal(env.GITHUB_REPOSITORY, repo);
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_RUN_ATTEMPT, "1");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_run");
  validateRun(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH)).workflow_run);
}
const read = (name) => JSON.parse(readFileSync("prior/" + name + ".json"));
const write = (name, data) =>
  writeFileSync("local-runs/discovery/" + name + ".json", JSON.stringify(data));
function more(yes) {
  appendFileSync(process.env.GITHUB_OUTPUT, "more=" + Boolean(yes) + "\n");
}
export function diagnose() {
  guard();
  if (Date.now() >= cutoff) {
    more(false);
    return;
  }
  const get = (path) =>
    JSON.parse(
      execFileSync(
        "gh",
        ["api", "repos/" + repo + "/actions/runs/" + original + path],
        { encoding: "utf8" },
      ),
    );
  const result = inspect(
    get(""),
    get("/jobs").jobs,
    get("/artifacts").artifacts,
  );
  console.log(
    "Failed wave",
    result.wave,
    "checkpoint",
    result.part,
    result.setupOnly ? "before live work" : "after live work",
  );
  appendFileSync(process.env.GITHUB_OUTPUT, "part=" + result.part + "\n");
  more(true);
}
export function checkSource() {
  guard();
  const part = Number(process.env.CHECKPOINT);
  if (!part) return;
  const checked = prepare(read("history"), read("status"), part);
  console.log(
    "Inspected wave",
    part,
    "saved replies",
    checked.records.length,
    "Oracle stages",
    checked.oracle.length,
    "reason",
    checked.recovery.reason,
  );
}
export async function resume() {
  guard();
  const wave = Number(process.env.WAVE);
  const part = Number(process.env.CHECKPOINT);
  assert.ok(Number.isInteger(wave) && wave >= 1 && wave <= 8);
  assert.ok(Number.isInteger(part) && part >= 0 && part <= 8);
  const state =
    wave === 1
      ? part === 0
        ? initial()
        : prepare(read("history"), read("status"), part)
      : read("history");
  if (wave === 1) {
    state.recovery ??= {
      original,
      part,
      reason: "Setup failed before any live work",
    };
    if (state.recovery.reason === "Repeated delivery or output failures") {
      console.log(
        "Quarantining failed measurements and cooling down for five minutes.",
      );
      await wait(Math.max(0, Math.min(300000, cutoff - Date.now())));
    }
  }
  assert.equal(state.recovery.original, original);
  assert.equal(state.recovery.part, part);
  assert.equal(state.recovery.wave ?? 0, wave - 1);
  assert.ok(!state.halt && !state.finished);
  state.recovery.wave = wave;
  mkdirSync("local-runs/discovery", { recursive: true });
  let last = 0;
  try {
    if (Date.now() < cutoff) {
      const { liveAdapter } = await import("../../day30/client.mjs");
      const client = liveAdapter({ timeoutMs: 240000 });
      delete process.env.MT_TESTER_KEY;
      state.revision ??= digest(client.revision);
      assert.equal(state.revision, digest(client.revision));
      await study(
        state,
        { ...client, extract: client.assess },
        () => {
          if (Date.now() - last > 3000) {
            write("history", state);
            last = Date.now();
          }
        },
        {
          cutoff,
          windowEnd: Math.min(cutoff, Date.now() + 51 * 60000),
          oracleDue: cutoff - 100 * 60000,
        },
      );
    }
  } finally {
    write("history", state);
    const summary = report(state);
    writeFileSync("local-runs/discovery/report.md", summary);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    const status = {
      wave,
      complete: state.records.filter((r) => r.status === "complete").length,
      started: state.records.length,
      oracle: state.oracle.length,
      scored: oracleScores(state.oracle).length,
      halt: state.halt ?? null,
      finished: state.finished ?? null,
    };
    write("status", status);
    console.log(
      "Recovered wave",
      wave,
      "completed",
      status.complete,
      "started",
      status.started,
      "Oracle stages",
      status.oracle,
    );
  }
  assert.ok(!state.halt, "Recovery stopped on a new fault");
  more(!state.finished && Date.now() < cutoff);
}
