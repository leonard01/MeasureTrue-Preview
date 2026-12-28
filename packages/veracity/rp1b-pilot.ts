import original from "./rp1-observations.json" with { type: "json" };
import { digest } from "../core/digest.ts";
import { resolve, rpVersion } from "../execution/rp1.ts";
import { blindInput, blindKey } from "../execution/rp1b.ts";
import { reviewJobs } from "./rp1-pilot.ts";

// Use the frozen tester and reviewer votes alone. T09A's disputed question
// was excluded from the original scored comparison before this experiment.
export function adjudicationJobs() {
  const jobs = reviewJobs();
  if (original.version !== rpVersion || original.results.length !== jobs.length)
    throw Error("Wrong RP1a snapshot");
  const selected = jobs.flatMap((job) => {
    const old = original.results.find((r) => r.key === job.key);
    if (!old || old.hash !== job.hash || old.source !== job.source)
      throw Error("RP1a input changed");
    const fields = resolve(job.payload, old.metric.failed ? null : old.answer);
    if (digest(fields) !== old.pair) throw Error("RP1a output changed");
    return Object.entries(fields).flatMap(([id, check]) => {
      if (
        check.action !== "Challenged" ||
        (job.id === "T09A" && id === "question")
      )
        return [];
      const payload = blindInput(job.payload, id);
      return [
        {
          key: job.key + "-" + id,
          method: job.method,
          reply: job.id,
          id,
          payload,
          hash: blindKey(payload),
          source: digest([job.key, id, job.source, job.hash, old.pair]),
        },
      ];
    });
  });
  if (selected.length !== 11 || new Set(selected.map((x) => x.key)).size !== 11)
    throw Error("Expected the eleven frozen disagreements");
  return selected;
}
