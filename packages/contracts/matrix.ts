import { Type as T, type Static } from "@sinclair/typebox";
export const tpLabels = {
  TP1: "One tester independently checks every requirement without tools.",
  TP1b: "Freeze source facts, extract claims with one blinded tester, then check each field independently.",
  TP2: "An internal reviewer checks one tester’s findings before the verdict.",
  TP3b: "Compare a direct assessment with independently extracted claims and frozen facts. Resolve differences.",
  TP3: "Two independent testers assess the reply. A third resolves disagreements.",
};
export const rpLabels = {
  RP1: "A reviewer checks the completed verdict against the evidence.",
  RP3a: "Grade every duty blind, then adjudicate disagreements with the tester.",
  RP3b: "Verify calculations, recheck supported wording once and refer missing rules to the Oracle.",
  RP3c: "Check source rules and confirm rejections with evidence. Refer ambiguous rules to the Oracle.",
  RP2: "A separate audit checks verdict quality and looks for missing requirements.",
};
export type TestProfile = keyof typeof tpLabels;
export type ReviewProfile = keyof typeof rpLabels;
export const availableTPs = (Object.keys(tpLabels) as TestProfile[]).sort(),
  tpIds: TestProfile[] = availableTPs.filter((t) => !t.endsWith("b")),
  availableRPs = (Object.keys(rpLabels) as (keyof typeof rpLabels)[]).sort(),
  rpIds: ReviewProfile[] = availableRPs.filter((r) => !r.startsWith("RP3"));
export const maxMatrixCalls = 360;
export const matrixSchema = T.Object(
  {
    test: T.String({ pattern: "^(T(0[1-9]|1[0-2])|G[a-f0-9]{12})$" }),
    scope: T.String({ pattern: "^[a-f0-9]{64}$" }),
    testers: T.Array(T.Union(availableTPs.map((k) => T.Literal(k))), {
      uniqueItems: true,
      minItems: 1,
      maxItems: 5,
    }),
    reviewers: T.Array(T.Union(availableRPs.map((k) => T.Literal(k))), {
      uniqueItems: true,
      minItems: 1,
      maxItems: availableRPs.length,
    }),
    mode: T.Union([T.Literal("simulation"), T.Literal("live")]),
    seconds: T.Integer({ minimum: 1, maximum: 7200 }),
    maxCalls: T.Integer({ minimum: 0, maximum: maxMatrixCalls }),
    acknowledgeFree: T.Boolean(),
    network: T.String({ pattern: "^[a-f0-9]{64}$" }),
  },
  { additionalProperties: false },
);
export type MatrixRequest = Static<typeof matrixSchema>;
export const roles = {
  first: "Tester",
  second: "Independent tester",
  internal: "Internal reviewer",
  resolve: "Resolve disagreement",
  blind: "Blind review",
  recheck: "Recheck wording",
  adjudicate: "Adjudicate differences",
  audit: "Verdict review",
  coverage: "Coverage review",
};
export type Role = keyof typeof roles;
export type Network = {
  id: string;
  version: string;
  tp: TestProfile;
  rp: ReviewProfile | "RP3"; // RP3 is read-only in archived plans.
  testing: Role[];
  protocol?: string;
  wording?: true;
  validation?: "scoped-v1";
  reviewValidation?: "observe" | "repair";
  quoteRule?: "exact-message-json-v1";
  review: Role;
  nodes: {
    id: string;
    label: string;
    kind: "source" | "test" | "review" | "score" | "oracle";
  }[];
  edges: { from: string; to: string; label: string }[];
};
export function limits(
  graphs: Network[],
  replies: number,
  reserveRecovery = true,
) {
  const tests = Array.from(new Map(graphs.map((g) => [g.tp, g])).values());
  // RP3 policies compare verdicts over the same blind and adjudication calls.
  const blind = new Set(
    graphs.filter((g) => g.review === "blind").map((g) => g.tp),
  ).size;
  const min =
    (tests.reduce(
      (n, g) => n + g.testing.filter((t) => t !== "resolve").length,
      0,
    ) +
      graphs.filter((g) => g.review !== "blind").length +
      blind) *
    replies;
  // One independent retry per direct assessment, never for an extraction or wording probe.
  const optional =
    tests.filter((g) => g.testing.includes("resolve")).length + blind;
  const wording = new Set(graphs.filter((g) => g.wording).map((g) => g.tp))
    .size;
  const reserve =
    reserveRecovery && tests[0]?.validation
      ? min +
        (optional - tests.filter((g) => g.tp.endsWith("b")).length) * replies
      : 0;
  return {
    min,
    max: min + (optional + wording) * replies + reserve,
    evaluations: graphs.length * replies,
  };
}
