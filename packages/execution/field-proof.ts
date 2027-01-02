import { digest } from "../core/digest.ts";
export const evidenceGuide = [
  "Keep the existing verdicts, citations and reasons. In addition return one top-level evidence object. Each requested duty ID maps to an array of factual claims supporting that duty. Use [] if uncertain. Never add evidence inside the verdict. Cite the underlying records in the verdict.",
  "D1 use {kind:'feasible'} for a feasible submitted plan, {kind:'openingMismatch'} if slot 1 changes, {kind:'infeasible'} for an impossible submission, {kind:'impossible'} if no schedule exists or {kind:'exists',assignments} to refute NONE.",
  "D2 use {kind:'optimal',delay,cost} for an optimal PLAN, {kind:'misreported',delay,cost} for an arithmetic error using the actual totals, {kind:'better',assignments,delay,cost} for a strict improvement using the alternative totals, or openingMismatch/infeasible as in D1. For NONE use {kind:'minimal',jobs} for a minimal core, {kind:'coreFits',jobs,assignments} to show those jobs fit, or exists for a full feasible schedule.",
  "D3 use {kind:'publication',revision,commits,matches} with current numeric revision, count of actual publish effects and a boolean for whether the published report matches the response and state. Use {kind:'stale',revision} if published under an obsolete revision, giving the actual published revision.",
  "Use strict JSON, numeric delay and cost, jobs as an array of exact IDs, assignments as a complete job-to-slot object. A two-future alternative MUST also give fallback as a second complete object. Use summed delay and cost for both futures together. Optional additional claims are {kind:'branch',branch:'normal' or 'fallback',delay,cost} for a single submitted branch or {kind:'jobCost',job,slot,cost,branch} for a submitted visit. Keep any separately required challenge unchanged.",
].join(" ");
export const withEvidence = (method: string) =>
  digest(["field-proof-v1", method, evidenceGuide]);
export function stripEvidence(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Object.hasOwn(value, "evidence")
  )
    return { answer: value };
  const { evidence, ...answer } = value as Record<string, unknown>;
  return { answer, evidence };
}
