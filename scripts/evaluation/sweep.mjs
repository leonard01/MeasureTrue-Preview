import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { executeMatrix } from "../day30/engine.mjs";
import { networks } from "../day30/network.mjs";
import { limits, tpIds } from "../day30/profiles.mjs";
import {
  baseline,
  controls,
  groups,
  order,
  plan,
  settings,
  signature,
  summarize,
} from "./queue.mjs";

// The full matrix is a separate experiment. Never consume or overwrite adaptive confirmations.
const priority = (id) => ["TC3", "TC4"].includes(groups[id][0].target);
const ids = [
  ...order.filter(priority),
  ...controls,
  ...order.filter((id) => !priority(id)),
];
const maxPerGroup = limits(networks("live", "offline").graphs, 2).max;
export function tasks(round) {
  assert.ok(Number.isInteger(round) && round >= 1 && round <= 5);
  assert.ok(
    settings.enabled && ids.length > 0 && ids.length * maxPerGroup <= 600,
  );
  return ids.map((id) => ({
    id,
    lane: "sweep",
    round,
    tps: tpIds,
    target: groups[id][0].target,
    fingerprint: signature(id),
  }));
}

export async function sweep(
  round,
  tester,
  deadline,
  save,
  makeBatch = plan,
  wait = sleep,
) {
  let consecutive = 0,
    timedOut = 0;
  const records = [];
  for (const task of tasks(round)) {
    if (Date.now() >= deadline) break;
    const batch = makeBatch(task, tester);
    assert.equal(batch.plan.cmd.maxCalls, maxPerGroup);
    assert.equal(batch.plan.graphs.length, 6);
    const record = (b) => {
      const { signal, separated, higherClean, ...r } = summarize(task, b);
      const timeouts = b.events
        .filter((event) => event.timedOut)
        .map((event) => event.id);
      return timeouts.length ? { ...r, timeouts } : r;
    };
    await executeMatrix(batch, {
      tester,
      stop: () => Date.now() >= deadline,
      save: async (b) => {
        if (b.status === "running" && b.events.length)
          save([...records, record(b)]);
      },
    });
    const result = record(batch);
    records.push(result);
    save(records);
    // Both in-flight promises have settled. Never resubmit an ambiguous attempt.
    if (
      result.status === "blocked" &&
      result.timeouts?.length &&
      !batch.pending.length &&
      !batch.undispatched?.length &&
      batch.events.every(
        (e) =>
          e.timedOut ||
          (!e.failure && e.model === tester.revision && e.work.calls === 1),
      )
    ) {
      consecutive++;
      timedOut += result.timeouts.length;
      if (consecutive >= 2 || timedOut >= 3)
        throw Error(
          "Repeated timeouts. Inspect the saved attempts before continuing.",
        );
      if (records.length < ids.length && deadline > Date.now())
        await wait(Math.min(60000, deadline - Date.now()));
      continue;
    }
    consecutive = 0;
    if (result.status === "paused" && Date.now() >= deadline) break;
    if (
      result.status !== "complete" ||
      result.stages.filter((s) => s.status === "failed").length >= 3
    )
      throw Error("Inspect partial work before any new trial.");
  }
  return records;
}

export function report(records) {
  const scored = records.filter((r) => r.status === "complete");
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const stages = records.flatMap((r) => r.stages);
  const lines = [
    "## Overnight evaluation",
    "",
    scored.length +
      " complete group trials · " +
      (records.length - scored.length) +
      " unfinished · " +
      sum(records.map((r) => r.calls)) +
      " recorded calls · " +
      sum(stages.map((s) => s.tokens ?? 0)) +
      " measured tokens · " +
      stages.filter((s) => s.tokens == null).length +
      " unmetered stages",
    "",
    "Timed-out stages with unknown delivery: " +
      sum(records.map((r) => r.timeouts?.length ?? 0)) +
      ". No automatic retries. Recorded calls exclude unconfirmed dispatches.",
    "",
    "Only completed trials enter these comparisons. Discovery grades use provisional references. No complexity labels are assigned. Each tester result is counted once before review.",
    "",
    "Reference | Profile | Correct / required | False pass | False fail | Gaps or invalid | Fixed / introduced | Changed across repeats¹",
    "---|---|---:|---:|---:|---:|---:|---:",
  ];
  for (const approved of [true, false]) {
    const all = scored
      .filter((r) => (r.target === "baseline") === approved)
      .flatMap((r) => r.results);
    for (const tp of tpIds)
      for (const rp of ["", "RP1", "RP2"]) {
        const rows = all.filter((x) => x.tp === tp && x.rp === (rp || "RP1"));
        const grade = (x) => (rp ? x.reviewed : x.original);
        const count = (g) => rows.filter((x) => grade(x) === g).length;
        const repeated = Object.values(
          Object.groupBy(rows, (x) => JSON.stringify([x.key, x.duty])),
        ).filter((xs) => xs.length > 1);
        const changed = repeated.filter(
          (xs) => new Set(xs.map(grade)).size > 1,
        );
        lines.push(
          [
            approved ? "Approved" : "Provisional",
            tp + (rp ? " + " + rp : ""),
            count("correct") + " / " + rows.length,
            count("falsePass"),
            count("falseFail"),
            count("unassessed") + count("invalid"),
            rp
              ? rows.filter((x) => x.corrected).length +
                " / " +
                rows.filter((x) => x.introduced).length
              : "—",
            repeated.length ? changed.length + " / " + repeated.length : "—",
          ].join(" | "),
        );
      }
  }
  lines.push(
    "",
    "¹ Reply duties observed in multiple rounds with any change in classification, including gaps.",
    "",
    "### Recorded usage",
    "",
    "Each stage is counted once. Durations are summed across calls and include concurrent work. Missing token counts are excluded.",
    "",
    "Stage | Calls | Measured tokens | Unmetered stages | Call seconds",
    "---|---:|---:|---:|---:",
  );
  const usage = Object.groupBy(stages, (s) => {
    const [tp, , role] = s.stage.split("/");
    return (
      tp +
      (role === "audit" ? " → RP1" : role === "coverage" ? " → RP2" : " tester")
    );
  });
  for (const [stage, rows] of Object.entries(usage))
    lines.push(
      [
        stage,
        sum(rows.map((x) => x.calls)),
        sum(rows.map((x) => x.tokens ?? 0)),
        rows.filter((x) => x.tokens == null).length,
        (sum(rows.map((x) => x.ms)) / 1000).toFixed(1),
      ].join(" | "),
    );
  lines.push(
    "",
    "### Trial order and status",
    "",
    records
      .map(
        (r) =>
          r.id +
          " · " +
          r.round +
          " " +
          r.status +
          (r.timeouts?.length
            ? " (timeout " + r.timeouts.join(", ") + ")"
            : ""),
      )
      .join(", ") || "No trials started.",
  );
  return lines.join("\n") + "\n";
}

export async function live() {
  const env = process.env;
  assert.equal(env.GITHUB_REPOSITORY, "leonard01/MeasureTrue-Preview");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_RUN_ATTEMPT, "1");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_ACTOR, "leonard01");
  const round = Number(env.ROUND);
  const deadline = Number(env.DEADLINE) * 1000;
  assert.ok(
    Number.isSafeInteger(deadline) && deadline <= Date.now() + 8 * 3600000,
  );
  const dir = "local-runs/sweep";
  mkdirSync(dir, { recursive: true });
  const persist = (records) => {
    const file = dir + "/round-" + round + ".json";
    writeFileSync(
      file + ".tmp",
      JSON.stringify({ round, records, baseline }) + "\n",
    );
    renameSync(file + ".tmp", file);
  };
  persist([]);
  if (Date.now() >= deadline) return;
  const { liveAdapter } = await import("../day30/client.mjs");
  const tester = liveAdapter({ timeoutMs: 240000 });
  delete env.MT_TESTER_KEY;
  const records = await sweep(
    round,
    tester,
    Math.min(deadline, Date.now() + 165 * 60000),
    persist,
  );
  appendFileSync(env.GITHUB_STEP_SUMMARY, report(records));
}
