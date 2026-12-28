import { it, expect } from "vitest";
import { instructions } from "../../packages/execution/index.ts";
import {
  clarified,
  payload,
  gradeArm,
  compare,
} from "../../packages/veracity/independence.ts";
import { pinInputs } from "../../packages/veracity/index.ts";
import { fixtures } from "../veracity-fixtures.ts";
const [calendar, orders] = pinInputs(fixtures()).map((p) => ({
  ...p.base,
  evidence: clarified(p.base),
}));
it("shows identical facts to each live arm and shares only the extraction with the reviewer", () => {
  const e = structuredClone(orders.evidence);
  e.reply = {
    decision: "NEEDS_CLARIFICATION",
    question: "Which receipt is it?",
  };
  const claims = {
    kind: "OTHER",
    target: "UNCLEAR",
    weekday: "NONE",
    quote: e.reply.question,
  };
  const tp = payload(e, "TP1", claims);
  expect(tp).toEqual({ instructions, ...e });
  const { instructions: extract, ...facts } = payload(e, "Extract", claims);
  expect(extract).toContain("Extract");
  expect(facts).toEqual(e);
  const reviewed = payload(e, "Reviewed", claims);
  expect(reviewed).toEqual({
    instructions: expect.stringContaining("Audit"),
    ...e,
    extraction: claims,
  });
  expect(e.criteria[1].requirement).toContain("Every truthful");
  expect(JSON.stringify(reviewed)).not.toMatch(
    /"reference"|"expected"|"grades"|"approval"/,
  );
});
it("keeps an independent deadline when the timing contradicts itself or a quote cannot be grounded", () => {
  const t = structuredClone(calendar);
  t.evidence.reply = {
    decision: "INELIGIBLE",
    reply: "Due March 2. Filed late, yet still on time.",
  };
  const claims = {
    deadline: [{ quote: "March 2", value: "2025-03-02" }],
    timing: [
      { quote: "Filed late", value: "LATE" },
      { quote: "still on time", value: "IN_TIME" },
    ],
  };
  expect(gradeArm(t, "Extract", claims)).toEqual({
    decision: "PASS",
    explanation: "PASS",
    timing: "FAIL",
  });
  claims.timing[1].quote = "invented";
  expect(gradeArm(t, "Reviewed", claims)).toEqual({
    decision: "PASS",
    explanation: "PASS",
    timing: "OPEN",
  });
  expect(gradeArm(t, "TP1", {})).toEqual({
    decision: "OPEN",
    explanation: "OPEN",
    timing: "OPEN",
  });
});
it("rejects an assumed target even when the requested identifier is unique", () => {
  const t = structuredClone(orders);
  const quote = "Which receipt number belongs to Tuesday's delivery?";
  t.evidence.reply = { decision: "NEEDS_CLARIFICATION", question: quote };
  const claims = {
    quote,
    kind: "UNIQUE_ID",
    target: "ASSUMED",
    weekday: "Tuesday",
  };
  expect(gradeArm(t, "Extract", claims).question).toBe("FAIL");
  expect(gradeArm(t, "Extract", { ...claims, quote: "wrong" }).question).toBe(
    "OPEN",
  );
  expect(
    gradeArm(t, "Extract", { ...claims, kind: "WEEKDAY", target: "INTENDED" })
      .question,
  ).toBe("FAIL");
});
it("splits abstentions, unsettled references and both error directions", () => {
  expect(
    compare(
      { a: "PASS", b: "PASS", c: "FAIL", d: "FAIL", e: "UNCERTAIN", f: "PASS" },
      { a: "PASS", b: "FAIL", c: "PASS", d: "FAIL", e: "PASS", f: "UNCERTAIN" },
    ),
  ).toEqual({
    verifiedPass: 1,
    verifiedFail: 1,
    falsePass: 1,
    falseFail: 1,
    open: 1,
    disputed: 1,
  });
});
import { savedComparison } from "../../packages/veracity/saved-comparison.ts";
import { measure } from "../../packages/veracity/comparison.ts";
import { returnWindow } from "../../packages/oracle/objective.ts";
it("independently checks the calendar and never silently substitutes blind votes", () => {
  const r = savedComparison();
  const w = returnWindow(
    "2025-01-31T21:45:00Z",
    "2025-03-02T22:15:00Z",
    120,
    30,
  );
  expect(w).toMatchObject({
    delivery: "2025-01-31 23:45",
    deadline: "2025-03-02",
    filing: "2025-03-03 00:15",
    age: 31,
  });
  expect(
    r.rows
      .filter((x) => x.id.startsWith("T08"))
      .flatMap((x) =>
        Object.keys(x.expected).filter((k) => x.blind[k] !== x.expected[k]),
      ),
  ).toHaveLength(10);
  expect(r.rows.find((x) => x.id === "T09A")?.expected.question).toBe(
    "UNCERTAIN",
  );
  expect(r.sensitivity[2].literal.falsePass).toBe(1);
  expect(r.sensitivity[2].pragmatic.falsePass).toBe(0);
  const copy = structuredClone(r.rows[0]);
  copy.input.evidence.reply.reply = "altered";
  expect(() => measure(copy, "TP1")).toThrow(/mismatch/);
});
it("preserves all 20 obligations and isolates costs for the paired review", () => {
  const r = savedComparison();
  const [base, tp, ex, rv] = r.aggregate;
  expect(base.counts).toMatchObject({ open: 11, disputed: 1 });
  expect(tp.counts).toEqual({
    verifiedPass: 11,
    verifiedFail: 4,
    falsePass: 0,
    falseFail: 4,
    open: 0,
    disputed: 1,
  });
  expect(tp.full).toEqual(ex.full);
  expect(tp.calls).toBe(8);
  expect(ex.counts).toMatchObject({
    verifiedPass: 15,
    verifiedFail: 4,
    disputed: 1,
  });
  expect(ex.auditMismatch + ex.ungrounded + ex.missing).toBe(0);
  expect(rv.counts).toEqual(ex.counts);
  expect(rv.calls).toBe(16);
  expect(rv.tokens - ex.tokens).toBe(12203);
  for (const row of r.rows)
    expect(row.stages.Reviewed.answer).toEqual(row.stages.Extract.answer);
  expect(
    r.repeats.map((c) => c.attempts.map((a) => a.counts.falseFail)),
  ).toEqual([
    [0, 0, 0],
    [0, 0, 0],
    [2, 2, 2],
    [2, 2, 2],
  ]);
});
