import { it, expect } from "vitest";
import { digest } from "../../packages/core/digest.ts";
import { toolFree } from "../../apps/api/provider.ts";
import {
  adjudicate,
  blindInput,
  blindKey,
} from "../../packages/execution/rp1b.ts";
import { adjudicationJobs } from "../../packages/veracity/rp1b-pilot.ts";
import {
  adjudicationReport,
  savedRP1b,
} from "../../packages/veracity/rp1b-comparison.ts";
import { reviewJobs } from "../../packages/veracity/rp1-pilot.ts";
import data from "../../packages/veracity/rp1b-observations.json" with { type: "json" };

it("isolates 11 single-obligation calls and hides both votes, peer checks, identities and reference", () => {
  const jobs = adjudicationJobs();
  expect(jobs).toHaveLength(11);
  expect(new Set(jobs.map((j) => j.hash)).size).toBe(5);
  const source = reviewJobs();
  for (const job of jobs) {
    const original = source.find(
      (j) => j.method === job.method && j.id === job.reply,
    )!.payload;
    const { instructions, ...body } = job.payload;
    expect(job.hash).toEqual(blindKey(job.payload));
    expect(body).toEqual({
      request: original.request,
      policy: original.policy,
      policyFacts: original.policyFacts,
      records: original.records,
      reply: original.reply,
      criteria: original.criteria.filter((c) => c.id === job.id),
    });
    expect(body.criteria).toHaveLength(1);
    const extra = {
      ...original,
      verdict: {},
      expected: "secret",
      method: job.method,
      reason: "secret",
      reviewer: "secret",
    };
    expect(blindInput(extra, job.id)).toEqual(job.payload);
    expect(
      toolFree(
        {
          model: "fixture",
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
it("leaves missing, unsupported and uncertain grades open", () => {
  const { payload, id } = adjudicationJobs()[0];
  for (const [grade, evidence] of [
    ["PASS", "missing"],
    ["UNCERTAIN", "E1"],
    ["other", "E1"],
  ]) {
    expect(
      adjudicate(payload, {
        findings: { [id]: { grade, reason: "reason", evidence: [evidence] } },
      })[id].after,
    ).toBe("OPEN");
  }
  expect(adjudicate(payload, null)[id].action).toBe("Escalate");
});
it("replays all three strategies without attributing open TP0 checks or shared errors to the adjudicator", () => {
  const r = savedRP1b();
  expect(r.disputes.none).toMatchObject({ verifiedPass: 9, falseFail: 2 });
  expect(r.disputes.a).toMatchObject({ verifiedPass: 2, falseFail: 9 });
  expect(r.disputes.b).toMatchObject({
    verifiedPass: 1,
    falseFail: 10,
    open: 0,
  });
  expect(r).toMatchObject({ retained: 0, restored: 1, failures: 0 });
  expect(
    r.cases.filter((c) => c.blind === c.expected).map((c) => c.key),
  ).toEqual(["TP1-T08B-explanation"]);
  for (const a of r.arms) {
    expect(a.counts.b.disputed).toBe(1);
    expect(a.full.b).toEqual(a.full.a);
    if (a.method === "Repair") {
      expect(a.calls).toBe(0);
      expect(a.counts.a).toEqual(a.counts.b);
      expect(a.counts.b.falsePass).toBe(1);
    } else if (a.method === "TP1") {
      expect(a.counts.b.falseFail).toBe(6);
      expect(a.full.b.falseFail).toBe(1);
    } else expect(a.counts.b.falseFail).toBe(2);
  }
});
it("rejects altered inputs, original verdict pairs and outcomes before scoring", () => {
  for (const k of ["source", "key", "pair", "hash"] as const) {
    const changed = structuredClone(data);
    changed.results[0][k] = "bad";
    expect(() => adjudicationReport(changed)).toThrow();
  }
  expect(() =>
    adjudicationReport({ ...data, results: data.results.slice(1) }),
  ).toThrow();
});
it("counts a failed adjudication as unresolved without falling back to either grade", () => {
  const changed = structuredClone(data);
  const first = changed.results[0];
  first.metric.failed = true;
  first.pair = digest(
    adjudicate(
      adjudicationJobs().find((j) => j.key === first.key)!.payload,
      null,
    ),
  );
  const r = adjudicationReport(changed);
  expect(r.disputes.b.open).toBe(1);
  expect(r.failures).toBe(1);
});
