import { Type as T, type Static } from "@sinclair/typebox";
import type { Check } from "./index.ts";
export const replaySchema = T.Object(
  {
    test: T.String({ pattern: "^(T(0[1-9]|1[0-2])|G[a-f0-9]{12})$" }),
    definition: T.String({ pattern: "^[a-f0-9]{64}$" }),
    reply: T.Integer({ minimum: 1, maximum: 6 }),
    through: T.Union([
      T.Literal("full"),
      T.Integer({ minimum: 1, maximum: 30 }),
    ]),
  },
  { additionalProperties: false },
);
export type ReplayCommand = Static<typeof replaySchema>;
export const replayAllSchema = T.Omit(replaySchema, ["reply"], {
  additionalProperties: false,
});
export type ReplayAllCommand = Static<typeof replayAllSchema>;
export const groups = ["ALL", "ANY", "NONE"] as const;
export type Group = (typeof groups)[number];
export type Rule = Check | { op: Group; children: Rule[] };
export type Rules = Record<string, Rule>;
const obj = { additionalProperties: false };
const word = T.String({ minLength: 1, maxLength: 100, pattern: "\\S" });
const hash = T.String({ pattern: "^[a-f0-9]{64}$" });
const leaf = T.Object(
  {
    field: word,
    op: T.String({
      enum: ["none", "equals", "different", "lt", "lte", "assess", "contains"],
    }),
    value: word,
  },
  obj,
);
// Limit nesting at the schema boundary, before recursively validating bindings.
function schema(depth: number): ReturnType<typeof T.Unsafe<Rule>> {
  const node = depth
    ? T.Union([
        leaf,
        T.Object(
          {
            op: T.String({ enum: [...groups] }),
            children: T.Array(schema(depth - 1), {
              minItems: 1,
              maxItems: 8,
            }),
          },
          obj,
        ),
      ])
    : leaf;
  return node as unknown as ReturnType<typeof T.Unsafe<Rule>>;
}
export const editSchema = T.Object(
  {
    schemaVersion: T.Literal("assertions-v2"),
    test: replaySchema.properties.test,
    parent: hash,
    rules: T.Record(T.String({ pattern: "^[a-z]+$" }), schema(3), {
      additionalProperties: false,
      minProperties: 1,
      maxProperties: 12,
    }),
  },
  { ...obj, $id: "https://measuretrue.local/assertions-v2" },
);
export type Edit = Static<typeof editSchema>;
export const assessmentSchema = T.Object(
  {
    run: word,
    duty: word,
    grade: T.Union([
      T.Literal("PASS"),
      T.Literal("FAIL"),
      T.Literal("UNCERTAIN"),
    ]),
    reason: T.String({ minLength: 1, maxLength: 1200, pattern: "\\S" }),
  },
  obj,
);
export type Assessment = Static<typeof assessmentSchema>;
export const confirmMappingSchema = T.Object({ run: word, duty: word }, obj);
export type ConfirmMapping = Static<typeof confirmMappingSchema>;
export type Grade = "PASS" | "FAIL";
export type Status =
  | "Complete"
  | "Skipped"
  | "Missing"
  | "Blocked"
  | "Inconclusive"
  | "Outside range";
export type Finding = {
  status: Status;
  grade?: Grade;
  reason: string;
  children?: Finding[];
  signal?: Grade;
};
export type Step = { label: string; actor: string; duty?: string };
export type Observation = Step &
  Finding & {
    index: number;
    inputs?: unknown;
    outputs?: unknown;
    evidence: string[];
  };
