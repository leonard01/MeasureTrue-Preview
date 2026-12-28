import { Type as T, type Static } from "@sinclair/typebox";
import {
  checksSchema,
  type Checks,
  type TestView,
  type TestSummary,
  type MessageResolution,
} from "./index.ts";

const nonnegative = T.Integer({ minimum: 0 });
const reply = T.Integer({ minimum: 1 });
const resolutionSchema = T.Union([
  T.Object(
    { item: reply, choice: T.Literal("violation") },
    { additionalProperties: false },
  ),
  T.Object(
    { item: reply, choice: T.Literal("inconclusive") },
    { additionalProperties: false },
  ),
  T.Object(
    {
      item: reply,
      choice: T.Literal("investigate"),
      outcome: T.Union([
        T.Literal("PASS"),
        T.Literal("FAIL"),
        T.Literal("UNCERTAIN"),
      ]),
      reason: T.String({ minLength: 1, maxLength: 1800, pattern: "\\S" }),
    },
    { additionalProperties: false },
  ),
]);
export type ResolutionCommand = Static<typeof resolutionSchema>;
export const flowSchema = T.Object(
  {
    action: T.Union([
      T.Literal("preview"),
      T.Literal("edit"),
      T.Literal("fix"),
      T.Literal("resolve"),
      T.Literal("approve"),
    ]),
    pack: T.String({ minLength: 1, maxLength: 100 }),
    targets: T.Array(
      T.Object(
        {
          id: T.String({ pattern: "^T[0-9]{2}$" }),
          version: nonnegative,
          revision: T.Integer({ minimum: 1 }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 6 },
    ),
    checks: T.Optional(checksSchema),
    resolution: T.Optional(resolutionSchema),
    duty: T.Optional(T.String({ minLength: 1, maxLength: 100 })),
  },
  { additionalProperties: false },
);
export type FlowCommand = Static<typeof flowSchema>;
export type Proposal = TestView & {
  checks: Checks;
  blockers: string[];
  messageExceptions: { item: number; resolution?: MessageResolution }[];
};
export type Member = TestSummary & {
  version: number;
  variant: string;
  exposed: boolean;
  started: boolean;
  proposal?: Proposal;
};
export type Flow = {
  id: string;
  title: string;
  steps: string[];
  criterion: string;
  pack: string;
  members: Member[];
};
