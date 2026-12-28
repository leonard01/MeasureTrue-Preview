import { readFileSync } from "node:fs";
import { digest } from "../core/digest.ts";
import { certain } from "../execution/rp1.ts";
import { version, adjudicate } from "../execution/rp1d.ts";
import { fullReviewJobs } from "./rp1d-pilot.ts";
import { compare } from "./independence.ts";
import { whole, impact, type RPStudy } from "./rp1-comparison.ts";
import { savedRP1 } from "./saved-rp1.ts";
import { savedRP1c } from "./rp1c-comparison.ts";
import { profiles } from "./rp1c-controls.ts";
import type { Metric } from "./comparison.ts";
import bRun from "./rp1b-observations.json" with { type: "json" };
import cRun from "./rp1c-observations.json" with { type: "json" };
import controlRun from "./rp1c-fresh.json" with { type: "json" };

export const strategies = ["none", "a", "b", "c", "d"] as const;
type Strategy = (typeof strategies)[number];
type Scores = Record<Strategy | "expected", string>;
function mapStrategy<T>(fn: (k: Strategy) => T) {
  return Object.fromEntries(strategies.map((k) => [k, fn(k)])) as Record<
    Strategy,
    T
  >;
}
function score(rows: Scores[]) {
  const list = (k: keyof Scores) =>
    Object.fromEntries(rows.map((r, i) => [i, r[k]]));
  const key = list("expected");
  return mapStrategy((k) => compare(list(k), key));
}
function cost(metrics: Metric[]) {
  return {
    calls: metrics.length,
    tokens: metrics.reduce((n, m) => n + (m.tokens ?? 0), 0),
    elapsedMs: metrics.reduce((n, m) => n + m.elapsedMs, 0),
    failures: metrics.filter((m) => m.failed).length,
    unmetered: metrics.filter((m) => m.tokens === null).length,
  };
}
export function fullReport(study: RPStudy) {
  const jobs = fullReviewJobs();
  const protocol = digest(jobs.map((j) => [j.key, j.source, j.hash]));
  const log = new Map(study.results.map((r) => [r.key, r]));
  if (
    study.version !== version ||
    study.protocol !== protocol ||
    log.size !== jobs.length ||
    study.results.length !== jobs.length
  )
    throw Error("Invalid RP1d plan");
  // Validate every blind outcome before loading the reference or tester grades.
  const findings = jobs.map((job) => {
    const rec = log.get(job.key);
    if (!rec || rec.source !== job.source || rec.hash !== job.hash)
      throw Error("Changed RP1d evidence or request");
    const fields = adjudicate(
      job.payload,
      rec.metric.failed ? null : rec.answer,
    );
    if (digest(fields) !== rec.pair) throw Error("Changed RP1d finding");
    return { job, metric: rec.metric, decision: fields[job.id] };
  });
  const prior = savedRP1();
  const { original, fresh } = savedRP1c();
  const arms = prior.arms.map((arm) => {
    const { method } = arm;
    const matched = profiles.some((m) => m === method);
    const ids = arm.replies.map((r) => r.id);
    if (matched) ids.push(...fresh.examples.map((r) => r.id));
    const replies = ids.map((id) => {
      const first = arm.replies.find((r) => r.id === id);
      const next = fresh.examples.find((r) => r.id === id);
      const blind = findings.filter((r) => r.job.reply === id);
      if (!blind.length || (!first && !next)) throw Error("Unmatched reply");
      const input = blind[0].job.payload;
      const checks = blind.map(({ job, metric, decision }) => {
        const claim = job.id;
        const old = first?.duties.find((d) => d.id === claim);
        const conflict = original.cases.find(
          (c) => c.method === method && c.reply === id && c.id === claim,
        );
        const control = next?.methods
          .find((m) => m.method === method)
          ?.checks.find((c) => c.criterion === claim);
        const before = old
          ? {
              none: old.before,
              a: old.after,
              b: conflict?.b ?? old.after,
              c: conflict?.c ?? old.after,
              expected: old.expected,
              reason: old.reason,
            }
          : control;
        if (!before) throw Error("Missing saved comparison");
        const { none, a, b, c, expected, reason } = before;
        const d = decision.after;
        const shared =
          certain(expected) && certain(none) && none === a && none !== expected;
        return {
          id: claim,
          label: job.payload.criteria[0].label,
          requirement: job.payload.criteria[0].requirement,
          none,
          a,
          b,
          c,
          d,
          expected,
          shared,
          reason,
          decision,
          metric,
          relativeToC: impact(c, d, expected),
          relativeToTP: impact(none, d, expected),
        };
      });
      const verdict = (k: keyof Scores) => whole(checks.map((c) => c[k]));
      return {
        id,
        original: !!first,
        request: input.request,
        reply: input.reply,
        policy: input.policy,
        records: input.records,
        facts: input.establishedFacts,
        why: first?.referenceReason ?? next!.why,
        checks,
        expected: verdict("expected"),
        ...mapStrategy(verdict),
      };
    });
    const checks = replies.flatMap((r) => r.checks);
    const shared = checks.filter((c) => c.shared);
    // Post-hoc diagnostic only. Preserve the live model judgments in all five columns.
    const alternative = replies.flatMap((row) =>
      row.checks.map((c) => {
        if (c.id !== "decision") return c;
        const expectedValue = row.facts.decision;
        const actual = row.reply.decision;
        return {
          ...c,
          d:
            typeof actual !== "string" || !expectedValue
              ? "OPEN"
              : actual === expectedValue
                ? "PASS"
                : "FAIL",
        };
      }),
    );
    const priorCosts = arm.replies.map((r) => r.metric);
    const extras = controlRun.results.filter((r) =>
      r.key.includes("-" + method + "-"),
    );
    const aCosts = [
      ...priorCosts,
      ...extras.filter((r) => r.key.endsWith("-A")).map((r) => r.metric),
    ];
    const added = (
      rows: typeof bRun.results | typeof cRun.results,
      stage: string,
    ) =>
      cost([
        ...aCosts,
        ...rows
          .filter((r) => r.key.startsWith(method + "-"))
          .map((r) => r.metric),
        ...extras
          .filter((r) => r.key.endsWith("-" + stage))
          .map((r) => r.metric),
      ]);
    return {
      method,
      matched,
      replies,
      counts: score(checks),
      exactDecisionReplay: score(alternative).d,
      full: score(replies),
      shared: score(shared),
      original: score(
        replies.filter((r) => r.original).flatMap((r) => r.checks),
      ),
      fresh: score(replies.filter((r) => !r.original).flatMap((r) => r.checks)),
      recovered: shared.filter((c) => c.d === c.expected).length,
      sharedErrors: shared.length,
      newVsC: checks.filter((c) => c.relativeToC === "New error").length,
      newVsTP: checks.filter((c) => c.relativeToTP === "New error").length,
      costs: {
        none: cost([]),
        a: cost(aCosts),
        b: added(bRun.results, "B"),
        c: added(cRun.results, "C"),
        d: cost(checks.map((c) => c.metric)),
      },
    };
  });
  return {
    arms,
    version,
    wallMs: study.wallMs,
    metrics: cost(findings.map((r) => r.metric)),
    snapshots: new Set(jobs.map((j) => j.snapshot)).size,
  };
}
export const savedRP1d = () =>
  fullReport(
    JSON.parse(
      readFileSync(
        new URL("./rp1d-observations.json", import.meta.url),
        "utf8",
      ),
    ),
  );
export type FullReport = ReturnType<typeof savedRP1d>;
