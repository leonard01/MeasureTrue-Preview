import {
  measure,
  resources,
  scopeOf,
  sealReport,
  certainGrade,
} from "../../packages/reporting/verification.ts";
import { verifyBatch, history } from "./engine.mjs";
import { limits } from "./profiles.mjs";
function verdict(values) {
  if (!values.length || !values.every(certainGrade)) return "Unresolved";
  return values.includes("FAIL") ? "FAIL" : "PASS";
}
// Count concurrent intervals once. Unrelated pairs and time paused are outside the pair.
export function elapsed(events) {
  if (!events.length) return null;
  const ranges = events
    .map((e) => [e.startMs ?? NaN, e.work.elapsedMs])
    .sort((a, b) => a[0] - b[0]);
  let end = 0,
    total = 0;
  for (const [start, duration] of ranges) {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(duration) ||
      start < 0 ||
      duration < 0
    )
      return null;
    total += Math.max(0, start + duration - Math.max(start, end));
    end = Math.max(end, start + duration);
  }
  return Math.round(total);
}
function usage(events, simulated) {
  const r = resources(events.map((o) => o.work));
  return {
    ...r,
    elapsedMs: simulated ? r.stageMs : elapsed(events),
    cost: r.cost === null ? null : Number(r.cost.toFixed(6)),
  };
}
export function matrixReport(batch) {
  verifyBatch(batch);
  const { source, cmd, graphs } = batch.plan;
  const { meta, items, references } = source;
  // Older interrupted runs stored pre-dispatch failures as zero-call events.
  // Preserve the original export, but never promote them into reviewed evidence.
  const attempted = batch.events.filter(
    (o) => cmd.mode === "simulation" || o.work.calls > 0,
  );
  const skipped = batch.events.length - attempted.length;
  const status = skipped ? "blocked" : batch.status;
  const pairs = graphs.map((graph) => {
    const before = [],
      after = [];
    const stages = [];
    const replies = items.map((e, i) => {
      const h = history(graph, i, attempted),
        ref = references[i];
      const events = [...h.testing, ...(h.review ? [h.review] : [])];
      stages.push(...events);
      const issues = events.flatMap((o) => [
        ...(o.failure ? [o.failure] : []),
        ...o.warnings,
      ]);
      const duties = e.input.criteria.map((c) => {
        const base = {
          round: batch.id,
          revision: meta.scope,
          reply: ref.id,
          id: c.id,
          criterion: c.label,
          evidence: e.inputHash,
          reference: e.reference[c.id],
          referenceSource: ref.origin,
          planned: true,
          applicability: ref.excluded ? "excluded" : "required",
          basis: ref.excluded
            ? "Human-approved exclusion of inconclusive reply"
            : undefined,
        };
        const initial = h.before?.findings[c.id],
          final = h.review?.findings[c.id];
        before.push({ ...base, assessor: graph.tp, grade: initial?.grade });
        after.push({ ...base, assessor: graph.id, grade: final?.grade });
        return {
          id: c.id,
          label: c.label,
          initial,
          final,
          reference: e.reference[c.id],
        };
      });
      const expected = verdict(duties.map((d) => d.reference));
      const actual = verdict(duties.map((d) => d.final?.grade));
      const result = !h.review
        ? "Pending"
        : h.review.failure
          ? "Failed"
          : ref.excluded
            ? "Unscored"
            : actual === "Unresolved"
              ? "Unresolved"
              : actual === expected
                ? "Match"
                : actual === "PASS"
                  ? "Miss"
                  : "False alarm";
      return {
        ...ref,
        issues,
        reply: e.input.reply,
        expected,
        actual,
        result,
        duties,
        stages: events.map((o) => o.id),
      };
    });
    const count = (name) => replies.filter((r) => r.result === name).length;
    const scored = items.length - meta.excluded.length;
    const processed = items.length - count("Pending") - count("Failed"),
      pre = measure(before),
      post = measure(after);
    const complete = processed === items.length;
    const qualified =
      status === "complete" &&
      complete &&
      scored > 0 &&
      post.verified &&
      replies.every((r) => !r.issues.length) &&
      count("Match") === scored;
    return {
      graph,
      replies,
      processed,
      scored,
      complete,
      matches: count("Match"),
      misses: count("Miss"),
      alarms: count("False alarm"),
      unresolved: count("Unresolved"),
      failed: count("Failed"),
      pre,
      post,
      scope: scopeOf(after),
      qualified,
      usage: usage(stages, cmd.mode === "simulation"),
    };
  });
  const eligible = pairs
    .filter((r) => r.qualified)
    .map((p) => ({
      id: p.graph.id,
      version: p.graph.version,
      scope: p.scope,
      usage: p.usage,
    }));
  return sealReport({
    id: batch.id,
    started: batch.started,
    finished: batch.finished,
    status,
    undispatched: skipped + (batch.undispatched?.length ?? 0),
    reason: skipped
      ? "This earlier run stopped dispatching requests. Its original attempt is preserved. Start a fresh comparison after checking connectivity."
      : batch.reason,
    wallMs: batch.wallMs,
    model: batch.plan.model,
    cmd,
    meta,
    hash: batch.hash,
    limits: limits(graphs, items.length),
    pairs,
    eligible,
    usage: usage(attempted, cmd.mode === "simulation"),
    reviews: attempted.filter(
      (o) => !o.failure && (o.role === "audit" || o.role === "coverage"),
    ).length,
    events: attempted,
    evidence: {
      records: items[0].input.records,
      policy: items[0].input.policy,
      request: items[0].input.request,
      checks: source.checks,
    },
  });
}
