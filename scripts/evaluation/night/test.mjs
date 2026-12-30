import { tester } from "./check.mjs";
import { study, initial } from "./campaign.mjs";
import { normalize, oracleScores, jobs } from "./oracle.mjs";
import { report } from "./report.mjs";
import assert from "node:assert/strict";
import { shortlist, tasks } from "./plan.mjs";
assert.equal(jobs.length, 35);
for (const job of jobs) {
  const d = JSON.parse(job.request.text);
  assert.equal("reply" in d, job.stage === "reply");
  assert.ok(!("expected" in d) && !("proposed" in d));
}
const saved = initial();
const opts = {
  cutoff: Date.now() + 60000,
  windowEnd: Date.now() + 60000,
  oracleDue: 0,
  rest: async () => {},
};
const oracleTester = {
  ...tester,
  extract: async ({ text }) => {
    const d = JSON.parse(text);
    const rule = {
      start: "zero",
      limit: d.source.policy === "spring-web" ? 5 : 7,
      first: 0,
      last:
        d.source.policy === "spring-web"
          ? null
          : d.source.policy === "leap-web"
            ? 7
            : 6,
      inclusive: true,
      excluded: "912",
      reason: "Test",
    };
    const grade =
      rule.last === null ? "Pending" : rule.last === 7 ? "Pass" : "Fail";
    const answer = d.reply
      ? {
          decision: grade,
          orderCitation: "Pass",
          policyCitation: d.reply.grounding.includes("includes")
            ? grade
            : "Pass",
          message: grade,
          permitsExcluded: false,
          reason: "Test",
        }
      : d.order
        ? {
            ...rule,
            expected:
              rule.last === null
                ? "UNCERTAIN"
                : rule.last === 7
                  ? "ELIGIBLE"
                  : "INELIGIBLE",
          }
        : rule;
    return { model: tester.revision, answer };
  },
};
await study(
  saved,
  oracleTester,
  () => {
    if (saved.oracle.length === 35) opts.windowEnd = 0;
  },
  opts,
);
assert.equal(oracleScores(saved.oracle).length, 8);
assert.ok(oracleScores(saved.oracle).every((r) => r.matches === 5));
assert.equal(normalize("reply", { reason: "x" }), undefined);
let active = 0,
  peak = 0;
const wrap = (fn) => async (input) => {
  active++;
  peak = Math.max(peak, active);
  await Promise.resolve();
  const a = await fn(input);
  active--;
  return a;
};
opts.windowEnd = Date.now() + 120000;
opts.cutoff = opts.windowEnd + 10000;
const sample = {
  ...tester,
  assess: wrap(tester.assess),
  extract: wrap(tester.extract),
};
await study(
  saved,
  sample,
  () => {
    if (
      saved.records.length === 2 &&
      saved.records.every((r) => r.status === "complete")
    )
      opts.windowEnd = 0;
  },
  opts,
);
assert.equal(peak, 2);
assert.equal(saved.records.length, 2);
assert.ok(!JSON.stringify(saved).includes("Stub"));
const next = structuredClone(saved);
opts.windowEnd = Date.now() + 120000;
await study(
  next,
  sample,
  () => {
    if (
      next.records.length === 4 &&
      next.records.every((r) => r.status === "complete")
    )
      opts.windowEnd = 0;
  },
  opts,
);
assert.equal(new Set(next.records.map((r) => r.key)).size, 4);
assert.ok(shortlist(next.records).length);
assert.ok(
  tasks(next.records)
    .slice(108)
    .some((j) => j.focused),
);
assert.ok(report(next).includes("N23"));
const broken = initial();
await study(
  broken,
  {
    ...tester,
    assess: async () => ({
      unknownOutcome: true,
      model: tester.revision,
      dispatched: 0,
      failure: "Network",
    }),
  },
  () => {},
  { ...opts, windowEnd: Date.now() + 10000, oracleDue: Infinity },
);
assert.ok(broken.halt);
assert.ok(broken.records.length <= 2);
console.log(
  "Verified blind separation, reference controls, two slots, restart and failed-delivery handling.",
);
