import { digest } from "../core/digest.ts";
import { certain, resolve, rpVersion } from "../execution/rp1.ts";
import { methods, reviewJobs } from "./rp1-pilot.ts";
import { savedComparison } from "./saved-comparison.ts";
import { compare } from "./independence.ts";
import type { Metric } from "./comparison.ts";

export type RPStudy = {
  version: string;
  protocol: string;
  wallMs: number;
  results: {
    key: string;
    hash: string;
    source: string;
    answer: unknown;
    pair: string;
    metric: Metric;
  }[];
};

export function impact(before: string, after: string, expected: string) {
  if (!certain(expected)) return "Disputed";
  if (!certain(after)) return certain(before) ? "Lost coverage" : "Still open";
  if (!certain(before))
    return after === expected ? "Filled correctly" : "Filled incorrectly";
  if (before === expected)
    return after === expected ? "Preserved" : "New error";
  return after === expected ? "Corrected" : "Missed";
}
export function whole(grades: string[]) {
  if (!grades.every(certain)) return "OPEN";
  return grades.includes("FAIL") ? "FAIL" : "PASS";
}

export function reviewReport(study: RPStudy) {
  // Verify all frozen pair decisions before joining the reference.
  const jobs = reviewJobs();
  if (study.version !== rpVersion || study.results.length !== jobs.length)
    throw Error("Incomplete or incompatible RP1 study");
  const results = jobs.map((job) => {
    const r = study.results.find((v) => v.key === job.key);
    if (!r || r.hash !== job.hash || r.source !== job.source)
      throw Error("Changed review input");
    const fields = resolve(job.payload, r.metric.failed ? null : r.answer);
    if (digest(fields) !== r.pair) throw Error("Changed pair outcome");
    return { job, fields, metric: r.metric };
  });
  const baseline = savedComparison();
  const arms = methods.map((method) => {
    const source = baseline.aggregate.find((s) => s.arm === method)!;
    const replies = baseline.rows.map((row) => {
      const result = results.find(
        (r) => r.job.id === row.id && r.job.method === method,
      )!;
      const initial = source.details.find((d) => d.id === row.id)!;
      const duties = row.input.evidence.criteria.map(
        ({ id, label, requirement }) => {
          const f = result.fields[id];
          if (initial.grades[id] !== f.before)
            throw Error("Original verdict changed");
          const expected = row.expected[id];
          return {
            id,
            label,
            requirement,
            ...f,
            expected,
            outcome: impact(f.before, f.after, expected),
          };
        },
      );
      const after = whole(duties.map((d) => d.after));
      const before = whole(duties.map((d) => d.before));
      const expected = whole(duties.map((d) => d.expected));
      const { request, reply, policy, records, policyFacts } =
        row.input.evidence;
      return {
        id: row.id,
        before,
        after,
        expected,
        metric: result.metric,
        duties,
        request,
        reply,
        policy,
        records,
        policyFacts,
        referenceReason: row.reason,
      };
    });
    const items = replies.flatMap((r) => r.duties);
    const count = (k: string) => items.filter((d) => d.outcome === k).length;
    const score = (
      subset: { after: string; expected: string }[],
      reading?: string,
    ) => {
      const grades = Object.fromEntries(subset.map((d, i) => [i, d.after]));
      const expected = Object.fromEntries(
        subset.map((d, i) => [
          i,
          !certain(d.expected) && reading ? reading : d.expected,
        ]),
      );
      return compare(grades, expected);
    };
    const priorWrong = items.filter(
      (d) =>
        certain(d.expected) && certain(d.before) && d.before !== d.expected,
    );
    const actions = {
      priorErrors: priorWrong.length,
      challengedErrors: priorWrong.filter((d) => d.action === "Challenged")
        .length,
      corrected: count("Corrected"),
      missed: count("Missed"),
      regressions: count("New error"),
      preserved: count("Preserved"),
      filled: count("Filled correctly"),
      wrongFills: count("Filled incorrectly"),
      lost: count("Lost coverage"),
      stillOpen: count("Still open"),
      missing: items.filter((d) => d.action === "Missing review").length,
    };
    const sum = (f: (m: Metric) => number) =>
      replies.reduce((n, r) => n + f(r.metric), 0);
    const review = {
      calls: replies.length,
      failures: sum((m) => Number(m.failed)),
      tokens: sum((m) => m.tokens ?? 0),
      unmetered: sum((m) => Number(m.tokens === null)),
      elapsedMs: sum((m) => m.elapsedMs),
      queueMs: sum((m) => m.queueMs),
    };
    const { details, ...base } = source;
    return {
      method,
      replies,
      base,
      review,
      actions,
      counts: score(items),
      semantic: score(items.filter((d) => d.id !== "decision")),
      full: score(replies),
      alternatives: {
        polite: score(items, "PASS"),
        literal: score(items, "FAIL"),
      },
    };
  });
  return {
    arms,
    distinctRequests: new Set(study.results.map((r) => r.hash)).size,
    wallMs: study.wallMs,
    version: study.version,
    pins: baseline.pins,
  };
}
export type ReviewReport = ReturnType<typeof reviewReport>;
