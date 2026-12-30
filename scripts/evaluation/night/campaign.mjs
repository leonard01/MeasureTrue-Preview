import assert from "node:assert/strict";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  appendFileSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { digest } from "../../../packages/core/digest.ts";
import {
  plan,
  keys,
  signature,
  baseline,
  summarize,
  tasks,
  levels,
} from "./plan.mjs";
import { executeMatrix, runPhase } from "./engine.mjs";
import { jobs, normalize, oracleScores } from "./oracle.mjs";
import { report } from "./report.mjs";

export const initial = () => ({
  protocol: digest([signature, jobs]),
  records: [],
  oracle: [],
  incidents: 0,
  baseline,
});
const stages = (b) =>
  b.events.map((e) => ({
    stage: e.id,
    calls: e.work.calls,
    tokens: e.work.tokens,
    ms: Math.round(e.work.elapsedMs),
    failed: !!e.failure,
    timeout: e.timedOut,
    warnings: e.warnings.length,
  }));
export async function study(state, tester, save, opts) {
  const { cutoff, oracleDue, rest = wait } = opts;
  assert.equal(state.protocol, digest([signature, jobs]));
  assert.ok(!state.halt);
  const stop = () => state.halt || Date.now() >= cutoff;
  const full = () => Date.now() >= opts.windowEnd;
  const backoff = async (row) => {
    if (row.terminal) {
      state.halt = "Unconfirmed transport or model mismatch";
      save();
      return;
    }
    if (row.timeout || row.failed) {
      state.incidents++;
      if (state.incidents >= 3)
        state.halt = "Repeated delivery or output failures";
      save();
      if (!stop()) await rest(row.timeout ? 60000 : 10000);
    } else state.incidents = 0;
  };
  async function oracle() {
    for (const stage of ["policy", "expectation", "reply"]) {
      const remaining = jobs.filter(
        (j) => j.stage === stage && !state.oracle.some((o) => o.key === j.key),
      );
      await runPhase(
        remaining,
        async (job) => {
          const { request, ...meta } = job;
          const started = Date.now();
          const r = await tester.extract(request);
          const answer =
            r.model === tester.revision && !r.failure
              ? normalize(stage, r.answer)
              : undefined;
          const row = {
            ...meta,
            answer,
            calls: r.dispatched ?? 1,
            ms: Date.now() - started,
            tokens: r.usage?.total ?? null,
            failed: !answer,
            timeout: !!r.timedOut,
            terminal: !!(
              r.model !== tester.revision ||
              (r.unknownOutcome && !r.timedOut)
            ),
          };
          state.oracle.push(row);
          save();
          await backoff(row);
        },
        () => stop() || full(),
      );
      if (stop() || full()) break;
    }
  }
  const done = (j) =>
    state.records.some((r) => r.round === j.round && r.key === j.key);
  const finish = () =>
    state.records.filter((r) => r.round <= 2).length === keys.length * 2;
  async function measure(task) {
    const b = plan(task.key, tester.revision, task.selected);
    const record = {
      round: task.round,
      key: task.key,
      target: levels[task.key.slice(0, -1)],
      focused: task.focused,
      status: "running",
      stages: [],
      results: [],
    };
    state.records.push(record);
    await executeMatrix(b, {
      tester,
      stop,
      save: async (snap) => {
        record.stages = stages(snap);
        save();
      },
    });
    record.status = b.status;
    record.ms = Math.round(b.wallMs);
    if (b.status === "complete") record.results = summarize(b);
    const timeout = record.stages.some((s) => s.timeout);
    const terminal =
      b.status === "blocked" &&
      (!timeout ||
        b.events.some((e) => e.failure && !e.timedOut && e.work.calls === 0));
    save();
    await backoff({
      terminal,
      timeout,
      failed: record.stages.some((s) => s.failed),
    });
  }
  while (!full() && !stop()) {
    const queue = tasks(state.records).filter((t) => !done(t));
    if (
      state.oracle.length < jobs.length &&
      (Date.now() >= oracleDue ||
        !queue.length ||
        (finish() && queue[0].round > 2 && !queue[0].focused))
    ) {
      await oracle();
      continue;
    }
    if (!queue.length) {
      state.finished = "All planned rounds completed";
      break;
    }
    // Keep the two replies of a group together. Each has a single active request.
    const first = queue[0];
    const pair = queue.filter(
      (t) =>
        t.round === first.round &&
        t.key.slice(0, -1) === first.key.slice(0, -1),
    );
    await runPhase(pair, measure, stop);
  }
  if (Date.now() >= cutoff)
    state.finished = "Time limit reached. Unfinished trials excluded.";
  save();
}

export async function live() {
  const env = process.env;
  assert.equal(env.GITHUB_REPOSITORY, "leonard01/MeasureTrue-Preview");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_ACTOR, "leonard01");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_RUN_ATTEMPT, "1");
  const part = Number(env.PART);
  const cutoff = Number(env.DEADLINE) * 1000;
  assert.ok(
    Number.isSafeInteger(cutoff) &&
      cutoff <= Date.now() + 8 * 3600000 &&
      Number.isInteger(part) &&
      part >= 1 &&
      part <= 8,
  );
  const state =
    part === 1
      ? initial()
      : JSON.parse(readFileSync("prior/history.json", "utf8"));
  assert.equal(state.part ?? 0, part - 1);
  assert.equal(state.protocol, digest([signature, jobs]));
  state.part = part;
  const dir = "local-runs/discovery";
  mkdirSync(dir, { recursive: true });
  let last = 0;
  const save = (force = false) => {
    if (!force && Date.now() - last < 3000) return;
    last = Date.now();
    writeFileSync(dir + "/history.tmp", JSON.stringify(state));
    renameSync(dir + "/history.tmp", dir + "/history.json");
  };
  save(true);
  try {
    if (!state.finished && !state.halt && Date.now() < cutoff) {
      const { liveAdapter } = await import("../../day30/client.mjs");
      const client = liveAdapter({ timeoutMs: 240000 });
      delete env.MT_TESTER_KEY;
      if (!state.revision) state.revision = digest(client.revision);
      assert.equal(state.revision, digest(client.revision));
      const tester = { ...client, extract: client.assess };
      await study(state, tester, save, {
        cutoff,
        windowEnd: Math.min(cutoff, Date.now() + 51 * 60000),
        oracleDue: cutoff - 100 * 60000,
      });
    }
  } finally {
    save(true);
    const summary = report(state);
    writeFileSync(dir + "/report.md", summary);
    appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
    writeFileSync(
      dir + "/status.json",
      JSON.stringify({
        part,
        halt: state.halt ?? null,
        finished: state.finished ?? null,
        complete: state.records.filter((r) => r.status === "complete").length,
        started: state.records.length,
        oracle: state.oracle.length,
        scored: oracleScores(state.oracle).length,
      }),
    );
  }
  assert.ok(!state.halt);
}
