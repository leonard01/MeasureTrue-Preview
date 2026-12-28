import { Type as T, type Static } from "@sinclair/typebox";
import type { PairedCall } from "./paired.ts";
import type { Pin } from "../execution/index.ts";
export const categories = [
  "Framework",
  "Test design",
  "Agent configuration",
  "Agent capability",
  "Agent variability",
  "Unresolved",
] as const;
export const classificationSchema = T.Object(
  {
    index: T.Integer({ minimum: 0 }),
    profile: T.Union([T.Literal("TP0"), T.Literal("TP1")]),
    categories: T.Array(T.String({ enum: [...categories] }), {
      minItems: 1,
      maxItems: categories.length,
      uniqueItems: true,
    }),
    reason: T.String({ minLength: 1, maxLength: 800, pattern: "\\S" }),
  },
  { additionalProperties: false },
);
export type Classification = Static<typeof classificationSchema>;
export type Entry = Classification & { at: string };
export type Recheck = {
  id: string;
  pin: Pin;
  started: string;
  finished: string;
  calls: PairedCall[];
  matched: boolean;
  inputHashes: string[];
  evidenceVersion: string;
};
