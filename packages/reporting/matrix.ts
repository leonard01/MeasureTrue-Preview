import {
  measure,
  resources,
  scopeOf,
  sealReport,
  certainGrade,
  type JudgmentRow,
} from "./verification.ts";
import {
  verifyBatch,
  history,
  type Batch,
  type Event,
} from "../execution/matrix.ts";
import { limits } from "../contracts/matrix.ts";
function verdict(values: (string | undefined)[]) {
  if (!values.length || !values.every(certainGrade)) return "Unresolved";
  return values.includes("FAIL") ? "FAIL" : "PASS";
}
import { elapsed } from "./elapsed.ts";
export { elapsed };
function usage(events: Event[], simulated: boolean) {
  const r = resources(events.map((o) => o.work));
  return {
    ...r,
    elapsedMs: simulated ? r.stageMs : elapsed(events),
    cost: r.cost === null ? null : Number(r.cost.toFixed(6)),
  };
}
export function groupQuestions<
  T extends { group: string; question: string; count: number },
>(items: T[]) {
  const groups = new Map<string, T>();
  for (const item of items) {
    const prior = groups.get(item.group);
    if (prior) prior.count += item.count;
    else groups.set(item.group, { ...item });
  }
  return [...groups.values()];
}
export function matrixReport(batch: Batch) {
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
    const before: JudgmentRow[] = [],
      after: JudgmentRow[] = [];
    const stages: Event[] = [];
    const replies = items.map((e, i) => {
      const h = history(graph, i, attempted, e.input, references[i].excluded),
        ref = references[i];
      const events = graph.validation
        ? h.attempts
        : [...h.testing, ...h.reviews];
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
          evidence: e.inputHash!,
          reference: e.reference[c.id],
          referenceSource: ref.origin,
          planned: true,
          applicability: ref.excluded
            ? ("excluded" as const)
            : ("required" as const),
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
          ...(graph.validation
            ? {
                validation: events.flatMap((event) =>
                  (event.diagnostics ?? [])
                    .filter((issue) => !issue.duty || issue.duty === c.id)
                    .map((issue) => {
                      const retry = events.find((o) => o.retryOf === event.id);
                      return {
                        stage: event.id,
                        code: issue.code,
                        attemptedGrade: issue.attemptedGrade,
                        retryGrade: retry?.findings[c.id]?.grade,
                        retry: retry?.id,
                        recovered:
                          !!retry && certainGrade(retry.findings[c.id]?.grade),
                      };
                    }),
                ),
              }
            : {}),
          ...(graph.review === "blind"
            ? {
                blind: h.reviews[0]?.findings[c.id],
                adjudicated: h.reviews.find(
                  (event) => event.role === "adjudicate",
                )?.findings[c.id],
              }
            : {}),
          ...(h.trace ? { verification: h.trace[c.id] } : {}),
          reference: e.reference[c.id],
        };
      });
      if (
        !ref.excluded &&
        graph.tp === "TP3b" &&
        h.before &&
        duties.some((d) => !certainGrade(d.initial?.grade))
      )
        issues.push(
          "Unresolved mixed assessment. Review the source evidence and both tester histories.",
        );
      if (!ref.excluded && h.trace)
        for (const d of duties) {
          const check = h.trace[d.id];
          if (check?.action === "exception")
            issues.push(d.label + " · " + check.detail);
          if (check?.action === "oracle")
            issues.push(d.label + " · Oracle review required. " + check.detail);
        }
      const expected = verdict(duties.map((d) => d.reference));
      const actual = verdict(duties.map((d) => d.final?.grade));
      const result = !h.review
        ? "Pending"
        : h.reviews.some((e) => e.failure)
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
    const count = (name: string) =>
      replies.filter((r) => r.result === name).length;
    const scored = items.length - meta.excluded.length;
    const processed = items.length - count("Pending") - count("Failed"),
      pre = measure(before),
      post = measure(after);
    const complete = processed === items.length;
    const qualified =
      stages.every((e) => !e.compatibility?.skipped.length) &&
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
  const questions = pairs.flatMap((p) =>
    p.replies
      .filter((reply) => !reply.excluded)
      .flatMap((reply) =>
        reply.duties.flatMap((d) => {
          const check = d.verification;
          return check?.action === "oracle" && check.group
            ? [{ group: check.group, question: check.detail, count: 1 }]
            : [];
        }),
      ),
  );
  const policyQuestions = groupQuestions(questions);
  return sealReport({
    policyQuestions,
    ...(batch.plan.facts ? { facts: batch.plan.facts } : {}),
    ...(batch.controls
      ? {
          controls: batch.controls.map((c) => ({
            ...c,
            plans: c.plans.map((p, i) => {
              const ref = references[i];
              const expected = ref.excluded
                ? "Unscored"
                : verdict(Object.values(items[i].reference));
              return {
                ...p,
                expected,
                result:
                  expected === "PASS"
                    ? p.accepted
                      ? "Match"
                      : "False fail"
                    : expected === "FAIL"
                      ? p.accepted
                        ? "False pass"
                        : "Match"
                      : "Unscored",
              };
            }),
          })),
        }
      : {}),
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
    limits:
      cmd.mode === "live" && graphs[0]?.validation
        ? {
            ...limits(graphs, items.length),
            max: Math.min(cmd.maxCalls, limits(graphs, items.length).max),
          }
        : limits(graphs, items.length),
    pairs,
    eligible,
    usage: usage(attempted, cmd.mode === "simulation"),
    reviews: pairs.reduce((n, p) => n + p.processed, 0),
    events: attempted,
    evidence: {
      records: items[0].input.records,
      policy: items[0].input.policy,
      request: items[0].input.request,
      checks: source.checks,
    },
  });
}
export type MatrixReport = ReturnType<typeof matrixReport>;
