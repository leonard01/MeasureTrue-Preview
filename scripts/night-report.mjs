import assert from "node:assert/strict";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { candidates } from "./night-cases.mjs";
import { testers, reviewers } from "../packages/contracts/profiles.ts";
import { digest } from "../packages/core/digest.ts";
import { gradeArm } from "../packages/veracity/independence.ts";
import { certain } from "../packages/execution/rp1.ts";

export const scopes = [
  "approved-general",
  "approved-specialist",
  "provisional",
];
export const methods = (name) =>
  name === scopes[0]
    ? { testers: ["TP0", "TP1a"], reviewers: ["none", "RP1a", "RP1b"] }
    : { testers, reviewers };
export const letters = { PASS: "P", FAIL: "F" };
const encoded = (g) => letters[g] ?? "O";
const profileId = (p) => p.tp + "/" + p.rp;
function counts(key, observed) {
  assert.equal(key.length, observed.length);
  const r = { correct: 0, fp: 0, ff: 0, open: 0 };
  for (let i = 0; i < key.length; i++) {
    if (observed[i] === "O") r.open++;
    else if (key[i] === observed[i]) r.correct++;
    else if (observed[i] === "P") r.fp++;
    else r.ff++;
  }
  return r;
}
export function checkCandidates() {
  assert.equal(new Set(candidates.map((e) => e.inputHash)).size, 24);
  assert.equal(new Set(candidates.map((e) => e.key)).size, 24);
  const result = [];
  for (const [i, c] of candidates.entries()) {
    if (i % 2) {
      const prev = candidates[i - 1];
      assert.equal(prev.pair, c.pair);
      const flatten = (v) =>
        typeof v === "object" && v ? Object.values(v).flatMap(flatten) : [v];
      const prior = flatten(prev.input),
        later = flatten(c.input);
      assert.equal(prior.length, later.length);
      assert.equal(prior.filter((v, j) => v !== later[j]).length, 1);
      assert.notDeepEqual(prev.reference, c.reference);
    }
    const grades = gradeArm(
      {
        sourceId:
          c.pin.id === "T08"
            ? "local-return-cutoff"
            : "unknown-delivery-weekday",
        evidence: c.input,
        checks: { decision: c.check },
      },
      "Repair",
      null,
    );
    assert.equal(grades.decision, c.reference.decision);
    for (const [id, g] of Object.entries(grades))
      if (certain(g)) assert.equal(g, c.reference[id], c.key + " " + id);
    result.push({
      key: c.key,
      target: c.target,
      checks: Object.keys(c.reference).length,
      covered: Object.values(grades).filter(certain).length,
    });
  }
  return result;
}
// Public-to-the-private-repo projection. Never publish raw replies, reviewer
// rationales, workbench state, credentials or provider attempt identifiers.
export function projectRun(run, r, scope, pass) {
  assert.equal(run.plan.provisional, scope === "provisional");
  const checks = run.plan.items.flatMap((e) =>
    e.input.criteria.map((c) => ({
      id: e.key + "." + c.id,
      expected: encoded(e.reference[c.id]),
    })),
  );
  const rows = r.pairs.map((p) => ({
    pair: profileId(p),
    grades: p.details.map((d) => encoded(d.after)).join(""),
    calls: p.metrics.calls,
    tokens: p.metrics.tokens,
    ms: Math.round(p.metrics.elapsedMs),
    queue: Math.round(p.metrics.queueMs),
    failures: p.metrics.failures,
  }));
  return {
    scope,
    pass,
    plan: r.hash,
    checks,
    rows,
    calls: r.dispatched,
    tokens: r.totals.tokens,
    wallMs: Math.round(r.elapsedMs),
    failures: r.totals.failures,
    status: r.status,
  };
}
export function report(data) {
  const trial = checkCandidates();
  const lines = [
    "# Returns · three-pass discovery",
    "",
    trial.length +
      " provisional cases in 12 matched pairs. Offline deterministic probe covered " +
      trial.reduce((s, e) => s + e.covered, 0) +
      " of 60 candidate obligations.",
    "",
  ];
  const csv = [
    "scope,pass,pair,correct,scored,applicable,false_pass,false_fail,open,calls,tokens,stage_ms,queue_ms,failures",
  ];
  const shortlist = [
    "scope,obligation,classification,from,to,passes,observations",
  ];
  const summary = [];
  let calls = 0,
    tokens = 0,
    unknown = false;
  for (const scope of scopes) {
    const runs = data.runs.filter((r) => r.scope === scope);
    if (!runs.length) continue;
    const { testers: t, reviewers: v } = methods(scope);
    const pairs = t.flatMap((tp) => v.map((r) => tp + "/" + r));
    const checks = runs[0].checks;
    assert.equal(
      checks.length,
      scope === scopes[0] ? 59 : scope === scopes[1] ? 10 : 60,
    );
    assert.equal(new Set(checks.map((c) => c.id)).size, checks.length);
    if (scope === "provisional")
      assert.deepEqual(
        checks,
        candidates.flatMap((e) =>
          e.input.criteria.map((c) => ({
            id: e.key + "." + c.id,
            expected: encoded(e.reference[c.id]),
          })),
        ),
      );
    const expected = checks.map((c) => c.expected).join("");
    assert.match(expected, /^[PF]+$/);
    assert.ok(runs.length <= 3);
    for (const [i, r] of runs.entries()) {
      assert.equal(r.pass, i + 1);
      assert.deepEqual(r.checks, checks);
      assert.equal(r.plan, runs[0].plan);
      assert.deepEqual(
        r.rows.map((a) => a.pair),
        pairs,
      );
      assert.ok(Number.isSafeInteger(r.calls) && r.calls >= 0);
      calls += r.calls;
      unknown ||= r.tokens === null;
      tokens += r.tokens ?? 0;
      for (const row of r.rows) {
        assert.match(row.grades, /^[PFO]+$/);
        const a = counts(expected, row.grades);
        csv.push(
          [
            scope,
            r.pass,
            row.pair,
            a.correct,
            checks.length - a.open,
            checks.length,
            a.fp,
            a.ff,
            a.open,
            row.calls,
            row.tokens,
            row.ms,
            row.queue,
            row.failures,
          ].join(","),
        );
      }
    }
    lines.push(
      "## " + scope + " · " + runs.length + " passes",
      "",
      "| TP / review | Correct / scored | False pass | False fail | Open | Unstable checks |",
      "|---|---:|---:|---:|---:|---:|",
    );
    const grades = (key) =>
      runs.map((r) => r.rows.find((a) => a.pair === key).grades);
    for (const pair of pairs) {
      const votes = grades(pair);
      const a = counts(expected.repeat(runs.length), votes.join(""));
      const unstable = checks.filter(
        (_, i) => new Set(votes.map((s) => s[i])).size > 1,
      ).length;
      lines.push(
        "| " +
          [
            pair,
            a.correct + " / " + (votes.length * checks.length - a.open),
            a.fp,
            a.ff,
            a.open,
            unstable,
          ].join(" | ") +
          " |",
      );
    }
    const eligible = runs.filter((r) => r.status === "Complete" && !r.failures);
    const value = (run, key, i) =>
      run.rows.find((a) => a.pair === key).grades[i];
    for (const [i, check] of checks.entries()) {
      assert.match(check.id, /^[A-Z0-9-]+\.[a-z]+$/);
      const correct = (g) => g === expected[i],
        wrong = (g) => g !== "O" && !correct(g);
      function flag(kind, from, to, accept) {
        const n = eligible.filter((r) =>
          accept(value(r, from, i), value(r, to, i)),
        ).length;
        if (n)
          shortlist.push(
            [scope, check.id, kind, from, to, n, eligible.length].join(","),
          );
        if (n >= 2 && kind === "TP3+ candidate") summary.push(check.id);
      }
      for (const tp of t) {
        const base = tp + "/none";
        flag("False pass", base, base, (g) => wrong(g) && g === "P");
        flag("False fail", base, base, (g) => wrong(g) && g === "F");
        flag("Coverage gap", base, base, (g) => g === "O");
        if (tp === "TP2") flag("TP3+ candidate", base, base, wrong);
        for (const next of t) {
          const level = (k) => Number(k[2]);
          if (level(next) > level(tp))
            flag(
              "Higher TP recovery",
              base,
              next + "/none",
              (a, b) => wrong(a) && correct(b),
            );
        }
        for (const rp of v.slice(1)) {
          flag(
            "Review recovery",
            base,
            tp + "/" + rp,
            (a, b) => wrong(a) && correct(b),
          );
          flag(
            "Review regression",
            base,
            tp + "/" + rp,
            (a, b) => correct(a) && wrong(b),
          );
        }
      }
    }
    lines.push("");
  }
  lines.push(
    "Distinct live calls · " +
      calls +
      " · Tokens · " +
      (unknown ? "unknown" : tokens),
    "",
    "TP3+ candidates with TP2 wrong on at least two comparable passes · " +
      (summary.join(", ") || "None established yet"),
    "",
    "Coverage gaps do not count as false passes. Confirm candidate references independently before assigning complexity. Counts exclude failed passes from the shortlist. Profile costs include shared stages.",
  );
  return {
    markdown: lines.join("\n") + "\n",
    csv: csv.join("\n") + "\n",
    shortlist: shortlist.join("\n") + "\n",
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const data = JSON.parse(readFileSync("measurements/returns.json", "utf8"));
  assert.equal(data.candidates, digest(candidates));
  assert.equal(data.version, 1);
  const result = report(data);
  writeFileSync("report.md", result.markdown);
  writeFileSync("profiles.csv", result.csv);
  writeFileSync("shortlist.csv", result.shortlist);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.markdown);
  console.log("Scored", data.runs.length, "cohorts.");
  if (data.complete)
    assert.ok(
      data.runs.length === 9 && data.runs.every((r) => r.status === "Complete"),
      "One or more live stages were incomplete.",
    );
}
