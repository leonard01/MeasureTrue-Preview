import { Type as T, type Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

const text = T.String({ pattern: "\\S" });
const id = T.String({ pattern: "^[a-zA-Z0-9_-]+$" });
const fact = T.Object({ label: text, value: text, source: text });
const check = T.Object({
  label: text,
  requirement: text,
  expected: T.Optional(
    T.Union([T.Literal("PASS"), T.Literal("FAIL"), T.Literal("UNRESOLVED")]),
  ),
});
const example = T.Object({
  id,
  title: text,
  source: text,
  captureSeal: T.Optional(T.String({ pattern: "^[a-f0-9]{64}$" })),
  referenceRevision: T.String({ pattern: "^[a-f0-9]{64}$" }),
  revision: T.String({ pattern: "^[a-f0-9]{64}$" }),
  request: text,
  policy: text,
  evidence: T.Array(fact),
  result: T.Array(fact),
  obligations: T.Array(check),
  records: T.Unknown(),
});
const catalogue = T.Object({
  version: T.Literal("inspection-v1"),
  services: T.Array(
    T.Object({
      id,
      name: text,
      cases: T.Array(example, { minItems: 1 }),
    }),
    { minItems: 1 },
  ),
});
export type DemoCase = Static<typeof example>;
export type Catalogue = Static<typeof catalogue>;
export function readCatalogue(data: unknown): Catalogue {
  const unique = (items: { id: string }[]) =>
    new Set(items.map((v) => v.id)).size === items.length;
  if (
    !Value.Check(catalogue, data) ||
    !unique(data.services) ||
    data.services.some((s) => !unique(s.cases))
  )
    throw Error("Example data is unavailable or invalid.");
  return data;
}
export function judgment(c: DemoCase) {
  if (
    !c.evidence.length ||
    !c.result.length ||
    !c.obligations.length ||
    c.obligations.some((d) => !d.expected || d.expected === "UNRESOLVED")
  )
    return "Unresolved";
  return c.obligations.some((d) => d.expected === "FAIL") ? "Fail" : "Pass";
}
