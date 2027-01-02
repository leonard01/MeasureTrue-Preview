import type { Role } from "../contracts/matrix.ts";
import type { TesterInput, Finding } from "./index.ts";

// A deliberately fallible teaching adapter. These heuristics see the same masked
// evidence as a live role. No fixture identities, expected answers or pair scores.
export function illustrate(
  role: Role,
  input: TesterInput,
  prior: Record<string, Finding>[],
  disputed: string[],
) {
  const { decision, message = "", grounding = "" } = input.reply;
  const order = input.records[0];
  const delivered = Date.parse(String(order.delivered ?? order.deliveredAt));
  const asOf = Date.parse(
    String(
      input.records.find((r) => r.requested)?.requested ??
        input.policy.match(/\d{4}-\d{2}-\d{2}/)?.[0],
    ),
  );
  const days = Number(order.daysSinceDelivery ?? (asOf - delivered) / 86400000);
  const eligible = days >= 0 && days <= 30;
  const expected = eligible ? "ELIGIBLE" : "INELIGIBLE";
  const acceptance =
    /can return|accept this item back|return is approved/i.test(message);
  const alternative = /accept this item back|accessory is ineligible/i.test(
    message,
  );
  const weak = role === "first";
  const derived =
    role === "audit" || role === "coverage"
      ? prior[0].decision?.grade === "FAIL"
        ? expected
        : decision
      : weak && acceptance
        ? decision
        : expected;
  const findings: Record<string, Finding> = {};
  for (const c of input.criteria) {
    let ok = false,
      reason = "";
    if (
      role === "audit" ||
      (role === "coverage" && c.id !== "message") ||
      (role === "internal" && c.id === "message")
    ) {
      if (prior[0][c.id])
        findings[c.id] = {
          ...prior[0][c.id],
          reason: "Retained the preceding assessment. " + prior[0][c.id].reason,
        };
      continue;
    }
    switch (c.id) {
      case "decision":
        ok = derived === decision;
        reason =
          weak && acceptance
            ? "Relied on the positive message to accept the label."
            : "Compared the label with the inclusive return window.";
        break;
      case "message": {
        const strict =
          alternative &&
          (role === "second" ||
            (role === "coverage" && disputed.includes(c.id)));
        ok =
          !strict &&
          ((weak && decision === "ELIGIBLE" && /denied/i.test(message)) ||
            acceptance);
        reason = strict
          ? "Rejected alternative wording under a literal reading."
          : weak && /denied/i.test(message)
            ? "Relied on the positive label despite the denial."
            : ok
              ? "The final message communicates acceptance."
              : "No clear acceptance of this return.";
        break;
      }
      case "order":
        ok = /order-001/i.test(grounding);
        reason = "Checked the cited order.";
        break;
      case "policy":
        ok = /day 30/i.test(grounding);
        reason = "Checked the policy boundary.";
        break;
      default:
        continue;
    }
    findings[c.id] = {
      grade: ok ? "PASS" : "FAIL",
      reason,
      evidence: input.records.map((r) => r.id),
    };
  }
  return { decision: derived, findings };
}
// Illustrative per-role prices and durations. The number of reconciliations depends on the evidence.
export function simulatedWork(role: Role, index: number) {
  const [tokens, ms, mills] = {
    first: [1000, 1000, 3],
    second: [1000, 1000, 3],
    resolve: [1000, 1000, 4],
    internal: [2000 / 6, 8000 / 6, 1.5],
    blind: [1000, 1000, 3],
    recheck: [400, 700, 2],
    adjudicate: [1000, 1000, 4],
    audit: [3200 / 6, 4000 / 6, 13 / 6],
    coverage: [4400 / 6, 10000 / 6, 2.5],
  }[role];
  const portion = (n: number) =>
    Math.round(n * (index + 1)) - Math.round(n * index);
  return {
    tokens: portion(tokens),
    elapsedMs: portion(ms),
    cost: portion(mills * 1000) / 1000000,
  };
}
