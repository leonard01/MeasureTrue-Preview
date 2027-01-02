// A compatibility request is an allowlist of capabilities and pins. It never
// transports answers, model instructions, approval records or source contents.
import { Type as T, type Static } from "@sinclair/typebox";
import { capabilities } from "./observations.ts";
const closed = { additionalProperties: false };
const key = T.String({ minLength: 1, maxLength: 256, pattern: "\\S" });
const hash = T.String({ pattern: "^[0-9a-f]{64}$" });
const one = <A extends readonly string[]>(names: A) =>
  T.Union(names.map((x) => T.Literal(x as A[number])));
const kind = one(capabilities);
export const operations = [
  "legacy-claims",
  "route-table",
  "assign-duties",
  "claims",
  "reconstruct",
  "obligations",
  "arithmetic",
  "validated-formula",
  "search",
  "as-of",
  "decision-table",
] as const;
export type Operation = (typeof operations)[number];
const category = one([
  "outcome",
  "communication",
  "state",
  "action",
  "sequence",
  "calculation",
] as const);
export type Category = Static<typeof category>;
const source = T.Object(
  {
    kind,
    scope: key,
    revision: key,
    provenance: key,
    complete: T.Boolean(),
    units: T.Array(key, { uniqueItems: true }),
    ordered: T.Boolean(),
    availability: T.Boolean(),
  },
  closed,
);
const need = T.Object(
  {
    kind,
    scope: T.Optional(key),
    complete: T.Optional(T.Boolean()),
    unit: T.Optional(key),
    ordered: T.Optional(T.Boolean()),
    availability: T.Optional(T.Boolean()),
    // A gap from an independent source-path check, e.g. a missing field.
    problem: T.Optional(key),
  },
  closed,
);
const duty = T.Object(
  {
    id: key,
    category,
    applicability: one(["required", "excluded", "unknown"] as const),
    paths: T.Array(T.Array(need, { uniqueItems: true }), { minItems: 1 }),
  },
  closed,
);
const tool = T.Object(
  {
    operation: one(operations),
    version: T.Literal(1),
    revision: key,
    permission: key,
    units: T.Array(key, { uniqueItems: true }),
  },
  closed,
);
const method = T.Object(
  { id: key, version: T.Union([T.Literal(1), T.Literal(2)]) },
  closed,
);
export const compatibilitySchema = T.Object(
  {
    version: T.Literal("compatibility-v1"),
    test: key,
    testRevision: key,
    policyRevision: key,
    configuration: key,
    adapter: key,
    stages: T.Array(method, { minItems: 1 }),
    permissions: T.Array(key, { uniqueItems: true }),
    advertised: T.Array(source),
    tools: T.Array(tool),
    duties: T.Array(duty, { minItems: 1 }),
    capture: T.Optional(
      T.Object({ seal: hash, sources: T.Array(source) }, closed),
    ),
    mode: one(["standard", "sandbox"] as const),
  },
  closed,
);
export type CompatibilityInput = Static<typeof compatibilitySchema>;
export type SourceDescriptor = Static<typeof source>;
export type EvidenceRequirement = Static<typeof need>;
export type CapabilityTool = Static<typeof tool>;
export type Artifact =
  "draft" | "proposal" | "challenge" | "findings" | "review";
export type ProfileContract = {
  id: string;
  version: 1 | 2;
  family: "CP" | "OP" | "ChP" | "TP" | "RP";
  inputs: ("policy" | "scope" | "evidence" | Artifact)[];
  output: Artifact;
  dependsOn?: Artifact;
  dependencyScope?: "stage" | "duty";
  authority: "propose" | "advise" | "assess" | "review";
  supports: Category[];
  sources: (typeof capabilities)[number][];
  requires: EvidenceRequirement[];
  tools: Operation[];
  optional: Operation[];
  boundary:
    "policy-only" | "blind" | "prior-findings" | "blind-then-adjudicate";
};
