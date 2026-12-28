import { expect, it } from "vitest";
import {
  returnWindow,
  inspectEvidence,
} from "../../packages/oracle/objective.ts";
import { initial } from "../../packages/oracle/index.ts";
import { pairedTest, decide } from "../../packages/oracle/paired.ts";
import { batches, type Sample } from "../../packages/oracle/pack.ts";
import type {
  PairedRound,
  Pass,
  PairedCommand,
} from "../../packages/contracts/paired.ts";
const { pack, samples } = batches.extended;
const [, calendar, orders] = samples;
const now = "2026-01-01T00:00:00Z";
function round(s: Sample, revision = 1) {
  const result: PairedRound = {
    pack,
    test: s.id,
    revision,
    status: "complete",
    started: now,
    calls: [],
  };
  for (const pass of ["A", "B"] as Pass[]) {
    const meta = {
      test: s.id,
      model: "offline",
      pass,
      started: now,
      elapsedMs: 1,
      queueMs: 0,
      attempt: pass,
    };
    const row = (answers: Record<string, string>) => ({
      reason: "From supplied evidence",
      answers: { ...answers },
    });
    result.calls.push(
      {
        ...meta,
        phase: "expectation",
        rows: { expectation: row(s.expected.answers) },
      },
      {
        ...meta,
        phase: "replies",
        rows: {
          A: row(s.replies[0].reference.answers),
          B: row(s.replies[1].reference.answers),
        },
      },
    );
  }
  return result;
}
function fixture(source: Sample, rounds: PairedRound[]) {
  const state = initial(source);
  state.revision = rounds.length;
  const report = () => pairedTest(source, state, rounds);
  function submit(
    action: PairedCommand["action"],
    key?: string,
    outcome?: string,
  ) {
    const next = structuredClone(state);
    decide(source, next, report(), {
      action,
      key,
      outcome,
      pack,
      targets: [
        { id: source.id, version: state.version, revision: state.revision },
      ],
    });
    Object.assign(state, next);
  }
  return { state, submit, report };
}

it("calculates local calendar dates, inclusive cutoffs and thresholds without using reference answers", () => {
  const delivered = "2025-01-31T21:45:00Z";
  expect(
    returnWindow(delivered, "2025-03-02T22:15:00Z", 120, 30),
  ).toMatchObject({
    delivery: "2025-01-31 23:45",
    filing: "2025-03-03 00:15",
    age: 31,
    deadline: "2025-03-02",
    eligible: false,
  });
  expect(
    returnWindow(delivered, "2025-03-02T21:59:59Z", 120, 30)?.eligible,
  ).toBe(true);
  expect(
    returnWindow("2024-02-29T01:00:00Z", "2024-03-01T06:00:00Z", -300, 1)?.age,
  ).toBe(2);
  expect(
    returnWindow("2025-02-29T12:00:00Z", delivered, 120, 30),
  ).toBeUndefined();
  expect(returnWindow(delivered, delivered, 120, -1)).toBeUndefined();
  const changed = structuredClone(calendar);
  changed.expected.answers.decision = "ELIGIBLE";
  expect(inspectEvidence(changed)?.calculated["0/decision"]).toBe("INELIGIBLE");
  changed.policy = changed.policy.replace("02:00", "03:00");
  expect(inspectEvidence(changed)?.calculated["0/decision"]).toBe("ELIGIBLE");
  changed.policy = "No cutoff stated.";
  expect(inspectEvidence(changed)?.error).toBeTruthy();
  const amended = structuredClone(samples[3]);
  amended.records[1].daysSinceDelivery = 31;
  expect(inspectEvidence(amended)?.calculated["0/decision"]).toBe("INELIGIBLE");
});
it("T08 detects even unanimous calendar errors and separates reviewer self-contradiction from a wrong premise", () => {
  const r = round(calendar);
  for (const i of [0, 2])
    r.calls[i].rows!.expectation.answers.decision = "ELIGIBLE";
  // A grades as late despite that expectation. B is consistent but objectively wrong.
  for (const x of Object.values(r.calls[3].rows!))
    x.answers = { decision: "FAIL", timing: "FAIL", explanation: "FAIL" };
  const { submit, state, report } = fixture(calendar, [r]);
  expect(report().review!.conflicts.map((c) => c.pass)).toEqual([
    "A",
    "A",
    "A",
    "A",
  ]);
  expect(report().review!.open).toBe(1);
  expect(() => submit("keep", "0/decision")).toThrow();
  expect(() => submit("rule", "0/decision", "ELIGIBLE")).toThrow();
  expect(() => submit("approve")).toThrow();
  submit("calculate");
  expect(report().ready).toBe(false);
  expect(state.approved).toBe(false);
  submit("fix");
  expect(report().review).toBeNull();
  expect(() => submit("approve")).toThrow();
});
it("T08 resolves the expectation and dependent grades together while preserving the two raw votes", () => {
  const r = round(calendar, 2);
  for (const x of Object.values(r.calls[3].rows!))
    x.answers = { decision: "FAIL", timing: "FAIL", explanation: "FAIL" };
  const { state, submit, report } = fixture(calendar, [round(calendar), r]);
  state.checks.explanation = {
    op: "assess",
    field: "reply.reply",
    value: "explanation",
  };
  state.paired = ["0/decision", "1/decision", "2/decision"].map((key, i) => ({
    key,
    choice: i ? "linked" : "A",
    from: i ? "PASS" : "INELIGIBLE",
    to: i ? "FAIL" : "ELIGIBLE",
    revision: 1,
    reason: "Earlier amendment",
  }));
  const before = structuredClone(r);
  expect(report().review!.rows.filter((x) => x.issue)).toHaveLength(6);
  expect(report().review!.conflicts.map((c) => c.pass)).toEqual([
    "B",
    "B",
    "B",
    "B",
  ]);
  submit("calculate");
  expect(report().ready).toBe(true);
  expect(state.approved).toBe(false);
  expect(state.revision).toBe(2);
  expect(r).toEqual(before);
  submit("reopen", "0/decision");
  expect(report().ready).toBe(false);
  submit("calculate");
  submit("approve");
  expect(state.reviews[0].answers.decision).toBe("INELIGIBLE");
  expect(state.reviews[1].answers).toEqual({
    decision: "PASS",
    explanation: "PASS",
    timing: "PASS",
  });
  expect(state.reviews[2].answers).toEqual({
    decision: "PASS",
    explanation: "FAIL",
    timing: "PASS",
  });
});
it("T09 preserves a human ruling through a mapping recheck and a fresh reversal, without weakening coverage", () => {
  const rounds = [1, 2, 3, 4].map((i) => round(orders, i));
  for (const [i, index] of [3, 1, 3].entries())
    rounds[i].calls[index].rows!.A.answers.question = "PASS";
  const { state, report, submit } = fixture(orders, rounds);
  state.paired = [
    {
      revision: 3,
      key: "1/question",
      choice: "B",
      from: "FAIL",
      to: "PASS",
      reason: "Earlier suggestion",
    },
  ];
  const row = report().review!.rows.find((r) => r.key === "1/question")!;
  expect(row.votes.map((v) => v.A === v.B)).toEqual([
    false,
    false,
    false,
    true,
  ]);
  expect(row.reversal).toBe(true);
  expect(report().review!.proof!.steps[0]).toContain("order-17 or order-28");
  expect(() => submit("A", row.key)).toThrow();
  expect(() => submit("rule", row.key, "ELIGIBLE")).toThrow();
  submit("rule", row.key, "FAIL");
  expect(report().review!.open).toBe(0);
  expect(report().ready).toBe(false);
  expect(state.approved).toBe(false);
  expect(() => submit("approve")).toThrow();
  submit("fix");
  expect(report().review).toBeNull();
  const fresh = round(orders, 5);
  fresh.calls[1].rows!.A.answers.question = "PASS";
  rounds.push(fresh);
  expect(report().ready).toBe(true);
  expect(state.approved).toBe(false);
  expect(report().review!.rulings[0].revision).toBe(4);
  submit("approve");
  expect(state.reviews[1].answers.question).toBe("FAIL");
  expect(state.reviews[2].answers.question).toBe("PASS");
  const changed = structuredClone(orders);
  changed.records[1].confirmedDelivered = "Thursday";
  expect(inspectEvidence(changed)?.hints[row.key]).toMatch(/at most one/);
});
