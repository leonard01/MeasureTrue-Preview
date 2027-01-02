import type { AuditCall } from "./blind.ts";
import { Type as T, type Static } from "@sinclair/typebox";
export type Decision = {
  revision: number;
  key: string;
  from: string;
  to: string;
  reason: string;
  choice: "keep" | "A" | "B" | "fix" | "linked";
};
const pin = T.Object(
  {
    id: T.String({ pattern: "^T(0[789]|1[012])$" }),
    version: T.Integer({ minimum: 0 }),
    revision: T.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);
export const pairedSchema = T.Object(
  {
    action: T.Union([
      T.Literal("start"),
      T.Literal("approve"),
      T.Literal("keep"),
      T.Literal("A"),
      T.Literal("B"),
      T.Literal("fix"),
      T.Literal("rule"),
      T.Literal("calculate"),
      T.Literal("reopen"),
      T.Literal("hold"),
      T.Literal("resume"),
    ]),
    targets: T.Array(pin, { minItems: 1, maxItems: 6, uniqueItems: true }),
    key: T.Optional(T.String({ pattern: "^[0-9]+/[a-z]+$" })),
    outcome: T.Optional(T.String({ pattern: "^[A-Z_]{2,32}$" })),
    pack: T.String({ minLength: 1, maxLength: 100 }),
  },
  { additionalProperties: false },
);
export type PairedCommand = Static<typeof pairedSchema>;
export type Ruling = {
  key: string;
  revision: number;
  version: number;
  at: string;
  reason: string;
  values: Record<string, string>;
};
export type Pass = "A" | "B";
export type PairedCall = AuditCall & {
  pass: Pass;
  responseAudit?: { version: string; hash: string; originalValid: boolean };
};
export type PairedRound = {
  // A missing pin denotes a historical two-pass review.
  profile?: { id: string; version: number };
  pack: string;
  test: string;
  revision: number;
  started: string;
  finished?: string;
  status: "running" | "incomplete" | "complete";
  calls: PairedCall[];
};
