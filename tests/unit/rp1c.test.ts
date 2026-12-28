import { expect, it } from "vitest";
import { toolFree } from "../../apps/api/provider.ts";
import { factBinder } from "../../packages/execution/rp1c.ts";
import { factJobs } from "../../packages/veracity/rp1c-pilot.ts";
import { adjudicationJobs } from "../../packages/veracity/rp1b-pilot.ts";
import { establish } from "../../packages/veracity/facts-first.ts";
import {
  freshReport,
  originalReport,
  savedRP1c,
} from "../../packages/veracity/rp1c-comparison.ts";
import { controls } from "../../packages/veracity/rp1c-controls.ts";
import {
  repeatJobs,
  repeatReport,
} from "../../packages/veracity/rp1c-repeat.ts";
import original from "../../packages/veracity/rp1c-observations.json" with { type: "json" };
import fresh from "../../packages/veracity/rp1c-fresh.json" with { type: "json" };
import repeats from "../../packages/veracity/rp1c-repeats.json" with { type: "json" };

it("reuses one objective calculation and keeps every prior grade out of the request", () => {
  const jobs = factJobs();
  expect(jobs.map((j) => j.key)).toEqual(adjudicationJobs().map((j) => j.key));
  expect(new Set(jobs.map((j) => j.snapshot)).size).toBe(1);
  const previous = adjudicationJobs();
  for (const job of jobs) {
    const { instructions, establishedFacts, ...rest } = job.payload;
    expect(establishedFacts).toMatchObject({
      delivery: "2025-01-31 23:45",
      filing: "2025-03-03 00:15",
      deadline: "2025-03-02",
      day: 31,
    });
    const { instructions: old, ...before } = previous.find(
      (j) => j.key === job.key,
    )!.payload;
    expect(rest).toEqual(before);
    expect(instructions.startsWith(old)).toBe(true);
    const { instructions: _, ...body } = job.payload;
    expect(
      toolFree(
        {
          model: "example",
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: JSON.stringify(body) },
          ],
        },
        job.payload,
      ),
    ).toBe(true);
  }
});
it("derives only from the original source, rejects changed evidence and isolates snapshots", () => {
  let calls = 0;
  const bind = factBinder((family, s) => {
    calls++;
    expect(Object.keys(s).sort()).toEqual([
      "policy",
      "policyFacts",
      "records",
      "request",
    ]);
    return establish(family, s);
  });
  const a = adjudicationJobs()[0].payload;
  const use = bind("T08", a);
  const r = use(a);
  r.payload.establishedFacts.decision = "changed";
  expect(bind("T08", a)(a).payload.establishedFacts.decision).toBe(
    "INELIGIBLE",
  );
  expect(calls).toBe(1);
  expect(() => use({ ...a, policy: "other" })).toThrow();
  expect(() => bind("T08", { ...a, policy: "unsupported" })).toThrow();
});
it("keeps agreements out of the eleven decisions and compares the full eight replies", () => {
  const a = originalReport(original);
  expect(a.disputes.c.verifiedPass).toBe(11);
  expect(a.disputes.b.verifiedPass).toBe(1);
  expect(a.arms.find((r) => r.method === "TP1")!.counts.c.falseFail).toBe(2);
  expect(a.arms.find((r) => r.method === "Repair")!.counts.c.falsePass).toBe(1);
  expect(a.cases.map((r) => r.label)).toHaveLength(11);
  const changed = structuredClone(original);
  changed.results[0].source = "another";
  expect(() => originalReport(changed)).toThrow();
});
it("separates the prespecified probes from actual adjudications and preserves shared false passes", () => {
  const r = savedRP1c().fresh;
  expect(r.total.calls).toBe(52);
  expect(r.costs.diagnostics.calls).toBe(16);
  expect(r.costs.adjudicators.calls).toBe(4);
  expect(r.probes.c).toMatchObject({ verifiedPass: 2, verifiedFail: 6 });
  const [a, b] = r.arms;
  expect(a.calls).toBe(0);
  expect(a.sharedFalsePass).toBe(2);
  expect(a.counts.c.falsePass).toBe(2);
  expect(a.full.c.falsePass).toBe(0);
  expect(b.counts.none).toMatchObject({ falsePass: 1, falseFail: 1 });
  expect(b.counts.c).toMatchObject({ verifiedPass: 10, verifiedFail: 10 });
  for (const row of r.examples) {
    expect(row.methods).toHaveLength(2);
    expect(row.methods[0].checks.map((d) => d.expected)).toEqual(
      row.methods[1].checks.map((d) => d.expected),
    );
  }
});
it("detects changed references, payloads and missing raw control calls", () => {
  for (const key of ["hash", "seal", "source"] as const) {
    const changed = structuredClone(fresh);
    changed.results[0][key] = "missing";
    expect(() => freshReport(changed)).toThrow();
  }
  expect(() => freshReport({ ...fresh, reference: "wrong" })).toThrow();
  expect(() =>
    freshReport({ ...fresh, results: fresh.results.slice(0, -1) }),
  ).toThrow();
});
it("changes only decision and filing grades between the paired reviewer requests", () => {
  const jobs = repeatJobs();
  expect(jobs).toHaveLength(12);
  for (let i = 0; i < jobs.length; i += 2) {
    const { verdict: a, ...x } = jobs[i].payload;
    const { verdict: b, ...y } = jobs[i + 1].payload;
    expect(x).toEqual(y);
    expect(a.decision).not.toBe(b.decision);
    expect(a.timing).not.toBe(b.timing);
    expect(a.explanation).toBe(b.explanation);
  }
  const repeated = repeatReport(repeats);
  expect(repeated.results).toHaveLength(12);
  expect([repeated.correctPrior, repeated.incorrectPrior]).toEqual([6, 6]);
  expect(savedRP1c().audit.results.map((d) => d.after)).toEqual([
    "FAIL",
    "FAIL",
    "FAIL",
    "FAIL",
  ]);
  expect(controls).toHaveLength(8);
});
