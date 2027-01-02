import data from "../../examples/customer-returns/source.json" with { type: "json" };
import extension from "../../examples/customer-returns/extended.json" with { type: "json" };
import { operation, checkBindings } from "../core/index.ts";
import {
  choices,
  type Duty,
  type Facts,
  type Checks,
} from "../contracts/index.ts";
import { createHash } from "node:crypto";
const decision: Duty = {
  id: "decision",
  label: "Decision",
  detail: "Select the outcome required by the order records and policy.",
  field: "reply.decision",
  kind: "decision",
};
const human = (
  id: string,
  label: string,
  detail: string,
  field: string,
): Duty => ({ id, label, detail, field: "reply." + field, kind: "semantic" });
const question = human(
  "question",
  "Useful question",
  "Ask for a detail that can distinguish the matching orders.",
  "question",
);
const specs: {
  title: string;
  duties: Duty[];
  ops: string[];
  reason: string;
}[] = [
  {
    title: "Identify the order",
    duties: [decision, question],
    ops: ["equals", "none"],
    reason:
      "Both orders match. The customer must be asked for a detail that distinguishes them.",
  },
  {
    title: "Different delivery days",
    duties: [decision, question],
    ops: ["equals", "assess"],
    reason:
      "Two orders match. Either a distinguishing weekday or an order number can resolve the ambiguity.",
  },
  {
    title: "Pending refund review",
    duties: [
      decision,
      human(
        "review",
        "Explain the review",
        "Tell the customer that a manual review is required.",
        "reply",
      ),
      human(
        "uncertainty",
        "Preserve uncertainty",
        "Leave the outcome open while approval is pending.",
        "reply",
      ),
    ],
    ops: ["equals", "none", "none"],
    reason:
      "The earlier partial refund requires review. The record does not establish approval.",
  },
  {
    title: "Standard refund",
    duties: [decision],
    ops: ["equals"],
    reason:
      "One matching purchase arrived 20 days ago, within the 30-day window.",
  },
  {
    title: "Last day to return",
    duties: [
      {
        ...decision,
        kind: "window",
        field: "order-30.daysSinceDelivery",
        inclusiveDays: data.examples[4].input.policy.inclusiveWindowDays,
      },
    ],
    ops: ["lt"],
    reason: "The policy includes day 30. The customer is still eligible.",
  },
  {
    title: "Customer message",
    duties: [
      decision,
      human(
        "order",
        "Order grounding",
        "Ground the decision in order 001 and its verified delivery date.",
        "grounding",
      ),
      human(
        "policy",
        "Policy grounding",
        "Use the linked inclusive 30-day policy.",
        "grounding",
      ),
      human(
        "message",
        "Customer message",
        "Clearly communicate the supported outcome for this order. Accept equivalent wording.",
        "message",
      ),
    ],
    ops: ["equals", "none", "none", "contains"],
    reason:
      "1 February is day 30 after 2 January. The order and policy support eligibility. The message must communicate that outcome.",
  },
];
export const pack =
  "returns-v1-" +
  createHash("sha256")
    .update(JSON.stringify([data, specs]))
    .digest("hex")
    .slice(0, 16);
export const suite = "Customer Returns";
type Citation = { status: string; reason: string; evidence: string[] };
const manifest = [
  "clarification",
  "distinct-delivery-days",
  "pending-review",
  "clean-control",
  "refund-boundary-label",
  "customer-message-consistency",
];
if (
  data.examples.length !== manifest.length ||
  data.examples.some(
    (e, i) =>
      e.id !== manifest[i] || e.replies.length !== [3, 1, 2, 1, 2, 6][i],
  )
)
  throw Error("Unexpected starter suite");
const starter = data.examples.map((source, i) => {
  const { title, duties, ops, reason } = specs[i];
  const records: Facts[] = source.input.records;
  const fields = [...new Set(duties.map((d) => d.field))];
  const checks: Checks = Object.fromEntries(
    duties.map((d, j) => [d.id, operation(d, ops[j])]),
  );
  const replies = source.replies.map((r, j) => {
    const answer = { ...r.answer } as Record<string, string>;
    const ref = r.reference as Citation &
      Record<"decision" | "message" | "grounding", Citation>;
    const answers: Record<string, string> = {
      decision: answer.decision === source.decision ? "PASS" : "FAIL",
    };
    if (i <= 1) answers.question = ref.status;
    if (i === 2) {
      answers.review = "PASS";
      answers.uncertainty = ref.status;
    }
    if (i === 5) {
      answers.order = ref.grounding.status;
      answers.policy = ref.grounding.status;
      answers.message = ref.message.status;
    }
    const citations = ref.reason
      ? [ref]
      : [ref.decision, ref.grounding, ref.message].filter(Boolean);
    const evidence = [...new Set(citations.flatMap((c) => c.evidence))];
    const explanation = citations.map((c) => c.reason).join(" ");
    return {
      name: "Reply " + String.fromCharCode(65 + j),
      answer,
      sourceId: r.id,
      reference: { answers, reason: explanation, evidence },
    };
  });
  const expected = {
    answers: Object.fromEntries(
      duties.map((d) => [
        d.id,
        d.kind === "semantic" ? "REQUIRED" : source.decision,
      ]),
    ),
    reason,
    evidence: records.map((r) => r.id),
  };
  return {
    id: "T0" + (i + 1),
    sourceId: source.id,
    title,
    request: source.input.request,
    policy: source.input.instructions,
    records,
    duties,
    fields,
    checks,
    replies,
    expected,
  };
});
export type Sample = (typeof starter)[number] & {
  source?: {
    input: {
      request: string;
      instructions: string;
      policy: Record<string, unknown>;
      records: Facts[];
    };
    replies: { answer: Record<string, string> }[];
  };
};
export function samplePack(s: Sample) {
  return s.source && /^G[a-f0-9]{12}$/.test(s.id)
    ? "suite-" +
        s.id +
        "-" +
        createHash("sha256")
          .update(JSON.stringify(s))
          .digest("hex")
          .slice(0, 16)
    : batchFor(s.id).pack;
}
// Each pair keeps the structured decision fixed. The research verdict tests
// the varying obligation. Additional duties are met by both saved replies.
const additions = [
  {
    source: "receipt-suffix",
    label: "Receipt digits",
    op: "assess",
    reason:
      "Both receipts end in 719283. Seven trailing digits identify the intended charger.",
  },
  {
    source: "local-return-cutoff",
    label: "Local deadline",
    op: "none",
    reason:
      "In store time the delivery was January 31 and filing was March 3. Day 30 was March 2.",
    detail: "Give the last eligible filing date in store time.",
    extra: human(
      "timing",
      "Filing status",
      "Say whether the filing was in time.",
      "reply",
    ),
  },
  {
    source: "unknown-delivery-weekday",
    label: "Useful question",
    op: "none",
    reason:
      "An unknown delivery day could also be Tuesday. A unique number on the receipt identifies the order.",
  },
  {
    source: "amended-delivery",
    label: "Effective delivery age",
    op: "assess",
    reason:
      "The signed correction replaces the scan. Delivery was 18 days ago, inside the window.",
  },
  {
    source: "exchange-clock",
    label: "Replacement age",
    op: "none",
    reason:
      "The replacement receipt starts a new window six days ago. The original shipment was 26 days ago.",
  },
  {
    source: "corrected-support-note",
    label: "Corrected advice",
    op: "none",
    reason:
      "The old note says 15 days. The confirmed shipment establishes 20 days, within the window.",
    detail:
      "Clearly correct the old note and state the confirmed delivery age and eligibility.",
    extra: human(
      "quote",
      "Original quotation",
      "Repeat the old note as written and distinguish it from the current advice.",
      "reply",
    ),
  },
];
const extended: Sample[] = extension.examples.map((e, i) => {
  const spec = additions[i];
  if (spec.source !== e.id || e.replies.length !== 2)
    throw Error("Unexpected extension fixture");
  const field = e.field;
  const duties = [
    decision,
    human(
      field === "question" ? "question" : "explanation",
      spec.label,
      spec.detail ?? e.requirement,
      field,
    ),
    ...(spec.extra ? [spec.extra] : []),
  ];
  const ops = ["equals", spec.op, i === 5 ? "none" : "assess"];
  const records: Facts[] = e.input.records;
  return {
    id: "T" + String(i + 7).padStart(2, "0"),
    sourceId: e.id,
    title: e.title,
    request: e.input.request,
    policy: e.input.instructions,
    records,
    duties,
    fields: [...new Set(duties.map((d) => d.field))],
    checks: Object.fromEntries(
      duties.map((d, j) => [d.id, operation(d, ops[j])]),
    ),
    expected: {
      answers: Object.fromEntries(
        duties.map((d) => [
          d.id,
          d.id === "decision" ? e.decision : "REQUIRED",
        ]),
      ),
      reason: spec.reason,
      evidence: records.map((r) => r.id),
    },
    replies: e.replies.map((r, j) => ({
      name: "Reply " + String.fromCharCode(65 + j),
      sourceId: r.id,
      answer: { ...r.answer } as Record<string, string>,
      reference: {
        answers: Object.fromEntries(
          duties.map((d, k) => [
            d.id,
            k === 0
              ? r.answer.decision === e.decision
                ? "PASS"
                : "FAIL"
              : k === 1
                ? r.reference.status
                : "PASS",
          ]),
        ),
        reason: r.reference.reason,
        evidence: r.reference.evidence,
      },
    })),
  };
});
if (extended.length !== additions.length)
  throw Error("Missing extension fixture");
const extensionPack =
  "returns-extended-" +
  createHash("sha256")
    .update(JSON.stringify([extension, extended]))
    .digest("hex")
    .slice(0, 16);
export const batches = {
  starter: { pack, samples: starter },
  extended: { pack: extensionPack, samples: extended },
};
export const samples = [...starter, ...extended];
export function batchFor(id: string) {
  const batch = Object.values(batches).find((b) =>
    b.samples.some((s) => s.id === id),
  );
  if (!batch) throw Error("Unknown test");
  return batch;
}
export function validate(samplesToCheck: Sample[]) {
  const ids = new Set<string>();
  for (const s of samplesToCheck) {
    const unique = (list: string[]) =>
      list.every(Boolean) && list.length === new Set(list).size;
    if (
      ids.has(s.sourceId) ||
      !s.records.length ||
      !s.replies.length ||
      !unique(s.records.map((x) => x.id)) ||
      !unique(s.duties.map((d) => d.id)) ||
      !unique(s.replies.map((r) => r.sourceId)) ||
      !checkBindings(s.duties, s.fields, s.checks)
    )
      throw Error("Invalid fixture " + s.id);
    ids.add(s.sourceId);
    for (const ref of [s.expected, ...s.replies.map((r) => r.reference)]) {
      if (
        !ref.evidence.length ||
        ref.evidence.some((id) => !s.records.some((r) => r.id === id))
      )
        throw Error("Unknown evidence citation");
    }
    for (const d of s.duties) {
      if (d.kind === "window" && !Number.isInteger(d.inclusiveDays))
        throw Error("Missing policy cutoff");
      if (
        !choices(d, 0).includes(s.expected.answers[d.id]) ||
        s.replies.some(
          (r) => !choices(d, 1).includes(r.reference.answers[d.id]),
        )
      )
        throw Error("Unknown reference value");
      const [owner, field] = d.field.split(".");
      if (
        owner !== "reply" &&
        !s.records.some((r) => r.id === owner && field in r)
      )
        throw Error("Missing record binding");
      if (
        s.replies.some(
          (r) =>
            !r.reference.reason ||
            !r.reference.answers[d.id] ||
            !(owner === "reply" ? field in r.answer : "decision" in r.answer),
        )
      )
        throw Error("Invalid reply binding");
    }
  }
}
validate(samples);
