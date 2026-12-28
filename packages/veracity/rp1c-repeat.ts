import { digest } from "../core/digest.ts";
import { reviewInput, resolve } from "../execution/rp1.ts";
import { controls } from "./rp1c-controls.ts";
import { reviewJobs } from "./rp1-pilot.ts";
import type { FreshStudy } from "./rp1c-comparison.ts";

export const repeatTrial = "rp1a-prior-1";
export function repeatJobs() {
  const t = reviewJobs().find((j) => j.key === "TP1-T08D")!.payload;
  const f = controls.find((c) => c.id === "F2")!.input.evidence;
  return [0, 1, 2].flatMap((round) =>
    (round % 2 ? ["F2", "T08D"] : ["T08D", "F2"]).flatMap((id) => {
      const patterns =
        (round + Number(id === "F2")) % 2 ? ["FAIL", "PASS"] : ["PASS", "FAIL"];
      return patterns.map((value) => {
        const grades = { decision: value, explanation: "FAIL", timing: value };
        const payload = reviewInput(id === "T08D" ? t : f, grades);
        const key = [id, round + 1, value].join("-");
        return {
          key,
          payload,
          hash: digest(payload),
          source: digest([repeatTrial, key, payload]),
        };
      });
    }),
  );
}
export function repeatReport(study: FreshStudy) {
  const jobs = repeatJobs();
  if (study.trial !== repeatTrial || study.results.length !== jobs.length)
    throw Error("Incomplete review comparison");
  const results = jobs.map((j) => {
    const row = study.results.find((r) => r.key === j.key);
    if (!row) throw Error("Missing repeat");
    const { seal, ...saved } = row;
    if (
      seal !== digest(saved) ||
      row.source !== j.source ||
      row.hash !== j.hash
    )
      throw Error("Changed repeat");
    const fields = resolve(j.payload, row.metric.failed ? null : row.answer);
    const [id, round, prior] = j.key.split("-");
    const expected = id === "T08D" ? "PASS" : "FAIL";
    const decision = fields.decision.after,
      timing = fields.timing.after;
    return {
      id,
      round,
      prior,
      expected,
      decision,
      timing,
      deadline: fields.explanation.after,
      correct: Number(decision === expected) + Number(timing === expected),
    };
  });
  const count = (right: boolean) =>
    results
      .filter((r) => (r.prior === r.expected) === right)
      .reduce((n, r) => n + r.correct, 0);
  return {
    results,
    correctPrior: count(true),
    incorrectPrior: count(false),
    tokens: study.results.reduce((n, r) => n + (r.metric.tokens ?? 0), 0),
    wallMs: study.wallMs,
    failures: study.results.filter((r) => r.metric.failed).length,
  };
}
