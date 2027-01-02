import { digest } from "../core/digest.ts";
import type { Assessment } from "../contracts/observations.ts";

type Vote = Assessment["findings"][number];
export type Witness = {
  duty: string;
  occurrence: string;
  rule: string;
  // A trusted adapter checks a predicate on the frozen projection.
  // Each group needs one of its listed, independently equivalent aliases.
  satisfied: boolean;
  required: string[][];
};
export type AuthorityBinding = {
  pin: string;
  revision: string;
  witnesses: Witness[];
};
export const authorityVersion = "obligation-authority-v1";

function supports(w: Witness | undefined, v: Vote) {
  return (
    !!w &&
    w.duty === v.duty &&
    v.grade === (w.satisfied ? "PASS" : "FAIL") &&
    w.required.length > 0 &&
    w.required.every((group) => group.some((k) => v.citations.includes(k)))
  );
}

// The binding is created before dispatch, outside the model's view. No
// reference, expected grade or natural-language similarity enters this check.
export function resolveObligation(
  first: Vote,
  challenge: Vote,
  decision: Vote,
  w?: Witness,
) {
  if (
    first.duty !== challenge.duty ||
    first.duty !== decision.duty ||
    (w && w.duty !== first.duty)
  )
    throw Error("Mismatched obligation");
  const receipt = (action: string, finding: Vote) => ({
    action,
    finding,
    rule: w?.rule,
    occurrence: w?.occurrence,
    evidence: digest([authorityVersion, w, first, challenge, decision]),
  });
  if (challenge.grade === "UNCERTAIN" || decision.grade === "UNCERTAIN")
    return receipt(
      "hold",
      challenge.grade === "UNCERTAIN" ? challenge : decision,
    );
  if (first.grade === challenge.grade || first.grade === decision.grade)
    return receipt(
      "unchanged",
      first.grade === challenge.grade ? first : decision,
    );
  // A new conclusive verdict needs a supported objection AND resolution.
  if (
    challenge.grade === decision.grade &&
    supports(w, challenge) &&
    supports(w, decision)
  )
    return receipt("authorised", decision);
  if (supports(w, first)) return receipt("retained", first);
  return receipt("unproven", {
    duty: first.duty,
    grade: "UNCERTAIN",
    citations: [],
    reason: "No supported resolution for this obligation.",
  });
}
