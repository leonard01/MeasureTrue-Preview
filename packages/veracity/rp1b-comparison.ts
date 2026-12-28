import { readFileSync } from "node:fs";
import { digest } from "../core/digest.ts";
import { certain } from "../execution/rp1.ts";
import { adjudicate, version } from "../execution/rp1b.ts";
import { adjudicationJobs } from "./rp1b-pilot.ts";
import { whole, type RPStudy } from "./rp1-comparison.ts";
import { savedRP1 } from "./saved-rp1.ts";
import { compare } from "./independence.ts";

type Row = { before: string; after: string; blind: string; expected: string };
function scores(rows: Row[]) {
  const list = (field: keyof Row) =>
    Object.fromEntries(rows.map((r, i) => [i, r[field]]));
  const expected = list("expected");
  return {
    none: compare(list("before"), expected),
    a: compare(list("after"), expected),
    b: compare(list("blind"), expected),
  };
}

export function adjudicationReport(study: RPStudy) {
  return replayAdjudications(study, adjudicationJobs(), version);
}
export function replayAdjudications(
  study: RPStudy,
  jobs: ReturnType<typeof adjudicationJobs>,
  version: string,
) {
  if (study.version !== version || study.results.length !== jobs.length)
    throw Error("Incomplete or incompatible RP1b study");
  const frozen = jobs.map((job) => {
    const record = study.results.find((r) => r.key === job.key);
    if (!record || record.hash !== job.hash || record.source !== job.source)
      throw Error("Changed adjudication input");
    const result = adjudicate(
      job.payload,
      record.metric.failed ? null : record.answer,
    );
    if (digest(result) !== record.pair)
      throw Error("Changed adjudication result");
    return { job, metric: record.metric, decision: result[job.id] };
  });
  // Only join the reference after validating every isolated finding.
  const previous = savedRP1();
  const cases = frozen.map(({ job, metric, decision }) => {
    const arm = previous.arms.find((a) => a.method === job.method)!;
    const r = arm.replies.find((r) => r.id === job.reply)!;
    const d = r.duties.find((d) => d.id === job.id)!;
    if (!certain(d.expected) || d.action !== "Challenged")
      throw Error("Unexpected adjudication target");
    return {
      key: job.key,
      method: job.method,
      reply: r.id,
      id: d.id,
      label: d.label,
      expected: d.expected,
      before: d.before,
      after: d.after,
      blind: decision.after,
      reviewReason: d.reason,
      referenceReason: r.referenceReason,
      decision,
      metric,
      input: job.payload,
    };
  });
  const arms = previous.arms.map((arm) => {
    const targets = cases.filter((c) => c.method === arm.method);
    const replies = arm.replies.map((r) => {
      const checks = r.duties.map((d) => {
        const item = targets.find((c) => c.reply === r.id && c.id === d.id);
        if (!!item !== (d.action === "Challenged" && certain(d.expected)))
          throw Error("Inconsistent disagreement selection");
        return {
          before: d.before,
          after: d.after,
          expected: d.expected,
          blind: item?.blind ?? d.after,
        };
      });
      return {
        before: r.before,
        after: r.after,
        expected: r.expected,
        blind: whole(checks.map((c) => c.blind)),
        checks,
      };
    });
    return {
      method: arm.method,
      counts: scores(replies.flatMap((r) => r.checks)),
      full: scores(replies),
      disputes: scores(targets),
      calls: targets.length,
      tokens: targets.reduce((n, c) => n + (c.metric.tokens ?? 0), 0),
      priorTokens: arm.review.tokens,
    };
  });
  return {
    version,
    arms,
    cases,
    disputes: scores(cases),
    distinct: new Set(jobs.map((j) => j.hash)).size,
    restored: cases.filter(
      (c) => c.before === c.expected && c.blind === c.before,
    ).length,
    retained: cases.filter((c) => c.after === c.expected && c.blind === c.after)
      .length,
    wallMs: study.wallMs,
    priorWallMs: previous.wallMs,
    unmetered: cases.filter((c) => c.metric.tokens === null).length,
    failures: cases.filter((c) => c.metric.failed).length,
  };
}
export function savedRP1b() {
  return adjudicationReport(
    JSON.parse(
      readFileSync(
        new URL("./rp1b-observations.json", import.meta.url),
        "utf8",
      ),
    ),
  );
}
export type AdjudicationReport = ReturnType<typeof adjudicationReport>;
