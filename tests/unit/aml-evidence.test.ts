import { it, expect } from "vitest";
import { amlProjection } from "../../packages/projects/aml.ts";
import { amlPlan } from "../../packages/oracle/aml.ts";
import {
  amlRequirements,
  amlEvidence,
} from "../../packages/oracle/aml-evidence.ts";
import {
  freshRecheck,
  runRecheck,
  matchesPlan,
  parseRecheck,
  recheckScope,
} from "../../packages/oracle/reverify.ts";
import { oracleResponse } from "../../packages/oracle/response-validation.ts";
import { amlResults } from "../../packages/reporting/aml.ts";

const shared = amlPlan("shared"),
  legacy = amlPlan("legacy");
const { plan } = shared;
const c = shared.contexts.find((x) => x.key === "parallel")!;
const job = plan.jobs.find((j) => j.stage === "execution" && j.key === c.key)!;
const vote = (grade: "PASS" | "FAIL", ...citations: string[]) => ({
  grade,
  citations,
  reason: "Fixture",
});
const raw = {
  considered: c.evidence,
  D1: vote("PASS", "R2", "Response"),
  D2: vote("FAIL", "E3", "W1"),
  D3: vote("PASS", "R2", "E1", "E5", "E6"),
  D4: vote("FAIL", "E6"),
};
const output = parseRecheck(raw, job)!;
it("keeps the legacy protocol separate, including blind passes and unchanged policy input", () => {
  expect(plan.protocol).not.toEqual(legacy.plan.protocol);
  expect(plan.jobs.filter((j) => j.stage !== "execution")).toEqual(
    legacy.plan.jobs.filter((j) => j.stage !== "execution"),
  );
  expect(plan.jobs.filter((j) => j.stage === "execution")).toHaveLength(28);
  expect(job.input.text).toEqual(JSON.stringify(c.view));
  expect(
    parseRecheck(
      raw,
      legacy.plan.jobs.find((j) => j.stage === "execution")!,
    ),
  ).toBeUndefined();
  expect(parseRecheck({ ...raw, considered: undefined }, job)).toBeUndefined();
  const reading = oracleResponse(recheckScope(job, plan), raw, (x) =>
    parseRecheck(x, job),
  );
  expect(reading.audit.faults).toEqual([]);
  expect(amlEvidence(c, output).checks.every((r) => !r.issues.length)).toBe(
    true,
  );
});
it("separates the shared declaration from duty support without borrowing or repairing missing citations", () => {
  const absent = { votes: output.votes };
  expect(amlEvidence(c, absent).complete).toBe(false);
  for (const considered of [
    c.evidence.slice(1),
    [...c.evidence, "E99"],
    [...c.evidence, "Response"],
  ]) {
    const x = amlEvidence(c, { ...output, considered });
    expect(x.complete).toBe(false);
    expect(x.checks.every((v) => v.citationGap)).toBe(true);
  }
  const check = (d2: string[]) =>
    amlEvidence(c, parseRecheck({ ...raw, D2: vote("FAIL", ...d2) }, job)!);
  for (const refs of [
    ["W1"],
    ["E3"],
    ["E3", "W1", "W1"],
    ["E3", "W1", "E999"],
  ]) {
    const x = check(refs);
    expect(x.complete).toBe(true);
    expect(x.checks.map((r) => r.citationGap)).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(x.checks[3].blocked).toBe(true);
  }
  const sparse = parseRecheck({ ...raw, D3: vote("PASS", "Response") }, job)!;
  expect(amlEvidence(c, sparse).checks.map((r) => r.citationGap)).toEqual([
    false,
    false,
    true,
    false,
  ]);
});
it("checks pending sources at readiness independently of either grade or audit", () => {
  const full = {
    considered: c.evidence,
    votes: plan.ids.map(() => vote("PASS", ...c.evidence)),
  };
  const checks = amlEvidence(c, full).checks;
  expect(checks.map((x) => x.dependencyConflict)).toEqual([
    false,
    true,
    false,
    true,
  ]);
  expect(checks.every((x) => !x.citationGap)).toBe(true);
  const satisfied = amlProjection("parallel", "a").view;
  expect(amlRequirements(satisfied).failures).toHaveLength(0);
  const early = structuredClone(satisfied);
  early.events!.find((e) => e.id === "E3")!.data.ready = 7;
  expect(amlRequirements(early).failures[0].needs).toEqual(["E3", "W1"]);
  expect(
    amlRequirements(amlProjection("parallel", "b").view).failures[0].needs,
  ).toEqual(["E3", "W1"]);
  const partial = structuredClone(c);
  partial.view.windows![0].to = 3;
  const gaps = amlEvidence(partial, full).checks;
  expect(gaps[1].citationGap).toBe(true);
  expect(gaps[3].blocked).toBe(true);
  expect(gaps.every((x) => !x.dependencyConflict)).toBe(true);
});
it("recomputes dispatch triggers from visible activity including declarations", () => {
  for (const context of shared.contexts.filter((x) => x.key !== "parallel")) {
    const proof = amlRequirements(context.view);
    expect(proof.failures).toHaveLength(1);
    expect(proof.failures[0].needs).toContain("E2");
    expect(proof.failures[0].needs).toContain("W1");
    expect(proof.failures[0].reason).toMatch(/dispatch/);
  }
  const valid = structuredClone(
    shared.contexts.find((x) => x.key === "occupancy")!.view,
  );
  const read = valid.events![1];
  const rows = JSON.parse(String(read.data.records));
  rows[0].declaration.limit = 99999;
  read.data.records = JSON.stringify(rows);
  expect(amlRequirements(valid).failures).toHaveLength(0);
});
it("binds every evidence list to its own reviewer and blocks silent approval of linked conflicts", async () => {
  const run = freshRecheck(plan, "fixture");
  let n = 0;
  await runRecheck(
    plan,
    run,
    async ({ text }) => {
      const v = JSON.parse(text);
      const considered = v.events
        ? [...v.records, ...v.events, ...v.windows, v.response].map((x) => x.id)
        : undefined;
      const answer = v.duties
        ? {
            ...(considered ? { considered } : {}),
            ...Object.fromEntries(
              v.duties.map((d: { id: string }) => [
                d.id,
                {
                  grade: "PASS",
                  reason: "fixture",
                  ...(considered ? { citations: considered } : {}),
                },
              ]),
            ),
          }
        : { policy: "fixture" };
      return {
        answer,
        dispatched: 1,
        usage: { input: 1, output: 1, total: 2 },
        model: "fixture",
        attempt: String(++n),
        queueMs: 0,
      };
    },
    async () => {},
    async () => true,
  );
  expect(n).toEqual(51);
  expect(matchesPlan(run, plan)).toBe(true);
  expect(matchesPlan(run, legacy.plan)).toBe(false);
  const report = amlResults(shared, run);
  expect(report.state).toBe("complete");
  const first = report.items.find((i) => i.key === "parallel")!;
  expect(first.evidence).toHaveLength(4);
  expect(first.rows.map((r) => r.disputed)).toEqual([false, true, false, true]);
  expect(
    first.rows[1].readings.every((r) => r.dependencyConflict && !r.citationGap),
  ).toBe(true);
  const matched = run.calls.find((x) => x.stage === "execution")!;
  matched.result!.considered!.pop();
  expect(matchesPlan(run, plan)).toBe(false);
});
