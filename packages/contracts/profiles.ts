import { Type as T, type Static } from "@sinclair/typebox";

// Stable IDs used by the client, headless runner and persisted plans.
export const testing = {
  TP0: {
    name: "TP0",
    version: "decision-v1",
    description:
      "Compare the decision deterministically. Leave other checks open.",
  },
  TP1a: {
    name: "TP1a",
    version: "independent-v2",
    description: "One independent tester sees the evidence and reply.",
  },
  TP1bExtract: {
    name: "TP1b · Extraction",
    version: "extract-v1",
    description: "Extract claims with the records visible, then grade locally.",
  },
  TP1bFacts: {
    name: "TP1b · Facts first",
    version: "facts-first-1",
    description:
      "Establish policy facts first. The extractor sees only the reply text.",
  },
  TP2: {
    name: "TP2",
    version: "reviewed-extraction-v1",
    description: "A second tester checks the extraction before grading.",
  },
};
export const reviewing = {
  none: {
    name: "No review",
    version: "none",
    description: "Keep the original tester grades.",
  },
  RP1a: {
    name: "RP1a",
    version: "rp1-independent-1",
    description: "Reassess each reply with the original grades visible.",
  },
  RP1b: {
    name: "RP1b",
    version: "rp1b-blind-1",
    description: "Run RP1a, then independently recheck conflicting grades.",
  },
  RP1c: {
    name: "RP1c",
    version: "rp1c-facts-1",
    description: "Run RP1a, then recheck conflicts with established facts.",
  },
  RP1d: {
    name: "RP1d",
    version: "rp1d-all-1",
    description: "Review every check independently with established facts.",
  },
};
export type TP = keyof typeof testing;
export type RP = keyof typeof reviewing;
export const testers = Object.keys(testing) as TP[];
export const reviewers = Object.keys(reviewing) as RP[];
export const recorded = {
  all: {
    name: "All 16 replies",
    testers: ["TP1a", "TP1bFacts"] as TP[],
    replies: 16,
    checks: 40,
  },
  original: { name: "Original eight", testers, replies: 8, checks: 20 },
  fresh: {
    name: "Fresh eight",
    testers: ["TP1a", "TP1bFacts"] as TP[],
    replies: 8,
    checks: 20,
  },
};
export type Suite = keyof typeof recorded;
export const pilotIds = ["T04", "T05", "T08", "T09"];
export const pinSchema = T.Object(
  {
    id: T.String({ enum: pilotIds }),
    pack: T.String({ maxLength: 100 }),
    revision: T.Integer({ minimum: 1 }),
    version: T.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);
export const profileSchema = T.Object(
  {
    mode: T.Union([
      T.Literal("recorded"),
      T.Literal("live"),
      T.Literal("offline"),
    ]),
    suite: T.Union([
      T.Literal("original"),
      T.Literal("fresh"),
      T.Literal("all"),
      T.Literal("approved"),
    ]),
    testers: T.Array(T.Unsafe<TP>({ type: "string", enum: testers }), {
      minItems: 1,
      maxItems: 5,
      uniqueItems: true,
    }),
    reviewers: T.Array(T.Unsafe<RP>({ type: "string", enum: reviewers }), {
      minItems: 1,
      maxItems: 5,
      uniqueItems: true,
    }),
    targets: T.Array(pinSchema, { maxItems: 4, uniqueItems: true }),
  },
  { additionalProperties: false },
);
export type Selection = Static<typeof profileSchema>;
export function incompatible(cmd: Selection) {
  const { mode, suite, targets, testers: t, reviewers: r } = cmd;
  if (
    !t.length ||
    !r.length ||
    new Set(t).size !== t.length ||
    new Set(r).size !== r.length ||
    t.some((k) => !testers.includes(k)) ||
    r.some((k) => !reviewers.includes(k))
  )
    return "Choose distinct testing and review profiles.";
  if (mode === "recorded") {
    if (
      suite === "approved" ||
      !Object.hasOwn(recorded, suite) ||
      targets.length ||
      t.some((k) => !recorded[suite].testers.includes(k))
    )
      return "No recordings for that scope. Change the suite or profiles.";
    return;
  }
  if (
    !["live", "offline"].includes(mode) ||
    suite !== "approved" ||
    !targets.length ||
    new Set(targets.map((p) => p.id)).size !== targets.length
  )
    return "Select distinct approved tests.";
  const starter = targets.some((p) => !["T08", "T09"].includes(p.id));
  const advanced = t.some((p) => p !== "TP0" && p !== "TP1a");
  if (starter && (advanced || r.includes("RP1c") || r.includes("RP1d")))
    return "Extraction and established facts require T08 or T09 only.";
  if (
    mode === "offline" &&
    (r.some((p) => p !== "none") ||
      advanced ||
      (t.includes("TP1a") &&
        targets.some((p) => !["T04", "T05"].includes(p.id))))
  )
    return "Offline approval runs support TP0 or the T04/T05 TP1a simulation, with no review.";
}
export const needsProvider = (
  cmd: Pick<Selection, "mode" | "testers" | "reviewers">,
) =>
  cmd.mode === "live" &&
  (cmd.testers.some((t) => t !== "TP0") ||
    cmd.reviewers.some((r) => r !== "none"));
export function estimate(cmd: Selection, replies: number, checks: number) {
  const t = cmd.testers,
    r = cmd.reviewers;
  const base =
    Number(t.includes("TP1a")) +
    Number(t.includes("TP1bExtract") || t.includes("TP2")) +
    Number(t.includes("TP2")) +
    Number(t.includes("TP1bFacts"));
  const a = r.some((k) => ["RP1a", "RP1b", "RP1c"].includes(k));
  const maxExtra =
    checks *
    t.length *
    (Number(r.includes("RP1b")) + Number(r.includes("RP1c")));
  const min =
    replies * (base + (a ? t.length : 0)) + (r.includes("RP1d") ? checks : 0);
  return needsProvider(cmd) ? { min, max: min + maxExtra } : { min: 0, max: 0 };
}
