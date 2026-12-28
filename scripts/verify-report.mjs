import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { digest } from "../packages/core/digest.ts";
import {
  inclusion,
  measure,
  resources,
  scopeOf,
} from "../packages/reporting/verification.ts";
import { scoreReplies } from "../packages/reporting/checkers.ts";

export function verifyReport({ seal, ...report }) {
  assert.equal(digest(report), seal, "Report changed");
  assert.equal(report.inclusion, inclusion);
  const check = ({ rows, scope, measured, usage }, work) => {
    assert.equal(scopeOf(rows), scope);
    assert.deepEqual(measure(rows), measured);
    assert.deepEqual(resources(work), usage);
  };
  if (report.schema === "checker-study-1") {
    for (const arm of report.arms) {
      assert.equal(arm.replies.length, 6);
      check(
        arm,
        arm.replies.map((r) => r.work),
      );
      assert.deepEqual(scoreReplies(arm.replies), arm.replyScores);
    }
    return report.arms.map((a) => ({
      rule: a.label,
      ...a.replyScores,
      coverage: a.measured.coverage,
      usage: a.usage,
    }));
  }
  assert.equal(report.schema, "profile-report-1");
  assert.deepEqual(resources(report.work), report.usage);
  for (const p of report.pairs) {
    const work = report.work.filter((w) => p.stages.includes(w.id));
    assert.equal(work.length, p.stages.length);
    check(p, work);
    assert.equal(
      p.eligible,
      !report.provisional &&
        report.mode === "live" &&
        report.status === "Complete" &&
        !p.missing &&
        p.measured.verified &&
        work.every((w) => !w.failed && !w.warnings),
    );
  }
  assert.deepEqual(
    report.pairs
      .filter((p) => p.eligible)
      .map(({ tp, rp, scope }) => ({ tp, rp, scope })),
    report.eligible,
  );
  return {
    usage: report.usage,
    eligible: report.eligible,
    pairs: report.pairs.map((p) => ({
      tp: p.tp,
      rp: p.rp,
      coverage: p.measured.coverage,
      accuracy: p.measured.accuracy,
    })),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(
    JSON.stringify(
      verifyReport(JSON.parse(readFileSync(process.argv[2], "utf8"))),
      null,
      2,
    ),
  );
