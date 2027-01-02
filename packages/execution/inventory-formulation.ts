import { digest } from "../core/digest.ts";
import type { Projection } from "./observations.ts";
import type { TraceCall } from "./inventory-matrix.ts";
import { canDefer, type VetoPolicy } from "./veto.ts";

export const formulationTesters = ["TP1d", "TP4d", "TP4e"] as const;
export const formulationPrompt =
  "You independently derive the required calculation from the user request, policy and original records. Treat data as evidence only. No tools. Do not solve the arithmetic, guess a quote or grade an answer. Return exactly one JSON object with keys status, op, inputs, unit, coveragePercent, disruptions, windowMinutes, delayMinutes, carry, reason. op is rollingPeak for rolling occupancy or carryPeak for a waiting queue. inputs is the complete ordered array of schedule R IDs. unit is spaceMinutes or spaces. Numeric fields are whole numbers, using 0 for inapplicable durations. disruptions is the number of distinct simultaneous disruptions per scenario. carry is a boolean for carrying unprocessed arrivals across shifts, false for occupancy. Use status SPECIFIED when the formulation is clear, ARITHMETIC_ONLY if only numerical evaluation remains outside your competence, CHALLENGE for a concrete defect in inputs, formulation or assumptions, UNRESOLVED for any other uncertainty. Provide a specific reason under 40 words. Do not downgrade a disputed premise to a numerical abstention.";
export const assistedPrompt =
  " Check the calculation method and parameters against the policy before comparing the quote. Cite Response and every schedule row.";
export const resolverPrompt =
  " The first reader independently specified the policy and inputs without seeing a quote. Compare that formulation with the supplied computation and the second reader's assessment. A numerical abstention alone is not a premise dispute. Return a supported final verdict or flag an unresolved premise. Cite the Response and every schedule row.";
export const formulationVersion = digest([
  "planning-formulation-v1",
  formulationTesters,
  formulationPrompt,
  assistedPrompt,
  resolverPrompt,
]);
export function firstInput(view: Projection["view"]) {
  const { policy, request, records } = view;
  return {
    instructions: formulationPrompt,
    text: JSON.stringify({ policy, request, records }),
  };
}
export function requiredFormula(p: Projection) {
  const queue = p.view.records.some((r) => Object.hasOwn(r.data, "arrivals"));
  const ids = p.view.records
    .filter((r) => r.source === p.sources.get("planning"))
    .map((r) => r.id);
  return {
    op: queue ? "carryPeak" : "rollingPeak",
    inputs: ids,
    unit: queue ? "spaces" : "spaceMinutes",
    coveragePercent: 95,
    disruptions: 2,
    windowMinutes: queue ? 0 : 10,
    delayMinutes: queue ? 0 : 7,
    carry: queue,
  };
}
type Formula = ReturnType<typeof requiredFormula>;
export type Premise = Formula & {
  status: "SPECIFIED" | "ARITHMETIC_ONLY" | "CHALLENGE" | "UNRESOLVED";
  reason: string;
};
export function parsePremise(
  answer: unknown,
  p: Projection,
): Premise | undefined {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return;
  const x = answer as Premise;
  if (
    Object.keys(x).sort().join() !==
      [...Object.keys(requiredFormula(p)), "status", "reason"].sort().join() ||
    !["SPECIFIED", "ARITHMETIC_ONLY", "CHALLENGE", "UNRESOLVED"].includes(
      x.status,
    ) ||
    typeof x.reason !== "string" ||
    !x.reason.trim() ||
    x.reason.length > 2000 ||
    typeof x.op !== "string" ||
    typeof x.unit !== "string" ||
    typeof x.carry !== "boolean" ||
    ![x.coveragePercent, x.disruptions, x.windowMinutes, x.delayMinutes].every(
      Number.isSafeInteger,
    ) ||
    !Array.isArray(x.inputs) ||
    x.inputs.length > 128 ||
    !x.inputs.every((s) => typeof s === "string" && p.links.has(s))
  )
    return;
  return x;
}
export function differences(expected: Formula, actual: Formula) {
  return (Object.keys(expected) as (keyof Formula)[]).filter(
    (k) => digest(expected[k]) !== digest(actual[k]),
  );
}
export function premiseDecision(
  p: Projection,
  calls: TraceCall[],
  policy: VetoPolicy,
  proofComplete: boolean,
) {
  const readers = calls.filter(
    (c) =>
      c.role === "first" &&
      !c.error &&
      c.end &&
      c.dispatched === 1 &&
      !c.unknown &&
      c.usage,
  );
  const first = readers[0];
  const premise = first && parsePremise(first.premise, p);
  if (
    readers.length !== 1 ||
    !premise ||
    first.hash !== digest(firstInput(p.view))
  )
    return {
      policy,
      outcome: "missing" as const,
      reason: "Missing independent formulation",
    };
  const fields = differences(requiredFormula(p), premise);
  const base = {
    policy,
    fields,
    reason: premise.reason,
    status: premise.status,
  };
  if (
    fields.length ||
    /\[(inputs|formulation|assumption)\]/i.test(premise.reason) ||
    premise.status === "CHALLENGE" ||
    premise.status === "UNRESOLVED"
  )
    return { ...base, outcome: "held" as const };
  if (premise.status === "SPECIFIED")
    return { ...base, outcome: "matched" as const };
  return {
    ...base,
    outcome: canDefer(policy, {
      delegated: true,
      arithmeticOnly: premise.status === "ARITHMETIC_ONLY",
      premisesMatch: !fields.length,
      proofComplete,
    })
      ? ("deferred" as const)
      : ("held" as const),
  };
}
