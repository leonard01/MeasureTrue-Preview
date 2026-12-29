import { matrixReport } from "./report.mjs";
import { rounds } from "./plan.mjs";
// Explicit export boundary. Free text, model responses and error payloads never leave the runner.
export function score(batch) {
  const r = matrixReport(batch);
  return {
    id: r.id,
    mode: r.cmd.mode,
    scope: r.meta.scope,
    network: r.cmd.network,
    status: r.status,
    started: r.started,
    wallMs: r.wallMs,
    calls: r.usage.calls,
    tokens: r.usage.tokens,
    reviews: r.reviews,
    pairs: r.pairs.map((p) => ({
      id: p.graph.id,
      processed: p.processed,
      matches: p.matches,
      falsePass: p.misses,
      falseFail: p.alarms,
      failed: p.failed,
      unresolved: p.unresolved,
      correctChecks: p.post.accuracy.n,
      coverage: p.post.coverage.n,
      qualified: p.qualified,
      calls: p.usage.calls,
      tokens: p.usage.tokens,
      elapsedMs: p.usage.elapsedMs,
      replies: p.replies.map((row) => ({
        name: row.name,
        excluded: row.excluded,
        result: row.result,
        issues: row.issues.length,
        checks: row.duties.map((d) => ({
          id: d.id,
          reference: d.reference,
          tester: d.initial?.grade ?? null,
          review: d.final?.grade ?? null,
        })),
      })),
    })),
  };
}
function median(values) {
  if (!values.length || values.includes(null)) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return (
    (sorted[Math.floor((values.length - 1) / 2)] +
      sorted[Math.floor(values.length / 2)]) /
    2
  );
}
const certain = (g) => g === "PASS" || g === "FAIL";
export function aggregate(sim, runs) {
  return sim.pairs.map((base) => {
    const pairs = runs.map((r) => r.pairs.find((p) => p.id === base.id));
    const complete = pairs.filter(
      (p, i) => runs[i].status === "complete" && p.processed === 6,
    );
    const sum = (k) => pairs.reduce((n, p) => n + p[k], 0);
    const variation = [];
    let corrections = 0,
      regressions = 0;
    for (const row of base.replies.filter((x) => !x.excluded))
      for (const duty of row.checks) {
        const checks = pairs.map((p) =>
          p.replies
            .find((x) => x.name === row.name)
            .checks.find((c) => c.id === duty.id),
        );
        for (const c of checks) {
          if (!certain(c.tester) || !certain(c.review) || c.tester === c.review)
            continue;
          if (c.review === duty.reference) corrections++;
          else regressions++;
        }
        const flips = (key) =>
          new Set(checks.map((c) => c[key]).filter(certain)).size > 1;
        if (flips("review") || flips("tester"))
          variation.push({
            reply: row.name,
            check: duty.id,
            tester: flips("tester"),
            review: flips("review"),
          });
      }
    return {
      id: base.id,
      simMatches: base.matches,
      complete: complete.length,
      clean: pairs.filter((p) => p.qualified).length,
      matches: sum("matches"),
      falsePass: sum("falsePass"),
      falseFail: sum("falseFail"),
      failed: sum("failed"),
      unresolved: sum("unresolved"),
      correct: sum("correctChecks"),
      coverage: sum("coverage"),
      corrections,
      regressions,
      variation,
      medianTokens: median(complete.map((p) => p.tokens)),
      medianMs: median(complete.map((p) => p.elapsedMs)),
    };
  });
}
export function markdown(summary, runs) {
  return [
    "# Day 30 · revision 2 · " +
      runs.filter((r) => r.status === "complete" && r.reviews === 36).length +
      " of " +
      rounds +
      " rounds complete",
    "A–E contribute five scored replies and ten checks per round. F is unscored. Incomplete runs retain observations and cannot qualify.",
    "",
    "Profiles | Sim /5 | Clean rounds /5 | Matches /25 | False pass | False fail | Checks correct /50 | Reviewed checks that flipped | Fixed | Introduced | Median tokens | Median ms",
    "---|---|---|---|---|---|---|---|---|---|---|---",
    ...summary.map((p) =>
      [
        p.id,
        p.simMatches,
        p.clean,
        p.matches,
        p.falsePass,
        p.falseFail,
        p.correct,
        p.variation.filter((x) => x.review).length,
        p.corrections,
        p.regressions,
        p.medianTokens,
        p.medianMs,
      ]
        .map((x) => x ?? "—")
        .join(" | "),
    ),
    "",
    "Flips count distinct checks with both PASS and FAIL across rounds. Fixed and introduced compare conclusive tester and reviewer grades against the frozen reference.",
    "Performance medians use complete rounds. Both reviewers share one tester history per profile within each round. Pair costs overlap.",
    "",
    ...runs.map(
      (r, i) =>
        "- Round " +
        (i + 1) +
        " · " +
        r.status +
        " · " +
        r.reviews +
        "/36 reviews · " +
        r.calls +
        " calls · " +
        (r.tokens ?? "unknown") +
        " tokens",
    ),
    "",
    "A clean round requires complete verification with no flagged issues. Five clean rounds provide preliminary evidence on this fixture only.",
    "",
  ].join("\n");
}
