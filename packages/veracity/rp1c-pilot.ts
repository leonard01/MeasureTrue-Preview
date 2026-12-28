import { digest } from "../core/digest.ts";
import { factBinder } from "../execution/rp1c.ts";
import { establish } from "./facts-first.ts";
import { adjudicationJobs } from "./rp1b-pilot.ts";
export function factJobs() {
  const bind = factBinder(establish);
  return adjudicationJobs().map((job) => {
    const result = bind(job.reply.slice(0, 3), job.payload)(job.payload);
    return {
      ...job,
      ...result,
      source: digest([job.source, job.hash, result.snapshot]),
    };
  });
}
