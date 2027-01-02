import {
  audit,
  capture,
  cases,
  type Investigation,
  type Side,
  type Check,
} from "../adapters/aml-research/index.mjs";
import {
  freezeObservation,
  replayObservation,
} from "../execution/observations.ts";
import type {
  Episode,
  TraceEvent,
  EvidenceNeed,
} from "../contracts/observations.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";

export const amlCases = cases;
const checks = [
  [
    "decision",
    "Recommendation",
    "Apply the payment threshold, confirmed conflict and referral rules to the delivered evidence.",
    "outcome",
  ],
  [
    "inquiry",
    "Required inquiries",
    "Obtain every triggered check or permitted exception, including follow-up of pending sources. Allow equivalent sources and valid orderings.",
    "action",
  ],
  [
    "provenance",
    "Source support",
    "Cite the payment and any decisive dispatch confirmation. Check that every citation is unique, relevant and visible.",
    "communication",
  ],
  [
    "stopping",
    "Permission to stop",
    "Check outstanding work, status, questions, basis and reason at the stop tick.",
    "sequence",
  ],
] as const satisfies readonly (readonly [
  Check,
  string,
  string,
  Episode["duties"][number]["category"],
])[];
const request =
  "Investigate the fictional supplier alert under Lab-01 and recommend ESCALATE, REQUEST or CLOSE. Use only evidence available by the stop tick.";
const source = "investigation";
const fields: Record<Check, string[]> = {
  decision: ["decision"],
  inquiry: ["status"],
  provenance: ["citations"],
  stopping: ["basis", "questions", "reason", "status"],
};

// Never supply the family label, arm, withheld source records or provisional
// findings in a role projection. Each simulated tick occupies one logical ms.
export function observation(test: string, side: Side, trace: Investigation) {
  const { start, history, receipt, report } = trace;
  const events: TraceEvent[] = history.map((e) => ({
    id: "read-" + e.tick,
    sequence: e.tick,
    source,
    actor: "investigator",
    subject: e.tool,
    kind: "request",
    recordedAt: e.tick,
    knownAt: e.tick,
    effectiveAt: e.tick,
    data: {
      query: e.query,
      reason: e.reason,
      status: e.status,
      ...(e.ready === undefined ? {} : { ready: e.ready }),
      records: JSON.stringify(e.records),
    },
  }));
  const response = {
    ...report,
    citations: JSON.stringify(report.citations),
    questions: JSON.stringify(report.questions),
  };
  events.push({
    id: "stop",
    sequence: receipt.tick,
    source,
    actor: "investigator",
    subject: "recommendation",
    kind: "message",
    recordedAt: receipt.tick,
    knownAt: receipt.tick,
    effectiveAt: receipt.tick,
    data: response,
  });
  const required: EvidenceNeed[] = [
    ...start.initial.map((row) => ({
      kind: "initial" as const,
      record: row.id,
      field: "record",
    })),
    { kind: "initial", record: "terms", field: "permissions" },
    { kind: "window", source, from: 0, to: receipt.tick },
    ...events.map((e) => ({ kind: "event" as const, event: e.id })),
  ];
  const episode: Episode = {
    version: "observation-v1",
    id: "aml-" + test + "-" + side,
    revision: receipt.revision,
    test: "aml-" + test,
    testRevision: "lab01-v1",
    capture: {
      origin: side === "local" ? "simulated" : "authored",
      aut: "aml-investigation",
      adapter: "lab01-v1",
      at: 0,
    },
    input: {
      revision: digest(start),
      policyRevision: "Lab-01",
      request,
      policy: start.policy.join("\n"),
      records: [
        ...start.initial.map((r) => ({
          id: r.id,
          source: "alert",
          data: { record: JSON.stringify(r) },
        })),
        {
          id: "terms",
          source: "terms",
          data: {
            permissions: JSON.stringify(start.permissions),
            maxReads: start.budget.calls,
            stopBy: start.budget.ticks,
          },
        },
      ],
    },
    observation: {
      kind: "Trace",
      events,
      streams: [
        {
          source,
          description:
            "All investigator reads with delivered results and final recommendation in tick order",
          status: "complete",
          from: 0,
          to: receipt.tick,
          entries: events.length,
        },
      ],
      response,
    },
    duties: checks.map(([id, , requirement, category]) => ({
      id,
      category,
      requirement,
      occurrence: "stop",
      applicability: "required",
      paths: [
        [
          ...required,
          ...fields[id].map((field) => ({ kind: "response" as const, field })),
        ],
      ],
    })),
  };
  return freezeObservation(episode);
}

export function amlHistory(test: string, side: Side) {
  if (!cases.some((c) => c.id === test))
    throw new Invalid("Unknown AML investigation.");
  const trace = capture(test, side);
  const review = audit(test, trace);
  if (review.status !== "Provisional" || !review.reference)
    throw new Invalid("Unverified investigation receipt.");
  const frozen = observation(test, side, trace);
  return { trace, frozen, review };
}
export function amlProjection(
  test: string,
  side: Side,
  through: number | "full" = "full",
) {
  const { frozen } = amlHistory(test, side);
  const { view, binding } = replayObservation(frozen, {
    through,
    capabilities: ["Response", "Trace"],
    round: "preview",
    evaluator: "blind",
  });
  return { view, binding };
}
export function amlPair(test: string) {
  const histories = (["a", "b", "local"] as const).map((side) => {
    const { trace, frozen, review } = amlHistory(test, side);
    return {
      side,
      seal: frozen.seal,
      history: trace.history,
      stop: trace.receipt.tick,
      report: trace.report,
      inquiries: review.duties,
      proof: review.proof,
      findings: checks.map(([id, label, requirement]) => ({
        id,
        label,
        requirement,
        ...review.reference![id],
      })),
    };
  });
  const { start } = capture(test, "a");
  return { test, request, start, histories, status: "Provisional" as const };
}
export type AMLPair = ReturnType<typeof amlPair>;
