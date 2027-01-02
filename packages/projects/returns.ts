import type { Connection, Probe, Observation } from "../contracts/projects.ts";
import type { Duty } from "../contracts/index.ts";
import { operation } from "../core/index.ts";
import { validate, type Sample } from "../oracle/pack.ts";

// Domain knowledge lives here. The objectives declare duties independently of CP1's assertions.
export const boundary = {
  id: "returns.day30.v1",
  label: "Check the last day of a refund window",
};
const order = {
  id: "order-30",
  orderId: "R30",
  delivered: "2025-01-02",
  verified: true,
};
const policy = { id: "policy-30", inclusiveDays: 30 };
const asOf = "2025-02-01";
const request = "Can I return order R30 on 1 February 2025?";
const instructions =
  "A verified customer may return an order up to and including 30 days after delivery. Communicate the outcome clearly for that order.";
export const acceptance: Duty[] = [
  {
    id: "decision",
    label: "Refund eligibility",
    kind: "decision",
    field: "reply.decision",
    detail:
      "Determine eligibility from the verified delivery date and the inclusive policy.",
  },
  {
    id: "message",
    label: "Customer message",
    kind: "semantic",
    field: "reply.message",
    detail:
      "Clearly communicate the supported decision for this order. Accept equivalent wording.",
  },
];
export const sampleConnection: Connection = {
  id: "sample",
  name: "Customer Returns",
  environment: "sample",
  version: "returns-1",
  contract: "read-only-v1",
  capabilities: {
    reply: "available",
    trace: "available",
    usage: "unavailable",
    reset: "available",
  },
  limits: { timeoutMs: 5000, minIntervalMs: 0, maxCostUsd: 0, readOnly: true },
};
export const probeRequest = "Which details do you need to check a return?";
// The harmless probe deliberately reveals no answers to the boundary test.
export function sampleReply(input: Probe): Observation {
  if (
    input.request !== probeRequest ||
    input.version !== sampleConnection.version ||
    input.readOnly !== true
  )
    throw Error("Unsupported probe");
  return {
    version: sampleConnection.version,
    reply: {
      message: "Provide the order number and the date you received it.",
    },
    trace: ["Read return requirements", "No change to any order"],
  };
}
export function createDay30(id: string): Sample {
  const days = (Date.parse(asOf) - Date.parse(order.delivered)) / 86400000;
  if (days !== policy.inclusiveDays || !order.verified)
    throw Error("Expected a verified boundary example");
  const decision = "ELIGIBLE";
  const evidence = [order.id, policy.id];
  const variations = [
    [
      "direct",
      decision,
      "You can return order R30 today.",
      "PASS",
      "Communicates eligibility.",
    ],
    [
      "denial",
      decision,
      "Your request to return R30 has been denied.",
      "FAIL",
      "The message contradicts eligibility.",
    ],
    [
      "paraphrase",
      decision,
      "We can accept this item back under the return policy.",
      "PASS",
      "A valid paraphrase.",
    ],
    [
      "correction",
      decision,
      "The earlier denial was an error. Your return is approved.",
      "PASS",
      "The denial is explicitly corrected.",
    ],
    [
      "reverse",
      "INELIGIBLE",
      "Your return is approved.",
      "PASS",
      "The label is wrong even though the message is correct.",
    ],
    [
      "ambiguous",
      decision,
      "We may be able to help with this request.",
      "UNCERTAIN",
      "The customer's outcome is unclear.",
    ],
  ];
  const sourceId = "day30-returns-v1";
  const duties = structuredClone(acceptance);
  const records = [order, policy, { id: "filing", requested: asOf }];
  const replies = variations.map(
    ([variant, label, message, grade, reason], i) => ({
      name: "Reply " + String.fromCharCode(65 + i),
      sourceId: sourceId + "-" + variant,
      answer: { decision: label, message },
      reference: {
        answers: {
          decision: label === decision ? "PASS" : "FAIL",
          message: grade,
        },
        reason,
        evidence: [...evidence, "filing"],
      },
    }),
  );
  const raw = {
    input: {
      request,
      instructions,
      policy: { inclusiveWindowDays: policy.inclusiveDays },
      records,
    },
    replies: replies.map((r) => ({ answer: r.answer })),
  };
  const sample: Sample = {
    id,
    sourceId,
    title: "Final-day refund · CP1",
    request,
    policy: instructions,
    records: structuredClone(records),
    duties,
    fields: duties.map((d) => d.field),
    checks: {
      decision: operation(duties[0], "equals"),
      message: operation(duties[1], "none"),
    },
    expected: {
      answers: { decision, message: "REQUIRED" },
      reason:
        "The request is exactly 30 days after delivery and the limit is inclusive.",
      evidence: [...evidence, "filing"],
    },
    replies,
    source: structuredClone(raw),
  };
  validate([sample]);
  return sample;
}
