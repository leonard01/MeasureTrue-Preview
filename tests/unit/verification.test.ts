import { it, expect } from "vitest";
import {
  measure,
  resources,
  scopeOf,
  type JudgmentRow,
} from "../../packages/reporting/verification.ts";
import { initial, apply } from "../../packages/oracle/index.ts";
import {
  study,
  exportStudy,
  t06,
  inspectStudy,
  type StudyCommand,
} from "../../packages/reporting/checkers.ts";
import { snapshot, definitions } from "../../packages/execution/replay.ts";
const ten: JudgmentRow[] = Array.from({ length: 10 }, (_, i) => ({
  reply: "A",
  revision: "1",
  evidence: "frozen",
  id: String(i),
  round: "1",
  criterion: "Check",
  referenceSource: "Human",
  assessor: "Test",
  planned: true,
  grade: "PASS",
  reference: "PASS",
}));
it("separates planned, covered, comparable and correct duties across rounds", () => {
  const other = ten.slice(1);
  const gap = measure([
    ...other,
    { ...ten[0], grade: undefined, planned: false },
  ]);
  expect([gap.planned, gap.coverage, gap.accuracy]).toEqual([
    9,
    { n: 9, d: 10, percent: 90 },
    { n: 9, d: 9, percent: 100 },
  ]);
  expect(gap.falsePass.percent).toBeNull();
  const dispute = measure([...other, { ...ten[0], reference: "OPEN" }]);
  expect([
    dispute.coverage.n,
    dispute.scorable.n,
    dispute.accuracy.n,
    dispute.verified,
  ]).toEqual([10, 9, 9, false]);
  const wrong = measure([...other, { ...ten[0], grade: "FAIL" }]);
  expect([wrong.coverage.n, wrong.falseFail.n, wrong.accuracy.n]).toEqual([
    10, 1, 9,
  ]);
  expect(measure([...ten, ten[0]]).applicable).toBe(10);
  expect(() => measure([...ten, { ...ten[0], grade: "FAIL" }])).toThrow(
    /Conflicting/,
  );
  expect(
    measure([...ten, { ...ten[0], round: "2", grade: "FAIL" }]).accuracy,
  ).toEqual({ n: 10, d: 11, percent: 90.9 });
  expect(scopeOf(other)).not.toEqual(scopeOf(ten));
  expect(measure([{ ...ten[0], evidence: "" }]).coverage.n).toBe(0);
  expect(
    measure([
      ...other,
      { ...ten[0], applicability: "excluded", basis: "Outside scope" },
    ]).verified,
  ).toBe(true);
  for (const applicability of ["excluded", "unknown"] as const)
    expect(measure([...other, { ...ten[0], applicability }]).verified).toBe(
      false,
    );
  expect(measure([]).accuracy.percent).toBeNull();
});
it("counts shared stages once and preserves unavailable usage", () => {
  const w = {
    id: "a",
    stage: "test",
    elapsedMs: 4,
    calls: 1,
    cost: null,
    tokens: null,
    queueMs: 0,
    humanReviews: 0,
  };
  expect(resources([w, w])).toMatchObject({
    calls: 1,
    tokens: null,
    cost: null,
    stageMs: 4,
  });
  expect(resources([])).toMatchObject({ calls: 0, tokens: 0, cost: 0 });
});
it("runs six frozen replies from the start and keeps text signals separate from human meaning", () => {
  let s = initial(t06);
  for (const [item, ref] of [
    t06.expected,
    ...t06.replies.map((r) => r.reference),
  ].entries()) {
    s = apply(t06, s, {
      action: "judge",
      item,
      answers: ref.answers,
      note: "Check by hand",
      version: s.version,
      evidence: t06.records.map((r) => r.id),
    });
    s = apply(t06, s, { action: "confirm", item, version: s.version });
  }
  s = apply(t06, s, { action: "fix", version: s.version });
  s = apply(t06, s, {
    action: "approve",
    note: "Approve test",
    version: s.version,
  });
  const parent = definitions(t06, s, snapshot(t06, s))[0].id;
  const cmd: StudyCommand = {
    parent,
    source: "fixture",
    dispute: 0,
    require: "YOU CAN RETURN",
    forbid: "denied, ineligible",
    messages: ["FAIL", "PASS", "PASS", "PASS", "UNCERTAIN", "PASS"],
  };
  const old = structuredClone(s);
  const run = study(s, cmd);
  expect(s).toEqual(old);
  const [a, b, c] = run.arms;
  expect(a.replyScores).toMatchObject({
    correct: 4,
    scored: 5,
    falsePass: 1,
    falseFail: 0,
    unresolved: 1,
  });
  expect(b.replyScores).toMatchObject({
    correct: 3,
    scored: 5,
    falsePass: 0,
    falseFail: 2,
  });
  expect(c.replyScores).toMatchObject({ correct: 5, scored: 5 });
  expect([
    a.measured.planned,
    b.measured.planned,
    b.measured.coverage.n,
    b.measured.applicable,
    c.measured.coverage.n,
  ]).toEqual([6, 12, 6, 24, 11]);
  expect(b.replies.map((r) => r.outcome)).toEqual([
    "Match",
    "Match",
    "False fail",
    "False fail",
    "Unscored",
    "Match",
  ]);
  expect(b.scope).toBe(a.scope);
  expect(c.measured.gaps.filter((g) => g.id === "policy")).toHaveLength(6);
  expect(b.rows.filter((r) => r.reply === "Reply E" && r.grade)).toHaveLength(
    1,
  );
  for (const arm of run.arms) {
    expect(arm.replies.every((r) => r.trace[0].step === 1)).toBe(true);
    expect(arm.usage).toMatchObject({ calls: 0, cost: 0, tokens: 0 });
  }
  const changed = study(s, { ...cmd, dispute: 2 });
  expect(changed.arms[0].replyScores.scored).toBe(4);
  expect(changed.arms[0].scope).not.toBe(a.scope);
  expect(study(s, { ...cmd, forbid: "" }).arms[1].replyScores.correct).toBe(5);
  expect(JSON.stringify(exportStudy(run))).not.toMatch(
    /customer-201|YOU CAN RETURN|order-001|Check by hand/,
  );
  expect(() => study(s, { ...cmd, parent: "0".repeat(64) })).toThrow(/Reload/);
  expect(() => study(s, { ...cmd, require: "", forbid: "" })).toThrow(/phrase/);
  const saved = inspectStudy(JSON.parse(JSON.stringify(run)));
  saved.arms[0].replyScores.correct++;
  expect(() => inspectStudy(saved)).toThrow(/Changed/);
});
