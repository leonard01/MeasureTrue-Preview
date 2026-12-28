import { readFileSync } from "node:fs";
import { repeatReport } from "./rp1c-repeat.ts";
import { auditJobs, auditTrial } from "./rp1c-controls.ts";
import { digest } from "../core/digest.ts";
import { resolve, certain, reviewInput } from "../execution/rp1.ts";
import { adjudicate, version } from "../execution/rp1c.ts";
import { blindInput } from "../execution/rp1b.ts";
import { compare } from "./independence.ts";
import { establish } from "./facts-first.ts";
import { whole, type RPStudy } from "./rp1-comparison.ts";
import { savedRP1b, replayAdjudications } from "./rp1b-comparison.ts";
import { factJobs } from "./rp1c-pilot.ts";
import {
  testPlan,
  reviews,
  pairedPlan,
  trial,
  profiles,
  controls,
} from "./rp1c-controls.ts";
import reference from "./rp1c-key.json" with { type: "json" };
import type { Metric } from "./comparison.ts";
import type { Grades } from "./checks.ts";

type Log = {
  key: string;
  source: string;
  hash: string;
  metric: Metric;
  answer: unknown;
  seal: string;
};
export type FreshStudy = {
  trial: string;
  reference: string;
  results: Log[];
  wallMs: number;
};
type GradeRow = {
  none: string;
  a: string;
  b: string;
  c: string;
  expected: string;
};
function score(rows: GradeRow[]) {
  const list = (k: keyof GradeRow) =>
    Object.fromEntries(rows.map((r, i) => [i, r[k]]));
  const expected = list("expected");
  return {
    none: compare(list("none"), expected),
    a: compare(list("a"), expected),
    b: compare(list("b"), expected),
    c: compare(list("c"), expected),
  };
}
export function originalReport(study: RPStudy) {
  const jobs = factJobs();
  const run = replayAdjudications(study, jobs, version);
  const old = savedRP1b();
  function combine(prior: typeof old.disputes, facts: typeof run.disputes) {
    return { ...prior, c: facts.b };
  }
  const cases = run.cases.map((c) => {
    const prior = old.cases.find((b) => b.key === c.key)!;
    return {
      key: c.key,
      id: c.id,
      label: c.label,
      method: c.method,
      reply: c.reply,
      expected: c.expected,
      none: c.before,
      a: c.after,
      b: prior.blind,
      c: c.blind,
      bReason: prior.decision.reason,
      cReason: c.decision.reason,
      answer: c.input.reply,
    };
  });
  const arms = run.arms.map((arm) => {
    const b = old.arms.find((a) => a.method === arm.method)!;
    return {
      method: arm.method,
      counts: combine(b.counts, arm.counts),
      full: combine(b.full, arm.full),
      disputes: combine(b.disputes, arm.disputes),
    };
  });
  return {
    cases,
    arms,
    disputes: score(cases),
    facts: jobs[0].payload.establishedFacts,
    distinct: run.distinct,
    wallMs: run.wallMs,
    bWallMs: old.wallMs,
    failures: run.failures,
    tokens: run.arms.reduce((n, a) => n + a.tokens, 0),
    bTokens: old.arms.reduce((n, a) => n + a.tokens, 0),
  };
}

export function freshReport(study: FreshStudy) {
  if (study.trial !== trial || study.reference !== digest(reference))
    throw Error("Changed control reference");
  const log = new Map(study.results.map((r) => [r.key, r]));
  function get(key: string) {
    const row = log.get(key);
    if (!row) throw Error("Missing control result");
    return row;
  }
  const answer = (key: string) => get(key).answer;
  function validate(jobs: ReturnType<typeof testPlan>) {
    for (const j of jobs) {
      const { seal, ...r } = get(j.key);
      if (
        j.hash !== r.hash ||
        j.source !== r.source ||
        seal !== digest(r) ||
        (r.metric.failed && r.answer !== null)
      )
        throw Error("Changed control observation");
    }
  }
  const tests = testPlan();
  validate(tests);
  const aJobs = reviews(answer);
  validate(aJobs);
  const pairs = pairedPlan(answer);
  validate(pairs);
  if (
    tests.length + aJobs.length + pairs.length !== study.results.length ||
    log.size !== study.results.length
  )
    throw Error("Invalid control population");
  const examples = controls.map(({ id, input, family, target }) => {
    const e = input.evidence;
    const key = reference[id as keyof typeof reference];
    const expected: Grades = key.grades;
    const facts = establish(family, e).facts;
    const pair = (prefix: string, criterion: string) => {
      const blind = blindInput(reviewInput(e, {}), criterion);
      const b = adjudicate(blind, answer(prefix + "-B"))[criterion];
      const c = adjudicate(blind, answer(prefix + "-C"))[criterion];
      return { b, c };
    };
    const probe = {
      ...pair(id + "-probe", target),
      expected: expected[target],
      target,
      label: e.criteria.find((c) => c.id === target)!.label,
    };
    const methods = profiles.map((method) => {
      const a = aJobs.find((x) => x.method === method && x.id === id)!;
      const fields = resolve(a.data, answer(a.key));
      const checks = e.criteria.map(({ id: criterion, label }) => {
        const d = fields[criterion];
        const votes =
          d.action === "Challenged"
            ? pair(id + "-" + method + "-" + criterion, criterion)
            : null;
        return {
          criterion,
          label,
          expected: expected[criterion],
          none: d.before,
          a: d.after,
          b: votes?.b.after ?? d.after,
          c: votes?.c.after ?? d.after,
          reason: d.reason,
          votes,
        };
      });
      const verdict = (key: keyof GradeRow) => whole(checks.map((c) => c[key]));
      return {
        method,
        checks,
        expected: verdict("expected"),
        none: verdict("none"),
        a: verdict("a"),
        b: verdict("b"),
        c: verdict("c"),
      };
    });
    return { id, e, facts, why: key.why, probe, methods };
  });
  const arms = profiles.map((method) => {
    const rows = examples.map((r) =>
      r.methods.find((m) => m.method === method)!,
    );
    const checks = rows.flatMap((r) => r.checks);
    const disputes = checks.filter((c) => c.votes);
    return {
      method,
      counts: score(checks),
      full: score(rows),
      disputes: score(disputes),
      calls: disputes.length,
      sharedFalsePass: checks.filter(
        (c) => c.none === "PASS" && c.a === "PASS" && c.expected === "FAIL",
      ).length,
      correctOverturned: checks.filter(
        (c) => c.none === c.expected && certain(c.a) && c.a !== c.expected,
      ).length,
      fixed: checks.filter(
        (c) => certain(c.none) && c.none !== c.expected && c.a === c.expected,
      ).length,
    };
  });
  function probes(k: "b" | "c") {
    return compare(
      Object.fromEntries(examples.map((r) => [r.id, r.probe[k].after])),
      Object.fromEntries(examples.map((r) => [r.id, r.probe.expected])),
    );
  }
  const cost = (rows: Log[]) => ({
    calls: rows.length,
    tokens: rows.reduce((n, r) => n + (r.metric.tokens ?? 0), 0),
    elapsedMs: rows.reduce((n, r) => n + r.metric.elapsedMs, 0),
  });
  return {
    examples,
    arms,
    probes: { b: probes("b"), c: probes("c") },
    wallMs: study.wallMs,
    total: cost(study.results),
    failures: study.results.filter((r) => r.metric.failed).length,
    unmetered: study.results.filter((r) => r.metric.tokens === null).length,
    costs: {
      tester: cost(tests.map((t) => get(t.key))),
      reviewer: cost(aJobs.map((t) => get(t.key))),
      diagnostics: cost(study.results.filter((r) => r.key.includes("-probe-"))),
      adjudicators: cost(
        study.results.filter(
          (r) => !r.key.includes("-probe-") && /-(B|C)$/.test(r.key),
        ),
      ),
    },
  };
}
export function auditReport(study: FreshStudy) {
  const jobs = auditJobs();
  if (
    study.trial !== auditTrial ||
    study.reference !== digest(reference) ||
    study.results.length !== jobs.length
  )
    throw Error("Incomplete follow-up");
  const results = jobs.map((j) => {
    const r = study.results.find((row) => row.key === j.key);
    if (!r) throw Error("Missing audit");
    const { seal, ...saved } = r;
    if (seal !== digest(saved) || r.hash !== j.hash || r.source !== j.source)
      throw Error("Changed audit");
    const [id, stage] = j.key.split("-");
    const broad = controls.find((c) => c.id === "F2")!.input.evidence;
    const d = adjudicate(
      blindInput(reviewInput(broad, {}), id),
      r.metric.failed ? null : r.answer,
    )[id];
    return { id, stage, ...d };
  });
  return {
    results,
    wallMs: study.wallMs,
    tokens: study.results.reduce((sum, r) => sum + (r.metric.tokens ?? 0), 0),
  };
}
export function savedRP1c() {
  const load = (file: string) =>
    JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
  return {
    original: originalReport(load("./rp1c-observations.json")),
    fresh: freshReport(load("./rp1c-fresh.json")),
    repeats: repeatReport(load("./rp1c-repeats.json")),
    audit: auditReport(load("./rp1c-audit.json")),
  };
}
export type FactsReport = ReturnType<typeof savedRP1c>;
