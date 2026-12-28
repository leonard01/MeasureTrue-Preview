import { it, expect } from "vitest";
import { digest } from "../../packages/core/digest.ts";
import { toolFree } from "../../apps/api/provider.ts";
import { createFullReview, adjudicate } from "../../packages/execution/rp1d.ts";
import { fullReviewJobs } from "../../packages/veracity/rp1d-pilot.ts";
import { factJobs } from "../../packages/veracity/rp1c-pilot.ts";
import { establish } from "../../packages/veracity/facts-first.ts";
import {
  fullReport,
  savedRP1d,
  strategies,
} from "../../packages/veracity/rp1d-comparison.ts";
import study from "../../packages/veracity/rp1d-observations.json" with { type: "json" };

it("schedules every obligation without consulting tester decisions or reference grades", () => {
  const jobs = fullReviewJobs();
  expect(jobs.length).toBe(40);
  expect(new Set(jobs.map((j) => j.reply)).size).toBe(16);
  expect(new Set(jobs.map((j) => j.snapshot)).size).toBe(10);
  expect(jobs.some((j) => j.key === "T09A-question")).toBe(true);
  for (const { payload } of jobs) {
    const { instructions, ...body } = payload;
    expect(Object.keys(body).sort()).toEqual([
      "criteria",
      "establishedFacts",
      "policy",
      "policyFacts",
      "records",
      "reply",
      "request",
    ]);
    expect(payload.criteria).toHaveLength(1);
    expect(
      toolFree(
        {
          model: "fixture",
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: JSON.stringify(body) },
          ],
        },
        payload,
      ),
    ).toBe(true);
  }
  for (const old of factJobs()) {
    const job = jobs.find((j) => j.reply === old.reply && j.id === old.id);
    expect(job?.payload).toEqual(old.payload);
  }
});
it("isolates facts before reading responses and ignores injected judgments", () => {
  const input = fullReviewJobs()[0].payload;
  const order: string[] = [];
  const review = createFullReview((family, s) => {
    order.push("facts");
    expect(Object.keys(s).sort()).toEqual([
      "policy",
      "policyFacts",
      "records",
      "request",
    ]);
    return establish(family, s);
  });
  const dirty = {
    ...input,
    verdict: { decision: "FAIL" },
    expected: "FAIL",
    reviewer: "FAIL",
    method: "TP1",
    criteria: input.criteria.map((c) => ({ ...c, expected: "FAIL" })),
  };
  const [result] = review("T08", dirty, () => {
    order.push("reply");
    return input.reply;
  });
  expect(order).toEqual(["facts", "reply"]);
  expect(result.payload).toEqual(input);
});
it("joins one saved blind assessment with each complete tester history and preserves earlier grades", () => {
  const r = savedRP1d();
  const arms = r.arms.filter((a) => a.matched);
  expect(arms.map((a) => a.method)).toEqual(["TP1", "FactsFirst"]);
  expect(r.metrics).toMatchObject({
    calls: 40,
    failures: 0,
    unmetered: 0,
    tokens: 44607,
  });
  expect(
    r.arms.filter((a) => !a.matched).every((a) => a.replies.length === 8),
  ).toBe(true);
  const totals = arms.map((a) =>
    strategies.map((k) => a.counts[k].verifiedPass + a.counts[k].verifiedFail),
  );
  expect(totals).toEqual([
    [33, 32, 31, 35, 38],
    [37, 37, 37, 39, 38],
  ]);
  for (const a of arms) {
    expect(a.counts.d).toMatchObject({
      disputed: 1,
      falseFail: 1,
      falsePass: 0,
      open: 0,
    });
    expect(a.full.d).toMatchObject({ disputed: 1, falseFail: 0, falsePass: 0 });
    expect(a.newVsC).toBe(1);
    expect(a.exactDecisionReplay).toMatchObject({
      falseFail: 0,
      falsePass: 0,
      verifiedFail: 14,
      verifiedPass: 25,
    });
  }
  expect(arms.map((a) => strategies.map((k) => a.costs[k].calls))).toEqual([
    [0, 16, 21, 21, 40],
    [0, 16, 20, 20, 40],
  ]);
});
it("recovers the four shared mistakes while exposing the new field-level regression", () => {
  const tp = savedRP1d().arms.find((a) => a.method === "TP1")!;
  expect(tp.sharedErrors).toBe(4);
  expect(tp.recovered).toBe(4);
  const shared = tp.replies.flatMap((r) =>
    r.checks.filter((c) => c.shared).map((c) => [r.id, c.id, c.d]),
  );
  expect(shared).toEqual([
    ["T08C", "decision", "PASS"],
    ["T08C", "explanation", "PASS"],
    ["F2", "decision", "FAIL"],
    ["F2", "timing", "FAIL"],
  ]);
  const f3 = tp.replies.find((r) => r.id === "F3")!;
  expect(f3.checks[0]).toMatchObject({
    expected: "PASS",
    c: "PASS",
    d: "FAIL",
    relativeToC: "New error",
  });
  expect(f3.d).toBe(f3.expected);
});
it("rejects changed inputs, findings or missing calls and leaves an unavailable finding open", () => {
  for (const k of ["key", "hash", "source", "pair"] as const) {
    const data = structuredClone(study);
    data.results[0][k] = "bad";
    expect(() => fullReport(data)).toThrow();
  }
  expect(() =>
    fullReport({ ...study, results: study.results.slice(1) }),
  ).toThrow();
  expect(() => fullReport({ ...study, protocol: "other" })).toThrow();
  const data = structuredClone(study);
  const first = data.results[0];
  first.metric.failed = true;
  first.pair = digest(adjudicate(fullReviewJobs()[0].payload, null));
  expect(fullReport(data).arms[1].counts.d.open).toBe(1);
});
