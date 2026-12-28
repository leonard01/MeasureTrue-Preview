import {
  task,
  testingStage,
  reviewStage,
  verifySnapshot,
  type Event,
  type Snapshot,
} from "../execution/plan.ts";
import { conflict } from "../execution/framework.ts";
import { certain } from "../execution/rp1.ts";
import { compare } from "../veracity/independence.ts";
import type { TP, RP } from "../contracts/profiles.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import {
  inclusion,
  measure,
  scopeOf,
  resources,
  sealReport,
} from "./verification.ts";

function costs(events: Event[]) {
  const sum = (key: "calls" | "tokens" | "elapsedMs" | "queueMs") =>
    events.reduce((s, e) => s + (e.metric[key] ?? 0), 0);
  return {
    calls: sum("calls"),
    tokens: events.some((e) => e.metric.tokens === null) ? null : sum("tokens"),
    elapsedMs: sum("elapsedMs"),
    queueMs: sum("queueMs"),
    failures: events.filter((e) => e.failure).length,
    warnings: events.reduce((n, e) => n + e.warnings.length, 0),
  };
}
export function comparisonReport(run: Snapshot, active = false) {
  verifySnapshot(run);
  const { plan, events } = run,
    { selection, items } = plan;
  const recorded = selection.mode === "recorded";
  const status = run.finished
    ? run.error
      ? "Partial"
      : "Complete"
    : active
      ? "Running"
      : "Interrupted";
  const index = new Map(events.map((e) => [e.key, e]));
  const totals = costs(events);
  function pair(tp: TP, rp: RP) {
    const used = new Set<Event>();
    let missing = false;
    function use(t: ReturnType<typeof task>) {
      const o = index.get(t.key);
      if (o) used.add(o);
      else missing = true;
      return o;
    }
    const details = items.flatMap((item, i) => {
      if (tp === "TP2") use(task(i, "extract"));
      const base = use(task(i, testingStage[tp]));
      const first =
        rp !== "none" && rp !== "RP1d" ? use(task(i, "review", tp)) : undefined;
      return item.input.criteria.map(({ id, label, requirement }) => {
        const before = base?.grades[id] ?? "OPEN",
          vote = first?.grades[id];
        const disagreement = conflict(before, vote ?? "OPEN");
        const disputedTarget = item.excludedConflicts?.includes(id);
        const stage = reviewStage[rp];
        const result =
          rp === "none"
            ? base
            : rp === "RP1d"
              ? use(task(i, "full", undefined, id))
              : stage && disagreement && !disputedTarget
                ? use(task(i, stage, tp, id))
                : first;
        const after = result?.grades[id] ?? "OPEN",
          expected = item.reference[id];
        const outcome = !certain(expected)
          ? "Disputed"
          : !certain(after)
            ? "Open"
            : after === expected
              ? after === "PASS"
                ? "Verified pass"
                : "Verified fail"
              : after === "PASS"
                ? "False pass"
                : "False fail";
        return {
          key: item.key,
          revision: digest(item.pin),
          evidence: item.inputHash!,
          source: !certain(expected)
            ? "Unresolved"
            : (item.referenceSource ??
              (recorded
                ? "Recorded control"
                : plan.provisional
                  ? "Provisional"
                  : "Approved · method unavailable")),
          id,
          label,
          requirement,
          before,
          differentDecision:
            id === "decision" && base?.decision
              ? base.decision !== item.expected
              : undefined,
          vote,
          after,
          expected,
          outcome,
          stage: result?.stage,
          disagreement: rp === "RP1d" ? conflict(before, after) : disagreement,
          reason: result?.reasons[id],
          initial: base?.reasons[id],
          review: first?.reasons[id],
        };
      });
    });
    const list = (key: "after" | "expected") =>
      Object.fromEntries(details.map((d, i) => [i, d[key]]));
    const counts = compare(list("after"), list("expected"));
    const applicable = details.length,
      settled = applicable - counts.disputed,
      scored = settled - counts.open;
    const correct = counts.verifiedPass + counts.verifiedFail;
    const covered = details.filter((d) => certain(d.after)).length;
    const metrics = costs([...used]);
    const rows = details.map((d) => ({
      round: run.id,
      revision: d.revision,
      reply: d.key,
      id: d.id,
      criterion: d.label,
      evidence: d.evidence,
      referenceSource: d.source,
      assessor:
        d.stage === "decision"
          ? "Deterministic"
          : recorded
            ? "Recorded assessment"
            : selection.mode === "offline"
              ? "Offline simulation"
              : "Agent assessment",
      planned: !(
        tp === "TP0" &&
        !recorded &&
        rp === "none" &&
        d.id !== "decision"
      ),
      grade: d.after,
      reference: d.expected,
      gap: !certain(d.after)
        ? !d.stage
          ? "Missing stage"
          : tp === "TP0" && !recorded && rp === "none" && d.id !== "decision"
            ? "No mapped check"
            : "No conclusive grade"
        : undefined,
    }));
    const verification = measure(rows);
    const qualified =
      !plan.provisional &&
      selection.mode === "live" &&
      status === "Complete" &&
      !missing &&
      !metrics.failures &&
      !metrics.warnings &&
      verification.verified;
    return {
      verification,
      rows,
      scope: scopeOf(rows),
      tp,
      rp,
      counts,
      scoredViolations: counts.verifiedFail + counts.falsePass,
      scoredCompliant: counts.verifiedPass + counts.falseFail,
      disagreements: details.filter((d) => d.disagreement).length,
      applicable,
      settled,
      scored,
      covered,
      correct,
      metrics,
      qualified,
      missing,
      details,
      stages: [...used].map((e) => e.key),
    };
  }
  return {
    id: run.id,
    provisional: plan.provisional,
    started: run.started,
    finished: run.finished,
    status,
    error: run.error,
    versions: plan.versions,
    hash: plan.hash,
    selection,
    elapsedMs: run.elapsedMs,
    totals,
    dispatched: recorded ? 0 : totals.calls,
    evidence: items.map(({ key, pin, inputHash }) => ({ key, pin, inputHash })),
    observations: events.map(({ answer, grades, reasons, ...event }) => event),
    pairs: run.finished
      ? selection.testers.flatMap((t) =>
          selection.reviewers.map((r) => pair(t, r)),
        )
      : [],
  };
}
export type ProfileReport = ReturnType<typeof comparisonReport>;
// Build downloads by allowlist. Free text, prompts and provider identifiers stay in the workspace.
export function exportProfiles(r: ProfileReport) {
  if (!r.finished) throw new Invalid("Finish the comparison before export.");
  const work = r.observations.map((o) => ({
    id: o.key,
    stage: o.stage,
    calls: o.metric.calls,
    tokens: o.metric.tokens,
    elapsedMs: o.metric.elapsedMs,
    queueMs: o.metric.queueMs,
    humanReviews: 0,
    cost: o.metric.calls ? null : 0,
    seal: o.seal,
    failed: !!o.failure,
    warnings: o.warnings.length,
  }));
  const pairs = r.pairs.map((p) => ({
    tp: p.tp,
    rp: p.rp,
    scope: p.scope,
    eligible: p.qualified,
    missing: p.missing,
    stages: p.stages,
    usage: resources(work.filter((w) => p.stages.includes(w.id))),
    rows: p.rows,
    measured: p.verification,
    grades: p.details.map(({ before, vote, after, disagreement }) => ({
      before,
      vote,
      after,
      disagreement,
    })),
  }));
  return sealReport({
    schema: "profile-report-1",
    inclusion,
    id: r.id,
    started: r.started,
    status: r.status,
    mode: r.selection.mode,
    suite: r.selection.suite,
    provisional: r.provisional,
    versions: r.versions,
    evidence: r.evidence,
    plan: r.hash,
    wallMs: r.elapsedMs,
    work,
    usage: resources(work),
    provenance:
      r.selection.mode === "recorded"
        ? "Historical measurements"
        : r.selection.mode === "offline"
          ? "Offline controls"
          : "Frozen evidence · observed stages",
    accounting:
      "Unique stage IDs per run. Pair totals include shared stages. No model price supplied. Oracle preparation excluded.",
    dispatched: r.dispatched,
    pairs,
    eligible: pairs
      .filter((p) => p.eligible)
      .map((p) => ({ tp: p.tp, rp: p.rp, scope: p.scope })),
  });
}
