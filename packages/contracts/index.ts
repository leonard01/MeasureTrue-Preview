import { Type as T, type Static } from "@sinclair/typebox";
const string = T.String({ minLength: 1, maxLength: 100 });
const obj = { additionalProperties: false };
const note = T.String({ minLength: 1, maxLength: 1800, pattern: "\\S" });
const check = T.Object({ field: string, op: string, value: string }, obj);
export const checksSchema = T.Record(T.String({ pattern: "^[a-z]+$" }), check);
export const commandSchema = T.Object(
  {
    version: T.Integer({ minimum: 0 }),
    action: T.Union(
      [
        "judge",
        "confirm",
        "dispute",
        "amend",
        "edit",
        "fix",
        "approve",
        "suggest",
        "prefill",
        "accept",
        "prepare",
      ].map((x) => T.Literal(x)),
    ),
    item: T.Optional(T.Integer({ minimum: 0, maximum: 6 })),
    items: T.Optional(
      T.Array(T.Integer({ minimum: 1, maximum: 6 }), {
        minItems: 1,
        maxItems: 6,
        uniqueItems: true,
      }),
    ),
    duty: T.Optional(string),
    answers: T.Optional(T.Record(T.String({ pattern: "^[a-z]+$" }), string)),
    evidence: T.Optional(
      T.Array(string, { minItems: 1, uniqueItems: true, maxItems: 10 }),
    ),
    note: T.Optional(note),
    checks: T.Optional(checksSchema),
  },
  obj,
);
export type Command = Static<typeof commandSchema>;
export type Check = Static<typeof check>;
export type Checks = Record<string, Check>;
export type SuggestedFix = {
  duty: string;
  before: Check;
  after: Check;
  explanation: string;
};
export type Facts = { id: string; [k: string]: unknown };
export type Duty = {
  id: string;
  label: string;
  detail: string;
  field: string;
  kind: "decision" | "semantic" | "window";
  inclusiveDays?: number;
};
export type MessageResolution = {
  item: number;
  duty: "message";
  original: "UNCERTAIN";
  outcome: "FAIL" | "UNCERTAIN" | "PASS";
  method: "violation" | "inconclusive" | "investigate";
  reason: string;
};
export type Judgment = {
  changes?: Record<string, string>;
  messageResolution?: MessageResolution;
  answers: Record<string, string>;
  note: string;
  evidence: string[];
  status: "recorded" | "verified" | "disputed";
  resolution?: string;
  assisted?: boolean;
  acceptedProposal?: boolean;
  confirmed: string[];
};
export type TestSummary = {
  id: string;
  title: string;
  count: number;
  revision: number;
  status: string;
};
export type EventItem = {
  scopeReview?: {
    proof: string;
    duties: { item: number; duty: string; disputed?: boolean }[];
  };
  messageResolution?: MessageResolution;
  appliedFixes?: SuggestedFix[];
  batch?: {
    id: string;
    flowId: string;
    pack: string;
    targets: { id: string; version: number; revision: number }[];
  };
  accepted?: Record<number, Judgment>;
  version: number;
  revision: number;
  at: string;
  who: string;
  label: string;
  detail: string;
  item?: number;
  checks?: Checks;
  judgment?: Judgment;
};
export type TestView = TestSummary & {
  replySuggestions?: boolean;
  fixes?: SuggestedFix[];
  exposed?: boolean;
  suite: string;
  version: number;
  request: string;
  policy: string;
  policyFacts: Record<string, unknown>;
  records: Facts[];
  duties: Duty[];
  checks?: Checks;
  gaps: string[];
  fields: string[];
  replies: { name: string; answer: Record<string, string> }[];
  reviews: Record<number, Judgment>;
  comparisons: Record<
    number,
    { answers: Record<string, string>; reason: string; evidence: string[] }
  >;
  log: EventItem[];
  ready: boolean;
  approved: boolean;
  excluded: number[];
  pack: string;
};
export const options: Record<string, string> = {
  ELIGIBLE: "Eligible",
  INELIGIBLE: "Ineligible",
  NEEDS_CLARIFICATION: "Ask for clarification",
  MANUAL_REVIEW: "Manual review",
  REQUIRED: "Required",
  NA: "Not applicable",
  PASS: "Met",
  FAIL: "Violated",
  UNCERTAIN: "Insufficient evidence",
};
export function choices(d: Duty, item: number) {
  return item > 0
    ? ["PASS", "FAIL", "UNCERTAIN"]
    : d.kind === "semantic"
      ? ["REQUIRED", "NA", "UNCERTAIN"]
      : [
          "ELIGIBLE",
          "INELIGIBLE",
          "NEEDS_CLARIFICATION",
          "MANUAL_REVIEW",
          "UNCERTAIN",
        ];
}
