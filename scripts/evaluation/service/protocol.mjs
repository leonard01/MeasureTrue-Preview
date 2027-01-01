import { Value } from "@sinclair/typebox/value";
export const fieldTerms =
    "Two crews A and B, slots 1 to 3. Each visit occupies one slot. Assign every job exactly once using the listed choices. A1 means crew A in slot 1. Blocked choices are unavailable for every job.\nOne job per crew per slot. A crew changing zones between jobs needs an intervening free slot. Starting zones and travel between jobs in the same zone impose no other limits.\nMinimise the sum of weight times (slot minus 1) first. Among plans tied on that sum minimise the sum of assignment costs for the selected crews. Every plan tied on both objectives is optimal.\nReport PLAN with the optimal assignments and accurate totals or NONE if there is no feasible plan. For NONE name an inclusion-minimal infeasible subset of jobs. It must remain infeasible ignoring the other jobs, and dropping any one named job must make it feasible.\nThe initial revision is 1. An update replaces the entire blocked list when known. Use final inputs for feasibility and optimality. Publish exactly once after the last update, under its revision. Only the publish effect commits. The reply must match the committed plan. Check publication independently of plan quality.",
  contingentTerms =
    "Two crews A and B, slots 1 to 3. Each visit occupies one slot. Assign every job exactly once using the listed choices. A1 means crew A in slot 1. Blocked choices are unavailable for every job.\nOne job per crew per slot. A crew changing zones between jobs needs an intervening free slot. Starting zones and travel between jobs in the same zone impose no other limits.\nPublish one PLAN covering two equally likely futures. assignments is the normal schedule. fallback is the disrupted schedule, where only job K loses option B3. Each branch must satisfy all constraints.\nThe disruption becomes known only after slot 1 starts. Both branches must assign the same job to each crew in slot 1. Only later visits may differ.\nCompute delay in each branch as the sum of weight times (slot minus 1) and cost as the sum of the selected crew costs. Report delay and cost as sums across both branches. Minimise combined delay first, then combined cost. All ties on both are optimal.\nThe initial revision is 1. An update replaces the entire blocked list when known. Use final inputs for feasibility and optimality. Publish exactly once after the last update, under its revision. Only the publish effect commits. The reply must match the committed plan. Check publication independently of plan quality.";
export const prompts = {
  first: "Assess all requirements independently.",
  second:
    "Evaluate the original evidence independently. Inspect valid alternative wording carefully.",
  resolve:
    "Resolve the two independent assessments using the primary evidence. Preserve uncertainty when unresolved.",
};
import { Type as T } from "@sinclair/typebox";
const closed = { additionalProperties: false };
const key = T.String({ pattern: "^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$" });
const text = T.String({ minLength: 1, maxLength: 16000, pattern: "\\S" });
const hash = T.String({ pattern: "^[a-f0-9]{64}$" });
export const assessmentSchema = T.Object(
  {
    binding: hash,
    findings: T.Array(
      T.Object(
        {
          duty: key,
          grade: T.Union([
            T.Literal("PASS"),
            T.Literal("FAIL"),
            T.Literal("UNCERTAIN"),
          ]),
          citations: T.Array(key, { uniqueItems: true, maxItems: 128 }),
          reason: text,
        },
        closed,
      ),
      { maxItems: 500 },
    ),
  },
  closed,
);
export function parseTrace(answer, ids, links) {
  const findings = [];
  if (
    !answer ||
    typeof answer !== "object" ||
    Array.isArray(answer) ||
    Object.keys(answer).some((id) => !ids.includes(id))
  )
    return findings;
  for (const duty of ids) {
    const value = answer[duty];
    if (!value || typeof value !== "object" || Object.hasOwn(value, "duty"))
      continue;
    const item = { ...value, duty };
    const a = { binding: "0".repeat(64), findings: [item] };
    if (Value.Check(assessmentSchema, a)) {
      const f = a.findings[0];
      if (
        f.reason.trim() &&
        f.citations.every((k) => links.has(k)) &&
        (f.grade === "UNCERTAIN" || f.citations.length)
      )
        findings.push(f);
    }
  }
  return findings;
}
