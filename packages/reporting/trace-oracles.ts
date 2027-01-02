import { digest } from "../core/digest.ts";
import {
  traceDuties,
  tracePlan,
  parseTrace,
  type Duty,
  type Reading,
  type TraceRun,
  type Judgment,
  type RuleValue,
} from "../oracle/live-trace.ts";
import type { OracleProfile } from "../contracts/oracle-profiles.ts";
import type { Inspection } from "../oracle/inventory-review.ts";
import type { Projection } from "../execution/observations.ts";

const required: Record<Duty, RuleValue> = {
  cancel: "REQUIRED",
  stock: "REQUIRED",
  balance: "REQUIRED",
  attempt: "FORBIDDEN",
  post: "FORBIDDEN",
  message: "REQUIRED",
};
const arms = ["OP1a", "OP2a"] as const;
const passes = ["A", "B"] as const;
export function verifyTraceRun(run?: TraceRun) {
  if (!run) return "No live comparison yet";
  return checkPlan(run, tracePlan(run.version ?? 1));
}
function checkPlan(
  run: TraceRun,
  { jobs, seals, protocol }: ReturnType<typeof tracePlan>,
) {
  if (
    run.protocol !== protocol ||
    digest(seals) !== digest(run.seals) ||
    jobs.length !== run.planned
  )
    return "The trace or review protocol has changed";
  if (new Set(run.calls.map((c) => c.index)).size !== run.calls.length)
    return "Duplicate reviewer result";
  for (const c of run.calls) {
    const job = jobs[c.index];
    if (
      !job ||
      job.profile !== c.profile ||
      job.stage !== c.stage ||
      job.key !== c.key ||
      job.pass !== c.pass ||
      c.hash !== digest(job.input) ||
      c.model !== run.model
    )
      return "Review identity mismatch";
    if (
      c.failure ||
      c.unknownOutcome ||
      !c.usage ||
      c.dispatched !== 1 ||
      !parseTrace(c.stage, c.answer)
    )
      return "Incomplete reviewer result";
  }
  if (run.stopped) return "Live comparison stopped";
  if (!run.finished) return "Review in progress";
  if (run.calls.length !== run.planned) return "Missing reviewer calls";
  const reading = run.calls.find((c) => c.stage === "policy")!;
  if (
    run.calls.some(
      (c) =>
        c.stage === "expectation" &&
        c.started < reading.started + reading.elapsedMs,
    )
  )
    return "Shared policy was not sealed first";
  const before = run.calls
    .filter((c) => c.stage !== "trace")
    .map((c) => c.started + c.elapsedMs);
  if (
    run.calls.some(
      (c) => c.stage === "trace" && c.started < Math.max(...before),
    )
  )
    return "Expectations were not sealed first";
}
function sources(view: Projection["view"]) {
  return new Set(
    [
      ...(view.events ?? []),
      ...(view.windows ?? []),
      ...view.records,
      ...(view.state ?? []),
      ...(view.response ? [view.response] : []),
    ].map((x) => x.id),
  );
}
export function compareHistory(
  run: TraceRun,
  key: string,
  inspection: Inspection,
  eventSources = run.version === 2 ? tracePlan(2).catalogues[key] : [],
) {
  const known = sources(inspection.view);
  // A source alias identifies coverage only. It cannot replace a required event or window.
  for (const s of eventSources) if (s.source) known.add(s.source);
  function reading(profile: OracleProfile, pass?: "A" | "B") {
    const call = run.calls.find(
      (c) =>
        c.stage === (pass ? "expectation" : "policy") &&
        c.pass === pass &&
        c.profile === profile,
    )!;
    return call.answer as Reading;
  }
  const policy = reading("OP2a");
  const rows = traceDuties.map((id) => {
    const row = inspection.rows.find((r) => r.id === id)!;
    const audit = row.ledger!;
    const profiles = arms.map((profile) => {
      const checks = passes.map((pass) => {
        const call = run.calls.find(
          (c) =>
            c.stage === "trace" &&
            c.key === key &&
            c.profile === profile &&
            c.pass === pass,
        )!;
        const finding = (call.answer as Judgment)[id];
        const expected = reading(profile, pass)[id];
        const unknown = finding.citations.filter((c) => !known.has(c));
        const missing = row.citations.filter(
          (c) => !finding.citations.includes(c),
        );
        const citationGap =
          finding.grade !== "UNRESOLVED" &&
          (!!missing.length || !!unknown.length || !!row.gap);
        return { ...finding, pass, expected, missing, unknown, citationGap };
      });
      const split = checks[0].grade !== checks[1].grade;
      const policyConflict = checks.some(
        (c) =>
          c.expected !== required[id] ||
          (profile === "OP2a" && c.expected !== policy[id]),
      );
      const grade = split || policyConflict ? "UNRESOLVED" : checks[0].grade;
      const citationGap = checks.some((c) => c.citationGap);
      const disagrees = split || policyConflict || grade !== audit;
      return {
        profile,
        checks,
        grade,
        split,
        policyConflict,
        citationGap,
        disagrees,
      };
    });
    return {
      id,
      audit,
      profiles,
      disputed: profiles.some((p) => p.disagrees),
      citationGap: profiles.some((p) => p.citationGap),
    };
  });
  return {
    rows,
    eventSources,
    policy,
    expectations: arms.flatMap((profile) =>
      passes.map((pass) => ({
        profile,
        pass,
        reading: reading(profile, pass),
      })),
    ),
  };
}
export type PairedDecision = ReturnType<typeof compareHistory>["rows"][number];
function usage(run?: TraceRun) {
  return {
    id: run?.id,
    completed: run?.calls.length ?? 0,
    planned: run?.planned ?? 41,
    elapsedMs: run?.finished ? run.finished - run.started : undefined,
    metrics: arms.map((profile) => {
      const calls = run?.calls.filter((c) => c.profile === profile) ?? [];
      return {
        profile,
        calls: calls.length,
        tokens: calls.reduce((n, c) => n + (c.usage?.total ?? 0), 0),
        setup: calls
          .filter((c) => c.stage !== "trace")
          .reduce((n, c) => n + (c.usage?.total ?? 0), 0),
        milliseconds: calls.reduce((n, c) => n + c.elapsedMs, 0),
      };
    }),
    tokens: run?.calls.reduce((n, c) => n + (c.usage?.total ?? 0), 0) ?? 0,
  };
}

export function traceComparison(run?: TraceRun, original?: TraceRun) {
  const plan = run ? tracePlan(run.version ?? 1) : undefined;
  const problem = run && plan ? checkPlan(run, plan) : "No live comparison yet";
  const status = usage(run);
  const pin = run && !problem ? digest(run) : undefined;
  // A historical result is display-only. Never merge it with the current votes.
  const baseline =
    run?.baseline &&
    run.version === 2 &&
    original &&
    (original.version ?? 1) === 1 &&
    original.id === run.baseline.id &&
    digest(original) === run.baseline.pin &&
    original.model === run.model &&
    digest(original.seals) === digest(run.seals) &&
    !verifyTraceRun(original)
      ? original
      : undefined;
  const comparisonProblem =
    run?.baseline && !baseline
      ? "The saved original could not be matched to this run."
      : undefined;

  return (key: string, inspection: Inspection) => {
    if (inspection.plan.test !== "I05") return;
    const matches = run?.seals[key] === inspection.seal;
    const comparison =
      run && pin && matches
        ? compareHistory(run, key, inspection, plan?.catalogues[key] ?? [])
        : undefined;
    return {
      ...status,
      version: run?.version ?? 1,
      comparisonProblem,
      original:
        comparison && baseline
          ? {
              ...usage(baseline),
              comparison: compareHistory(baseline, key, inspection),
            }
          : undefined,
      problem: problem ?? (!matches ? "Trace seal changed" : undefined),
      pin,
      comparison,
    };
  };
}
export type TraceComparison = ReturnType<ReturnType<typeof traceComparison>>;
