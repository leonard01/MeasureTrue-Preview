import { Type as T } from "@sinclair/typebox";
export const tpLabels = {
  TP1: "One tester independently checks every requirement without tools.",
  TP2: "An internal reviewer checks one tester’s findings before the verdict.",
  TP3: "Two independent testers assess the reply. A third resolves disagreements.",
};
export const rpLabels = {
  RP1: "A reviewer checks the completed verdict against the evidence.",
  RP2: "A separate audit checks verdict quality and looks for missing requirements.",
};
export const tpIds = Object.keys(tpLabels),
  rpIds = Object.keys(rpLabels);
export const matrixSchema = T.Object(
  {
    test: T.String({ pattern: "^(T(0[1-9]|1[0-2])|G[a-f0-9]{12})$" }),
    scope: T.String({ pattern: "^[a-f0-9]{64}$" }),
    testers: T.Array(T.Union(tpIds.map((k) => T.Literal(k))), {
      uniqueItems: true,
      minItems: 1,
      maxItems: 3,
    }),
    reviewers: T.Array(T.Union(rpIds.map((k) => T.Literal(k))), {
      uniqueItems: true,
      minItems: 1,
      maxItems: 2,
    }),
    mode: T.Union([T.Literal("simulation"), T.Literal("live")]),
    seconds: T.Integer({ minimum: 1, maximum: 7200 }),
    maxCalls: T.Integer({ minimum: 0, maximum: 72 }),
    acknowledgeFree: T.Boolean(),
    network: T.String({ pattern: "^[a-f0-9]{64}$" }),
  },
  { additionalProperties: false },
);
export const roles = {
  first: "Tester",
  second: "Independent tester",
  internal: "Internal reviewer",
  resolve: "Resolve disagreement",
  audit: "Verdict review",
  coverage: "Coverage review",
};
export function limits(graphs, replies) {
  const tests = Array.from(new Map(graphs.map((g) => [g.tp, g])).values());
  const min =
    (tests.reduce(
      (n, g) => n + g.testing.filter((t) => t !== "resolve").length,
      0,
    ) +
      graphs.length) *
    replies;
  return {
    min,
    max: min + (tests.some((g) => g.testing.includes("resolve")) ? replies : 0),
    evaluations: graphs.length * replies,
  };
}
