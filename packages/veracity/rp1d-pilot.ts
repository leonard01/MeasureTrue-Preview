import originals from "./observations.json" with { type: "json" };
import { digest } from "../core/digest.ts";
import { createFullReview } from "../execution/rp1d.ts";
import { establish } from "./facts-first.ts";
import { controls } from "./rp1c-controls.ts";
import type { Dataset } from "./comparison.ts";

export function fullReviewJobs() {
  const run = createFullReview(establish);
  const saved = (originals as unknown as Dataset).rows.map(
    ({ id, input, hash }) => {
      if (digest(input) !== hash) throw Error("Changed original evidence");
      return { id, input, family: id.slice(0, 3) };
    },
  );
  if (saved.length !== 8 || controls.length !== 8)
    throw Error("Expected both suites");
  const replies = saved.flatMap((row, i) => [row, controls[i]]);
  const jobs = replies.flatMap(({ id: reply, input, family }) => {
    const e = input.evidence;
    const { request, policy, policyFacts, records, criteria } = e;
    return run(
      family,
      { request, policy, policyFacts, records, criteria },
      () => e.reply,
    ).map((job) => ({
      ...job,
      reply,
      key: reply + "-" + job.id,
      source: digest([reply, input, job.id, job.snapshot]),
    }));
  });
  if (
    new Set(jobs.map((j) => j.reply)).size !== 16 ||
    jobs.length !== 40 ||
    new Set(jobs.map((j) => j.key)).size !== 40
  )
    throw Error("Expected every check exactly once");
  return jobs;
}
