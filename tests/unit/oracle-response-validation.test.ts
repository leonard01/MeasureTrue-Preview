import { it, expect } from "vitest";
import { digest } from "../../packages/core/digest.ts";
import {
  oracleResponse,
  citationRepair,
  checkCitationRepair,
} from "../../packages/oracle/response-validation.ts";
import {
  traceScope,
  tracePlan,
  parseTrace,
  traceDuties,
} from "../../packages/oracle/live-trace.ts";
import { parseLive, planLive } from "../../packages/oracle/live-window.ts";
import { amlPlan } from "../../packages/oracle/aml.ts";
import { parseRecheck, recheckScope } from "../../packages/oracle/reverify.ts";

const { plan, contexts } = amlPlan();
const context = contexts[0];
const citations = context.evidence;
const result = { grade: "PASS", reason: "Reviewed this duty", citations };
const valid = Object.fromEntries(plan.ids.map((d) => [d, result]));
const job = plan.jobs.find(
  (j) =>
    j.stage === "execution" &&
    j.key === context.key &&
    j.profile === "OP1a" &&
    j.pass === "A",
)!;
const scope = recheckScope(job, plan);
const parse = (v: unknown) => parseRecheck(v, job);
const missing = { ...valid, D1: { ...result, citations: citations.slice(1) } };
it("observes without changing any vote and deduplicates only validated citations", () => {
  const raw = {
    ...valid,
    D1: { ...result, duty: "D1", citations: [...citations, citations[0]] },
  };
  const seal = digest(raw);
  const observation = oracleResponse(scope, raw, parse);
  expect(observation.answer).toEqual(parse(raw));
  expect(observation.applied).toBe(false);
  expect(observation.audit.cleanup.map((c) => c.rule)).toEqual([
    "matching-duty",
    "duplicate-citation",
  ]);
  const fixed = oracleResponse(scope, raw, parse, "repair");
  expect(fixed.answer).toEqual(parse(valid));
  expect(fixed.applied).toBe(true);
  expect(oracleResponse(scope, valid, parse, "repair").audit.cleanup).toEqual(
    [],
  );
  expect(digest(raw)).toEqual(seal);
  for (const row of [
    { ...result, duty: "D2" },
    { ...result, citations: [...citations, "E9999"] },
    { ...result, proposedGrade: "FAIL" },
    { ...result, citations: [...citations.slice(1), citations[1]] },
  ]) {
    const resp = oracleResponse(scope, { ...valid, D1: row }, parse, "repair");
    expect(resp.applied).toBe(false);
    expect(resp.audit.candidateValid).toBe(false);
  }
});
it("never pools citations, discloses a second vote or authorises a cross-pass correction", () => {
  const obs = oracleResponse(scope, missing, parse);
  expect(citationRepair(scope, missing, obs.audit)).toBeUndefined();
  const first = oracleResponse(scope, missing, parse, "repair");
  expect(first.audit.faults).toEqual([
    { duty: "D1", code: "missing-citation" },
  ]);
  const request = citationRepair(scope, missing, first.audit)!;
  expect(request.duties).toEqual(["D1"]);
  const { rejected, ...evidence } = JSON.parse(request.input.text);
  expect(rejected).toEqual({ D1: missing.D1 });
  expect(evidence).toEqual(JSON.parse(job.input.text));
  const correction = { citations, reason: "Checked the original execution." };
  const attempt = { pin: request.pin, answer: { D1: correction } };
  const shadow = checkCitationRepair(scope, missing, parse, attempt)!;
  expect(shadow.requiresReview).toBe(true);
  expect(shadow.candidate?.votes?.[0]).toEqual({
    ...correction,
    grade: "PASS",
  });
  expect(shadow.candidate?.votes?.slice(1)).toEqual(
    parse(valid)!.votes!.slice(1),
  );
  expect(missing.D1.citations).toEqual(citations.slice(1));
  for (const change of [
    { pass: "B" as const },
    { profile: "OP2a" as const },
    { input: { ...job.input, instructions: "different" } },
  ]) {
    expect(
      checkCitationRepair({ ...scope, ...change }, missing, parse, attempt),
    ).toBeUndefined();
  }
  for (const answer of [
    { D1: { ...correction, grade: "FAIL" } },
    { D1: correction, D2: correction },
    { D1: { ...correction, citations: [] } },
    { D1: { ...correction, citations: [...citations, "E999"] } },
    {},
  ]) {
    expect(
      checkCitationRepair(scope, missing, parse, { ...attempt, answer }),
    ).toBeUndefined();
  }
});
it("preserves uncertainty and keeps policy readings atomic", () => {
  const uncertain = {
    ...valid,
    D1: { grade: "UNRESOLVED", reason: "Insufficient evidence", citations: [] },
  };
  const checked = oracleResponse(scope, uncertain, parse, "repair");
  expect(checked.audit.unresolved).toEqual(["D1"]);
  expect(citationRepair(scope, uncertain, checked.audit)).toBeUndefined();
  for (const j of planLive(true).filter((j) => j.stage === "expectation")) {
    const raw = {
      limit: 7,
      excluded: "234",
      start: "zero",
      first: 0,
      last: null,
      inclusive: null,
      expected: "UNCERTAIN",
      reason: "No endpoint specified",
    };
    const parse = (v: unknown) => parseLive(j.stage, v, true);
    expect(oracleResponse(j, raw, parse, "repair").answer).toEqual(raw);
    expect(
      oracleResponse(j, { ...raw, other: 1 }, parse, "repair").answer,
    ).toBeUndefined();
  }
});
it("applies only trace-local rules and leaves gaps for the independent audit", () => {
  const j = tracePlan().jobs.find(
    (x) => x.stage === "trace" && x.profile === "OP2a",
  )!;
  const scope = traceScope(j);
  const parse = (v: unknown) => parseTrace(j.stage, v);
  const data = Object.fromEntries(
    traceDuties.map((id) => [
      id,
      { grade: "PASS", citations: ["R1"], reason: "Fixture" },
    ]),
  );
  const raw = {
    ...data,
    stock: { ...data.stock, duty: "stock", citations: ["R1", "R1"] },
  };
  expect(oracleResponse(scope, raw, parse).answer).toBeUndefined();
  expect(oracleResponse(scope, raw, parse, "repair").answer).toEqual(data);
  const invalid = { ...raw, stock: { ...data.stock, citations: ["E9999"] } };
  const audit = oracleResponse(scope, invalid, parse, "repair").audit;
  expect(audit.faults[0].code).toBe("unknown-citation");
  expect(citationRepair(scope, invalid, audit)).toBeUndefined();
});
