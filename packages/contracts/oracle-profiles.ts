import { Type as T, type Static } from "@sinclair/typebox";

export const oracleProfiles = {
  OP1a: { id: "OP1a", version: 1, scope: "test", passes: 2 },
  OP2a: { id: "OP2a", version: 1, scope: "policy", passes: 2 },
} as const;
export type OracleProfile = keyof typeof oracleProfiles;
export const clarificationSchema = T.Object(
  {
    scope: T.String({ pattern: "^[a-f0-9]{64}$" }),
    version: T.Integer({ minimum: 0 }),
    choice: T.Union([
      T.Literal("zero"),
      T.Literal("one"),
      T.Literal("unspecified"),
    ]),
  },
  { additionalProperties: false },
);
export type Clarification = Static<typeof clarificationSchema>;
export type Ruling = Clarification & {
  at: string;
  authority: "local operator";
};
