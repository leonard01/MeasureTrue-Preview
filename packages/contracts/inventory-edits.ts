import { Type as T, type Static } from "@sinclair/typebox";
export const reasons = [
  "Incorrect requirement",
  "Incorrect verification condition",
  "Outside scope",
  "Needs clarification",
] as const;
const closed = { additionalProperties: false };
const id = T.String({ pattern: "^[a-z][a-z0-9-]{0,60}$" });
const text = T.String({ minLength: 1, maxLength: 600, pattern: "\\S" });
const fields = {
  requirement: text,
  boundary: text,
  recovery: T.String({ maxLength: 600 }),
  basis: id,
};
export const expectationEdit = T.Union([
  T.Object({ kind: T.Literal("amend"), id, ...fields }, closed),
  T.Object({ kind: T.Literal("add"), ...fields }, closed),
  T.Object(
    {
      kind: T.Literal("dispute"),
      id,
      reason: T.Union(reasons.map((r) => T.Literal(r))),
      note: T.Optional(T.String({ maxLength: 600 })),
    },
    closed,
  ),
  ...(["keep", "exclude", "restore"] as const).map((kind) =>
    T.Object({ kind: T.Literal(kind), id }, closed),
  ),
]);
export type ExpectationEdit = Static<typeof expectationEdit>;
export type EditCommand = {
  action: "edit-expectations";
  scope: string;
  version: number;
  approved: boolean;
  edit: ExpectationEdit;
};
export type EditEvent = { at: number; edit: ExpectationEdit };
