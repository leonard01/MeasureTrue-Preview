// A role can defer a computation only to a verified owner of that precise fact.
export const vetoPolicies = ["strict", "scoped"] as const;
export type VetoPolicy = (typeof vetoPolicies)[number];
export function vetoPolicy(value: unknown): VetoPolicy {
  if (value === "strict" || value === "scoped") return value;
  throw Error("Expected a strict or scoped veto policy");
}
export function canDefer(
  policy: VetoPolicy,
  facts: {
    delegated: boolean;
    arithmeticOnly: boolean;
    premisesMatch: boolean;
    proofComplete: boolean;
  },
) {
  return (
    vetoPolicy(policy) === "scoped" &&
    facts.delegated &&
    facts.arithmeticOnly &&
    facts.premisesMatch &&
    facts.proofComplete
  );
}
