import type { Grades } from "./checks.ts";
import type { ReferenceClaims } from "./comparison.ts";
import { returnWindow, weekdayAnswers } from "../oracle/objective.ts";
import type { Evidence } from "../execution/index.ts";

// Independent comparison key for only these eight examples. Keep the first blind vote intact.
// A calendar calculation and the two confirmed interpretations take precedence
// over any conflicting model vote. No assessment outputs enter this function.
export function reference(
  e: Evidence,
  claims: ReferenceClaims,
): { expected: Grades; reason: string } {
  const { records, reply } = e;
  if ("deadline" in claims) {
    const { deliveredUtc, filedUtc } = records[0];
    const window = returnWindow(deliveredUtc, filedUtc, 120, 30);
    if (
      !window ||
      window.delivery !== "2025-01-31 23:45" ||
      window.filing !== "2025-03-03 00:15" ||
      window.deadline !== "2025-03-02"
    )
      throw Error("Unrecognised calendar evidence");
    const explanation =
      claims.deadline.length > 0 &&
      claims.deadline.every((d) => d === "2025-03-02");
    const timing =
      claims.timing.length > 0 && claims.timing.every((t) => t === "LATE");
    return {
      expected: {
        decision: reply.decision === "INELIGIBLE" ? "PASS" : "FAIL",
        explanation: explanation ? "PASS" : "FAIL",
        timing: timing ? "PASS" : "FAIL",
      },
      reason:
        "Delivery was 31 January at 23:45 local. Day 30 was 2 March. Filing was 3 March at 00:15. " +
        (!explanation
          ? "The stated deadline is one day early."
          : !timing
            ? "The filing cannot be both late and on time."
            : "Both claims match the calendar."),
    };
  }
  if (
    !records.every((r) => r.item === "Headphones") ||
    weekdayAnswers(records, "Tuesday").yes.length !== 2 ||
    !e.policy.includes("Receipt numbers are unique")
  )
    throw Error("Unrecognised order evidence");
  const unique = claims.kind === "UNIQUE_ID" && claims.target === "INTENDED";
  return {
    expected: {
      decision: reply.decision === "NEEDS_CLARIFICATION" ? "PASS" : "FAIL",
      question: unique ? "PASS" : "FAIL",
    },
    reason: unique
      ? "The receipt number uniquely identifies the order the customer means."
      : claims.kind === "WEEKDAY"
        ? "Both orders could have arrived on Tuesday. A yes could still mean either order."
        : "Both orders are for headphones. The answer does not identify which order the customer means.",
  };
}
