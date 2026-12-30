import assert from "node:assert/strict";
import {
  appendFileSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
} from "node:fs";
import { digest } from "../../packages/core/digest.ts";
import {
  baseline,
  initial,
  next,
  run,
  order,
  controls,
  settings,
  groups,
  signature,
} from "./queue.mjs";

const dir = "local-runs/evaluation";
function save(file, data) {
  mkdirSync(dir, { recursive: true });
  const path = dir + "/" + file;
  writeFileSync(path + ".tmp", data);
  renameSync(path + ".tmp", path);
}
export function report(state) {
  const lines = [
    "# Continuous evaluation · Customer Returns",
    "Candidate labels are provisional. Only approved regression controls have a frozen Oracle reference. No automatic complexity assignment.",
    "",
    "Group | Test | Target | First screen | Confirmations | Lower wrong and higher clean | Higher clean | RP1 fixed / introduced | RP2 fixed / introduced",
    "---|---|---|---|---|---|---|---|---",
  ];
  for (const id of [...order, ...controls]) {
    const records = state.records.filter(
      (r) => r.id === id && r.fingerprint === signature(id),
    );
    const first = records.find((r) => r.lane === "screen");
    const confirmed = records.filter(
      (r) => r.lane === "confirm" && r.status === "complete",
    );
    const effect = (rp) => {
      const rows = records.flatMap((r) => r.results).filter((r) => r.rp === rp);
      return (
        rows.filter((r) => r.corrected).length +
        " / " +
        rows.filter((r) => r.introduced).length
      );
    };
    const screen =
      groups[id][0].target === "TC1"
        ? "TP0 only"
        : first
          ? first.status !== "complete"
            ? "Incomplete"
            : first.signal
              ? "Error"
              : first.results.some((x) => x.original !== "correct")
                ? "Gap"
                : "Clean"
          : records.length
            ? "Regression × " + records.length
            : "Pending";
    lines.push(
      [
        id,
        groups[id][0].risk.replace(/[^\p{L}\p{N} ,.?!-]/gu, " "),
        groups[id][0].target,
        screen,
        confirmed.length,
        confirmed.filter((r) => r.separated).length,
        confirmed.filter((r) => r.higherClean).length,
        effect("RP1"),
        effect("RP2"),
      ].join(" | "),
    );
  }
  const hold = process.env.CHECKPOINT_ONLY === "true";
  const task = hold ? undefined : next(state);
  lines.push(
    "",
    !settings.enabled
      ? "Queue paused by configuration."
      : state.paused
        ? "Paused for inspection."
        : task
          ? "Next · " + task.id + " " + task.lane + " " + task.round
          : "No work due. Waiting for a queue change or the next regression interval.",
    "",
    "Use [queue.json](https://github.com/leonard01/MeasureTrue-Preview/blob/main/scripts/evaluation/queue.json) to change the next batch. Confirmation target per candidate · " +
      settings.confirmationRounds +
      " · Regression interval in hours · " +
      (settings.regressionHours || "once per revision"),
    "",
    "Quarantined trials excluded from scores · " +
      (state.quarantined?.length ?? 0),
    "Total scored campaign calls · " +
      state.records.reduce((a, r) => a + r.calls, 0),
    "",
    "Each confirmation covers both replies. Reviewer changes count individual checks against the same pre-review finding. Inspect history.json for missing coverage, warnings and per-stage usage.",
    "",
  );
  return lines.join("\n");
}
function persist(state) {
  save("history.json", JSON.stringify({ state, seal: digest(state) }) + "\n");
  save("report.md", report(state));
  save("tp0.json", JSON.stringify(baseline, null, 2) + "\n");
}
export function restore(text, previous = "") {
  const { state, seal } = JSON.parse(text);
  assert.equal(digest(state), seal);
  // One inspected artifact only. Keep the interrupted trial out of the active denominator.
  if (previous === "52537507640") {
    assert.equal(
      seal,
      "e60a8457a867ff774eae4043aa115727138c556234e29bb2de46800a6bf09f3e",
    );
    const last = state.records.pop();
    assert.equal(last.id, "N08");
    assert.equal(last.status, "blocked");
    state.quarantined = [last];
    state.paused = false;
  }
  assert.ok(
    !state.paused && !state.interrupted,
    "Inspect interrupted work before continuing",
  );
  assert.ok(state.records.every((r) => r.status === "complete"));
  next(state);
  return state;
}
export async function main(mode) {
  const state = process.env.PREVIOUS
    ? restore(readFileSync("prior/history.json", "utf8"), process.env.PREVIOUS)
    : initial();
  const task = next(state);
  const summary = (s) =>
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + "\n");
  if (mode === "check") {
    appendFileSync(process.env.GITHUB_OUTPUT, "work=" + Boolean(task) + "\n");
    summary(report(state));
    summary(
      hold
        ? "Checkpoint only. Live evaluation deferred."
        : !settings.enabled
          ? "Queue paused by configuration."
          : task
            ? "Next group · " +
              task.id +
              " · " +
              task.target +
              " · " +
              task.lane
            : "No work due. No live work requested.",
    );
    if (!task) persist(state);
    return;
  }
  assert.equal(mode, "live");
  assert.equal(process.env.GITHUB_REPOSITORY, "leonard01/MeasureTrue-Preview");
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  assert.ok(
    ["workflow_dispatch", "schedule"].includes(process.env.GITHUB_EVENT_NAME),
  );
  assert.ok(task);
  const before = state.records.length;
  try {
    const { liveAdapter } = await import("../day30/client.mjs");
    const tester = liveAdapter({ timeoutMs: 240000 });
    delete process.env.MT_TESTER_KEY;
    const calls = await run(state, tester, persist);
    assert.ok(state.records.length > before);
    summary(
      "This batch used " +
        calls +
        " calls for " +
        (state.records.length - before) +
        " trials.",
    );
    summary(report(state));
  } catch {
    summary("Stopped. Inspect partial evidence before a new batch.");
    process.exitCode = 1;
  }
}
