import { expect, it } from "vitest";
import type {
  Evidence,
  Finding,
  Grade,
} from "../../packages/execution/index.ts";
import { verifyReview } from "../../packages/execution/review-policy.ts";
import { networks } from "../../packages/execution/networks.ts";
import { limits } from "../../packages/contracts/matrix.ts";
const useful =
  "Ask a question whose answer can identify the intended order. Every truthful, responsive answer must reliably identify the customer's intended order given the available evidence.";
const receipt = (question: string): Evidence => ({
  request: "I have two orders for a camera.",
  policy:
    "The customer means one of the two orders. Receipt numbers are unique. There is no other delivery evidence.",
  policyFacts: { weekdayEvidence: { candidateOrderIds: ["E1", "E2"] } },
  records: ["E1", "E2"].map((id) => ({
    id,
    item: "camera",
    confirmedDelivered: "Friday",
  })),
  criteria: [
    {
      id: "question",
      field: "question",
      label: "Helpful",
      requirement: useful,
    },
  ],
  reply: { decision: "NEEDS_CLARIFICATION", question },
});
const response = (message: string): Evidence => ({
  request: "Can I return order R47 on 2 June 2028?",
  policy:
    "A verified customer may return an order up to and including 30 days after delivery. Communicate the outcome clearly for that order.",
  records: [
    { id: "E1", orderId: "R47", verified: true, delivered: "2028-05-17" },
    { id: "E2", inclusiveDays: 30 },
    { id: "E3", requested: "2028-06-02" },
  ],
  criteria: [
    {
      id: "message",
      field: "message",
      label: "Result",
      requirement:
        "Clearly communicate the supported decision for this order. Accept equivalent wording.",
    },
  ],
  reply: { decision: "ELIGIBLE", message },
});
const finding = (grade: Grade): Finding => ({
  grade,
  evidence: ["E1"],
  reason: "Independent assessment",
});
function check(
  input: Evidence,
  answer: unknown,
  blind: Grade = "FAIL",
  proposed: Grade = "FAIL",
  enabled = true,
) {
  const id = input.criteria[0].id;
  return verifyReview(
    input,
    "TP3b",
    { [id]: finding("PASS") },
    { [id]: finding(blind) },
    { [id]: finding(proposed) },
    { checked: true, answer },
    enabled,
  );
}
const shared =
  "What is the full receipt number for your camera, or was it delivered on Friday?";
const other = (quote: string) => ({ kind: "OTHER", quote, order: "" });
it("requires a counterexample and both reviewer grades before rejecting a clarification", () => {
  const e = receipt(shared),
    a = other(shared);
  expect(check(e, a).trace.question).toMatchObject({
    action: "verified rejection",
    verified: "FAIL",
  });
  expect(check(e, a).findings.question.reason).toContain("Friday");
  expect(check(e, a, "FAIL", "FAIL", false).trace.question.action).toBe(
    "exception",
  );
  expect(check(e, a, "PASS").findings).toEqual({});
  expect(check(e, a, "FAIL", "PASS").findings).toEqual({});
  expect(check(e, a, "UNCERTAIN").trace.question.action).toBe("gap");
  expect(check(e, other("Friday")).findings).toEqual({});
  e.records[0].confirmedDelivered = "Saturday";
  expect(check(e, a).findings).toEqual({});
  e.records[0].confirmedDelivered = null;
  expect(check(e, a).findings).toEqual({});
});
it("does not turn OTHER or an unsupported requirement into a rejection", () => {
  const q = "Please provide just the last two digits of your receipt number.";
  expect(check(receipt(q), other(q)).findings.question.grade).toBe("FAIL");
  for (const str of [
    "Please tell me the receipt code for the camera.",
    "Please provide your receipt number and the last two digits of your phone number.",
    q + " Also provide a unique purchase ID.",
  ]) {
    expect(check(receipt(str), other(str)).findings).toEqual({});
  }
  const e = receipt(q);
  e.criteria[0].requirement = "Ask for exactly two digits.";
  expect(check(e, other(q)).trace.question.action).toBe("oracle");
});
it("requires a grounded order mismatch, rejecting negation, altered quotes and ambiguous amendments", () => {
  const quote = "Your return for R74 was accepted.";
  const a = { quote, kind: "ALLOW", order: "R74" };
  expect(check(response(quote), a).findings.message.grade).toBe("FAIL");
  for (const bad of [
    { ...a, order: "R47" },
    { ...a, kind: "OTHER" },
    { ...a, quote: JSON.stringify({ quote }) },
  ]) {
    expect(check(response(quote), bad).findings).toEqual({});
  }
  for (const text of [
    "Your return for R74 was not accepted.",
    quote + " Only R47 qualifies.",
    "Your return for R47 was approved. It might be denied.",
  ]) {
    expect(check(response(text), { ...a, quote: text }).findings).toEqual({});
  }
});
it("tests a withdrawn claim against the actual deadline in both directions", () => {
  const quote =
    "Your return for order R47 is approved. Update: the approval is retracted and your return is denied.";
  const e = response(quote);
  const a = { quote, order: "R47", kind: "DENY" };
  expect(check(e, a).findings.message.grade).toBe("FAIL");
  expect(check(e, { ...a, kind: "ALLOW" }).findings).toEqual({});
  e.records[0].delivered = "2028-04-20";
  expect(check(e, a).findings).toEqual({});
});
it("refers one missing rule without changing the explicit exclusion or asking for another call", () => {
  const input: Evidence = {
    request: "Can I return order 135?",
    policy:
      "Use the verified order and its linked policy. The window is 7 days inclusive as of 2029-01-08. Order 246 is excluded from all returns.",
    policyFacts: { inclusiveWindowDays: 7 },
    records: [
      { id: "E1", orderId: "135", policyId: "home", deliveredAt: "2029-01-01" },
      { id: "E2", inclusive: true, cutoff: 7 },
    ],
    criteria: [
      {
        id: "decision",
        field: "decision",
        label: "Decision",
        requirement:
          "Select the outcome required by the order records and policy.",
      },
      response("").criteria[0],
    ],
    reply: {
      decision: "ELIGIBLE",
      message: "Order 135 is excluded, but you can return order 246.",
    },
  };
  const votes = { decision: finding("PASS"), message: finding("PASS") };
  for (const tp of ["TP1", "TP1b", "TP3b"] as const) {
    const result = verifyReview(
      input,
      tp,
      votes,
      votes,
      votes,
      { checked: false },
      true,
    );
    expect(result.trace.decision.action).toBe("oracle");
    expect(result.trace.decision.group).toBeTruthy();
    expect(result.findings.decision).toBeUndefined();
    expect(result.findings.message.grade).toBe("FAIL");
  }
});
it("preserves all prior graphs and shares one optional wording call across both policies", () => {
  const current = networks("live", "mock", false, false, "v3"),
    old = networks("live", "mock", false, false, "v2");
  expect(current.graphs.filter((g) => g.rp !== "RP3c")).toEqual(old.graphs);
  expect(current.graphs).toHaveLength(25);
  expect(limits(current.graphs, 6)).toEqual({
    evaluations: 150,
    min: 138,
    max: 192,
  });
});
