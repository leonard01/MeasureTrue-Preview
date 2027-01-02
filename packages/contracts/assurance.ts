import { Type as T, type Static } from "@sinclair/typebox";

export const methods = {
  rebuild: {
    id: "requirements-rebuilder",
    version: 1,
    label: "Requirements Rebuilder",
    input:
      "Check operators, fields and embedded values only. Freeze the inferred criteria, then compare with the separate intent record.",
  },
  counter: {
    id: "counterexample-challenger",
    version: 1,
    label: "Counterexample Challenger",
    input:
      "Frozen checks and replies. Execute selected probes, then compare with separately pinned grades. Held-out probes stay separate.",
  },
} as const;
export type Method = keyof typeof methods;
const placement = T.Union([
  T.Literal("inside"),
  T.Literal("outside"),
  T.Literal("skip"),
]);
const strict = { additionalProperties: false };
export const choiceSchema = T.Object(
  {
    scope: T.Union([
      T.Literal("study"),
      T.Literal("repairs"),
      T.Literal("T06"),
      T.Literal("T08"),
      T.Literal("T09"),
    ]),
    rebuild: placement,
    counter: placement,
    mode: T.Union([
      T.Literal("both"),
      T.Literal("defective"),
      T.Literal("valid"),
    ]),
  },
  strict,
);
export type Selection = Static<typeof choiceSchema>;
const hash = T.String({ pattern: "^[a-f0-9]{64}$" });
export const assuranceSchema = T.Union([
  T.Object({ action: T.Literal("preview"), selection: choiceSchema }, strict),
  T.Object(
    { action: T.Literal("run"), selection: choiceSchema, pin: hash },
    strict,
  ),
  T.Object(
    {
      action: T.Literal("disposition"),
      run: T.String({ maxLength: 40 }),
      version: T.Integer({ minimum: 0 }),
      key: hash,
      choice: T.Union([
        T.Literal("refer"),
        T.Literal("dismiss"),
        T.Literal("defer"),
        T.Literal("accept"),
      ]),
    },
    strict,
  ),
]);
export type AssuranceCommand = Static<typeof assuranceSchema>;
