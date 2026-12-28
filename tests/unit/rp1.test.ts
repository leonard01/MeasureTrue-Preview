import { savedRP1 } from "../../packages/veracity/saved-rp1.ts";
import { it, expect } from "vitest";
import { digest } from "../../packages/core/digest.ts";
import {
  reviewInput,
  resolve,
  rpVersion,
  requestKey,
} from "../../packages/execution/rp1.ts";
import { reviewJobs } from "../../packages/veracity/rp1-pilot.ts";
import {
  impact,
  reviewReport,
  type RPStudy,
} from "../../packages/veracity/rp1-comparison.ts";
import { savedComparison } from "../../packages/veracity/saved-comparison.ts";
import { toolFree } from "../../apps/api/provider.ts";

it("freezes 40 verdicts and gives RP1 just one reviewable result and the original evidence", () => {
  const jobs = reviewJobs();
  expect(new Set(jobs.map((j) => j.key)).size).toBe(40);
  const main = savedComparison();
  for (const row of main.rows) {
    const related = jobs.filter((j) => j.id === row.id);
    expect(related).toHaveLength(5);
    for (const { payload, hash, method } of related) {
      const { instructions, verdict, ...e } = payload;
      expect(e).toEqual(row.input.evidence);
      expect(requestKey(payload)).toBe(hash);
      const grades = main.aggregate
        .find((a) => a.arm === method)!
        .details.find((r) => r.id === row.id)!.grades;
      expect(verdict).toEqual(grades);
      const polluted = {
        ...e,
        expected: row.expected,
        sourceId: "private",
        id: row.id,
        audit: row.audit,
        blind: row.blind,
        otherProfiles: main.aggregate,
        reason: row.reason,
        criteria: e.criteria.map((c) => ({
          ...c,
          reference: row.expected[c.id],
        })),
      };
      expect(reviewInput(polluted, { ...grades, leaked: "FAIL" })).toEqual(
        payload,
      );
      const messages = [
        { role: "system", content: instructions },
        { role: "user", content: JSON.stringify({ ...e, verdict }) },
      ];
      expect(toolFree({ model: "fixture", messages }, payload)).toBe(true);
      expect(
        toolFree(
          {
            model: "fixture",
            messages: [...messages, { role: "user", content: row.reason }],
          },
          payload,
        ),
      ).toBe(false);
    }
  }
});
const grade = (g: string, ids = ["E1"]) => ({
  grade: g,
  evidence: ids,
  reason: "Supported by the record",
});
it("keeps original grades and separates a challenge, an abstention and a malformed review", () => {
  const input = reviewJobs().find((j) => j.key === "TP1-T08C")!.payload;
  const raw = {
    findings: {
      decision: grade("PASS"),
      explanation: grade("UNCERTAIN"),
      timing: grade("FAIL", ["invalid"]),
    },
  };
  const result = resolve(input, raw);
  expect(result.decision).toMatchObject({
    before: "FAIL",
    after: "PASS",
    action: "Challenged",
  });
  expect(result.explanation).toMatchObject({
    after: "OPEN",
    action: "Unresolved",
  });
  expect(result.timing).toMatchObject({
    after: "OPEN",
    action: "Missing review",
  });
  expect(input.verdict.decision).toBe("FAIL");
  expect(
    resolve(input, { findings: { extra: grade("PASS") } }).decision.after,
  ).toBe("OPEN");
  expect(resolve(input, null).timing.vote).toBe("MISSING");
});
it("distinguishes new errors from bad fills, corrections, losses and unresolved references", () => {
  expect(impact("PASS", "FAIL", "PASS")).toBe("New error");
  expect(impact("FAIL", "PASS", "FAIL")).toBe("New error");
  expect(impact("OPEN", "PASS", "FAIL")).toBe("Filled incorrectly");
  expect(impact("OPEN", "FAIL", "FAIL")).toBe("Filled correctly");
  expect(impact("FAIL", "PASS", "PASS")).toBe("Corrected");
  expect(impact("FAIL", "FAIL", "PASS")).toBe("Missed");
  expect(impact("FAIL", "OPEN", "PASS")).toBe("Lost coverage");
  expect(impact("PASS", "FAIL", "UNCERTAIN")).toBe("Disputed");
});
function simulated(): RPStudy {
  return {
    version: rpVersion,
    protocol: "synthetic",
    wallMs: 0,
    results: reviewJobs().map((j) => {
      const answer = {
        findings: Object.fromEntries(
          j.payload.criteria.map((c) => [c.id, grade("PASS")]),
        ),
      };
      return {
        key: j.key,
        source: j.source,
        hash: j.hash,
        answer,
        pair: digest(resolve(j.payload, answer)),
        metric: { failed: false, tokens: 1, elapsedMs: 10, queueMs: 1 },
      };
    }),
  };
}
it("detects regressions even when the same reviewer fixes all four TP1a errors", () => {
  const fixture = simulated();
  const report = reviewReport(fixture);
  const tp = report.arms.find((a) => a.method === "TP1")!;
  expect(tp.actions).toMatchObject({
    corrected: 4,
    regressions: 4,
    challengedErrors: 4,
  });
  expect(tp.counts).toMatchObject({ disputed: 1, falsePass: 4, falseFail: 0 });
  expect(tp.full.falsePass).toBe(4);
  expect(tp.review.calls).toBe(8);
  const baseline = report.arms.find((a) => a.method === "Repair")!;
  expect(baseline.actions).toMatchObject({
    filled: 7,
    wrongFills: 4,
    regressions: 0,
  });
  expect(baseline.counts.open).toBe(0);
  expect(baseline.base.counts.open).toBe(11);
});
it("refuses incomplete comparisons or changed evidence, verdicts or reviewer output", () => {
  for (const key of ["source", "hash", "pair", "key"] as const) {
    const fixture = simulated();
    fixture.results[0][key] = "changed";
    expect(() => reviewReport(fixture)).toThrow();
  }
  const missing = simulated();
  missing.results.pop();
  expect(() => reviewReport(missing)).toThrow();
});
it("replays all 40 saved reviews and separates whole-reply errors from check errors", () => {
  const { arms, distinctRequests } = savedRP1();
  expect(distinctRequests).toBe(18);
  expect(arms).toHaveLength(5);
  for (const arm of arms) {
    expect(arm.review).toMatchObject({ calls: 8, failures: 0 });
    expect(arm.counts).toMatchObject({ open: 0, disputed: 1 });
    expect(arm.full.disputed).toBe(1);
    if (arm.method === "TP1") {
      expect(arm.actions).toMatchObject({
        priorErrors: 4,
        corrected: 2,
        missed: 2,
        regressions: 3,
      });
      expect(arm.counts.falseFail).toBe(5);
      expect(arm.full.falseFail).toBe(1);
    } else if (arm.method === "Repair") {
      expect(arm.actions).toMatchObject({
        filled: 10,
        wrongFills: 1,
        regressions: 0,
      });
      expect(arm.full.falsePass).toBe(1);
    } else {
      expect(arm.actions.regressions).toBe(2);
      expect(arm.counts.falseFail).toBe(2);
      expect(arm.full.falseFail + arm.full.falsePass).toBe(0);
    }
  }
});
