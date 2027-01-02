import { it, expect } from "vitest";
import { exampleRun } from "../trace-fixture.ts";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import {
  newTraceRun,
  runTraces,
  tracePlan,
  type Reading,
  type Judgment,
  type TraceRun,
} from "../../packages/oracle/live-trace.ts";
import {
  verifyTraceRun,
  traceComparison,
} from "../../packages/reporting/trace-oracles.ts";
import {
  attachComparison,
  withExpectation,
  approveExpectations,
  inspectHistory,
  currentReview,
  intervention,
} from "../../packages/oracle/inventory-review.ts";
const inspection = (run: TraceRun, key = "I05-A") => {
  const i = inspectHistory(
    prepareHistory(inventoryQueue.find((q) => q.key === key)!),
  );
  const active = attachComparison(i, traceComparison(run)(key, i));
  return active.live?.comparison
    ? withExpectation(
        active,
        approveExpectations(active, active.expectationScope),
      )
    : active;
};
it("commits source-only expectations once per pass and gives matched masked histories to each arm", () => {
  const { jobs, seals } = tracePlan();
  expect(Object.keys(seals)).toHaveLength(9);
  expect(jobs).toHaveLength(41);
  expect(jobs[0].stage).toBe("policy");
  expect(jobs[0].profile).toBe("OP2a");
  expect(Object.keys(JSON.parse(jobs[0].input.text))).toEqual(["policy"]);
  expect(
    jobs
      .slice(1, 5)
      .every(
        (j) =>
          j.stage === "expectation" &&
          Object.keys(JSON.parse(j.input.text)).join(",") ===
            "policy,request,records",
      ),
  ).toBe(true);
  for (const key of Object.keys(seals)) {
    const jobsForHistory = jobs.filter((j) => j.key === key);
    expect(new Set(jobsForHistory.map((j) => j.profile + j.pass)).size).toBe(4);
    expect(
      new Set(jobsForHistory.map((j) => JSON.stringify(j.input))).size,
    ).toBe(1);
    const text = jobsForHistory[0].input.text;
    expect(text).not.toMatch(
      /I05-|OP[12]a|audit|proposed|expected|answerKey|approved|reference|PASS|FAIL|UNRESOLVED|compensated|allowRevokedDebit/,
    );
    expect(JSON.parse(text).complete).toBe(true);
  }
});
it("requires matching complete calls and rejects a swapped scope or early trace", async () => {
  const run = await exampleRun();
  expect(verifyTraceRun(run)).toBeUndefined();
  const change = structuredClone(run);
  change.calls[7].key = "I05-B";
  expect(verifyTraceRun(change)).toMatch(/mismatch/);
  const early = structuredClone(run);
  early.calls.at(-1)!.started = 0;
  expect(verifyTraceRun(early)).toMatch(/sealed/);
  const bad = structuredClone(run);
  bad.calls[10].unknownOutcome = true;
  expect(verifyTraceRun(bad)).toMatch(/Incomplete/);
  run.calls.pop();
  const i = inspection(run);
  expect(currentReview(i, []).blocked).toBe(true);
  expect(() =>
    intervention(i, [], { action: "approve", scope: i.scope, version: 0 }),
  ).toThrow();
});
it("keeps an OP2a shared policy challenge separate from OP1a and from both raw judgments", async () => {
  const run = await exampleRun();
  (run.calls[0].answer as Reading).post = "ALLOWED";
  const i = inspection(run);
  const r = currentReview(i, []);
  const posting = r.rows.find((row) => row.id === "post")!;
  expect(posting.decision).toBe("UNRESOLVED");
  expect(posting.comparison!.profiles.map((p) => p.policyConflict)).toEqual([
    false,
    true,
  ]);
  expect(posting.comparison!.profiles[1].checks.map((c) => c.grade)).toEqual([
    "FAIL",
    "FAIL",
  ]);
  expect(r.blocked).toBe(true);
  expect(r.rows.filter((row) => row.decision === "UNRESOLVED")).toHaveLength(1);
  expect(
    inspection(run, "I05-D").live?.comparison?.rows.find((d) => d.id === "post")
      ?.disputed,
  ).toBe(true);
});
it("surfaces split passes and citation gaps separately and requires a human choice", async () => {
  const run = await exampleRun();
  const entry = run.calls.find(
    (c) => c.profile === "OP1a" && c.pass === "B" && c.key === "I05-A",
  )!;
  const answer = entry.answer as Judgment;
  answer.attempt.grade = "PASS";
  answer.balance.citations = ["S4", "E999"];
  const i = inspection(run);
  const r = currentReview(i, []);
  const a = r.rows.find((row) => row.id === "attempt")!;
  const b = r.rows.find((row) => row.id === "balance")!;
  expect(a.comparison!.profiles[0].split).toBe(true);
  expect(b.comparison).toMatchObject({ disputed: false, citationGap: true });
  expect(b.comparison!.profiles[0].checks[1]).toMatchObject({
    missing: ["R2"],
    unknown: ["E999"],
  });
  expect(() =>
    intervention(i, [], { action: "approve", scope: i.scope, version: 0 }),
  ).toThrow();
  const edit = intervention(i, [], {
    action: "revise",
    scope: i.scope,
    version: 0,
    changes: [
      { id: "attempt", grade: "FAIL" },
      { id: "balance", grade: "PASS" },
    ],
  });
  const resolved = currentReview(i, [edit]);
  expect(resolved.approved).toBe(false);
  expect(resolved.blocked).toBe(false);
  expect(
    resolved.rows.find((row) => row.id === "attempt")?.comparison?.disputed,
  ).toBe(true);
});
it("an unsupported debit cannot be approved even with unanimous live votes", async () => {
  const run = await exampleRun();
  for (const call of run.calls.filter((c) => c.key === "I05-E"))
    (call.answer as Judgment).post.grade = "PASS";
  const i = inspection(run, "I05-E");
  expect(currentReview(i, []).onHold).toBe(true);
  expect(() =>
    intervention(i, [], { action: "approve", scope: i.scope, version: 0 }),
  ).toThrow();
  expect(
    currentReview(i, []).rows.find((row) => row.id === "post")?.comparison
      ?.disputed,
  ).toBe(true);
  expect(() =>
    intervention(i, [], {
      scope: i.scope,
      version: 0,
      action: "revise",
      changes: [{ id: "post", grade: "PASS" }],
    }),
  ).toThrow();
});
it("stops on an unknown provider outcome and saves the attempt without retrying", async () => {
  const run = newTraceRun("test");
  const snapshots: number[] = [];
  await runTraces(
    run,
    async () => ({
      unknownOutcome: true,
      attempt: "one",
      model: "test",
      queueMs: 0,
      dispatched: 1,
    }),
    async (r) => {
      snapshots.push(r.calls.length);
    },
  );
  expect(run.stopped).toBeTruthy();
  expect(snapshots).toEqual([0, 1, 1]);
  expect(verifyTraceRun(run)).toBeTruthy();
});
