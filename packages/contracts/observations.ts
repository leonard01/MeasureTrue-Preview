import { Type as T, type Static } from "@sinclair/typebox";

// A capture describes sources, never the approved answers. A legacy saved
// reply keeps its original encoding and seal until explicitly adapted.
const closed = { additionalProperties: false };
const key = T.String({ pattern: "^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$" });
const text = T.String({ minLength: 1, maxLength: 16000, pattern: "\\S" });
const ms = T.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const index = T.Integer({ minimum: 1, maximum: 1000000 });
const hash = T.String({ pattern: "^[a-f0-9]{64}$" });
export const capabilities = ["Response", "State", "Trace"] as const;
const capability = T.Union(capabilities.map((v) => T.Literal(v)));
export type Capability = (typeof capabilities)[number];
const data = T.Record(
  T.String({ pattern: "^[a-zA-Z][a-zA-Z0-9_]{0,63}$" }),
  T.Union([T.String({ maxLength: 16000 }), T.Number(), T.Boolean(), T.Null()]),
  { ...closed, minProperties: 1, maxProperties: 64 },
);
const record = T.Object({ id: key, source: key, data }, closed);
const records = T.Array(record, { maxItems: 500 });
const response = T.Record(
  T.String({ pattern: "^[a-zA-Z][a-zA-Z0-9_]{0,63}$" }),
  T.String({ maxLength: 16000 }),
  { ...closed, minProperties: 1, maxProperties: 64 },
);
const state = T.Array(record, { minItems: 1, maxItems: 500 });
const event = T.Object(
  {
    id: key,
    source: key,
    sequence: index,
    actor: key,
    subject: key,
    kind: T.Union(
      (
        [
          "request",
          "effect",
          "acknowledgement",
          "timeout",
          "retry",
          "compensation",
          "instruction",
          "external",
          "message",
        ] as const
      ).map((k) => T.Literal(k)),
    ),
    // Milliseconds from episode start. Array order is the replay cursor only.
    recordedAt: ms,
    effectiveAt: T.Optional(ms),
    knownAt: T.Optional(ms),
    requestId: T.Optional(key),
    retryOf: T.Optional(key),
    compensates: T.Optional(key),
    data,
  },
  closed,
);
const stream = T.Object(
  {
    source: key,
    description: text,
    entries: T.Optional(T.Integer({ minimum: 0, maximum: 2000 })),
    from: ms,
    to: ms,
    status: T.Union([
      T.Literal("complete"),
      T.Literal("partial"),
      T.Literal("conflicting"),
    ]),
  },
  closed,
);
const observation = T.Union([
  T.Object({ kind: T.Literal("Response"), response }, closed),
  T.Object(
    { kind: T.Literal("State"), state, response: T.Optional(response) },
    closed,
  ),
  T.Object(
    {
      kind: T.Literal("Trace"),
      events: T.Array(event, { maxItems: 2000 }),
      streams: T.Array(stream, { maxItems: 200 }),
      state: T.Optional(state),
      response: T.Optional(response),
    },
    closed,
  ),
]);

// Source bindings are scoped to one observation. They are not model instructions.
const requirement = T.Union([
  T.Object({ kind: T.Literal("response"), field: key }, closed),
  T.Object({ kind: T.Literal("initial"), record: key, field: key }, closed),
  T.Object({ kind: T.Literal("state"), record: key, field: key }, closed),
  T.Object({ kind: T.Literal("event"), event: key }, closed),
  T.Object(
    {
      kind: T.Literal("before"),
      first: key,
      second: key,
      clock: T.Union([T.Literal("effectiveAt"), T.Literal("knownAt")]),
    },
    closed,
  ),
  T.Object(
    {
      kind: T.Literal("window"),
      source: key,
      from: ms,
      to: ms,
      absentKind: T.Optional(event.properties.kind),
    },
    closed,
  ),
]);
const duty = T.Object(
  {
    id: key,
    occurrence: key,
    trigger: T.Optional(key),
    category: T.Union(
      (
        ["outcome", "state", "action", "sequence", "communication"] as const
      ).map((k) => T.Literal(k)),
    ),
    requirement: text,
    applicability: T.Union([
      T.Literal("required"),
      T.Literal("unknown"),
      T.Literal("excluded"),
    ]),
    basis: T.Optional(text),
    // Every item in one alternative must be present.
    paths: T.Array(T.Array(requirement, { minItems: 1, maxItems: 64 }), {
      minItems: 1,
      maxItems: 16,
    }),
  },
  closed,
);
export const episodeSchema = T.Object(
  {
    version: T.Literal("observation-v1"),
    id: key,
    revision: key,
    test: key,
    testRevision: key,
    capture: T.Object(
      {
        origin: T.Union([
          T.Literal("authored"),
          T.Literal("simulated"),
          T.Literal("captured"),
        ]),
        aut: key,
        adapter: key,
        at: ms,
      },
      closed,
    ),
    input: T.Object(
      {
        revision: key,
        policyRevision: key,
        request: text,
        policy: text,
        records,
      },
      closed,
    ),
    observation,
    duties: T.Array(duty, { minItems: 1, maxItems: 500 }),
  },
  closed,
);
export type Episode = Static<typeof episodeSchema>;
export type Trace = Extract<Episode["observation"], { kind: "Trace" }>;
export type TraceEvent = Trace["events"][number];
export type EvidenceNeed = Static<typeof requirement>;
export const observationReplaySchema = T.Object(
  {
    through: T.Union([T.Literal("full"), index]),
    capabilities: T.Array(capability, { uniqueItems: true, maxItems: 3 }),
    evaluator: key,
    round: key,
  },
  closed,
);
export type ObservationReplay = Static<typeof observationReplaySchema>;
export const assessmentSchema = T.Object(
  {
    binding: hash,
    findings: T.Array(
      T.Object(
        {
          duty: key,
          grade: T.Union([
            T.Literal("PASS"),
            T.Literal("FAIL"),
            T.Literal("UNCERTAIN"),
          ]),
          citations: T.Array(key, { uniqueItems: true, maxItems: 128 }),
          reason: text,
        },
        closed,
      ),
      { maxItems: 500 },
    ),
  },
  closed,
);
export type Assessment = Static<typeof assessmentSchema>;
export const inspectObservationSchema = T.Object(
  { run: observationReplaySchema, assessment: T.Optional(assessmentSchema) },
  closed,
);
export type Inspection = Static<typeof inspectObservationSchema>;
