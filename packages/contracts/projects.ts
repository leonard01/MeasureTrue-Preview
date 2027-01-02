import { Type as T, type Static } from "@sinclair/typebox";
const closed = { additionalProperties: false };
const short = T.String({ minLength: 1, maxLength: 120, pattern: "\\S" });
const amount = T.Number({ minimum: 0, maximum: 1e9 });
const capability = T.Union([
  T.Literal("available"),
  T.Literal("unavailable"),
  T.Literal("unknown"),
]);
export const connectionSchema = T.Object(
  {
    id: short,
    name: short,
    version: short,
    environment: T.Union([T.Literal("sample"), T.Literal("staging")]),
    contract: short,
    capabilities: T.Object(
      {
        reply: capability,
        state: T.Optional(capability),
        trace: capability,
        usage: capability,
        reset: capability,
      },
      closed,
    ),
    limits: T.Object(
      {
        timeoutMs: amount,
        maxCostUsd: amount,
        minIntervalMs: amount,
        readOnly: T.Literal(true),
      },
      closed,
    ),
  },
  closed,
);
export type Connection = Static<typeof connectionSchema>;
export const createProjectSchema = T.Object(
  {
    name: T.String({ minLength: 1, maxLength: 60, pattern: "\\S" }),
    objective: short,
    connection: short,
  },
  closed,
);
export type NewProject = Static<typeof createProjectSchema>;
export const projectSchema = T.Object(
  {
    id: short,
    name: short,
    objective: short,
    connection: connectionSchema,
    created: short,
  },
  closed,
);
export type Project = Static<typeof projectSchema>;
export const probeSchema = T.Object(
  {
    id: T.String({ pattern: "^[a-f0-9-]{36}$" }),
    version: short,
    request: short,
    readOnly: T.Literal(true),
    maxCostUsd: amount,
  },
  closed,
);
export const observationSchema = T.Object(
  {
    version: short,
    reply: T.Record(
      T.String({ pattern: "^[A-Za-z][A-Za-z0-9_]{0,50}$" }),
      T.String({ maxLength: 8000 }),
      { minProperties: 1, maxProperties: 25, additionalProperties: false },
    ),
    trace: T.Optional(T.Array(short, { maxItems: 20 })),
    usage: T.Optional(
      T.Object(
        {
          tokens: T.Optional(T.Integer({ minimum: 0 })),
          costUsd: T.Optional(amount),
        },
        closed,
      ),
    ),
  },
  closed,
);
export type Probe = Static<typeof probeSchema>;
export type Observation = Static<typeof observationSchema>;
export const captureSchema = T.Object(
  {
    id: short,
    project: short,
    connection: connectionSchema,
    request: probeSchema,
    created: short,
    elapsedMs: T.Number({ minimum: 0 }),
    status: T.Union([
      T.Literal("complete"),
      T.Literal("cancelled"),
      T.Literal("timeout"),
      T.Literal("failed"),
    ]),
    observation: T.Optional(observationSchema),
    problem: T.Optional(T.String()),
    seal: short,
  },
  closed,
);
export type Capture = Static<typeof captureSchema>;
export const generateSchema = T.Object({ capture: short }, closed);
const revision = T.Integer({ minimum: 1 });
export const sourceSchema = T.Object(
  {
    id: short,
    project: short,
    suite: short,
    revision,
    source: T.Object(
      {
        kind: T.Union([T.Literal("saved"), T.Literal("generated")]),
        version: short,
      },
      closed,
    ),
    objective: short,
    criterionIds: T.Array(short),
    variationIds: T.Array(short),
    capture: T.Optional(short),
    created: T.Optional(short),
  },
  closed,
);
export type SourceEnvelope = Static<typeof sourceSchema>;
const projectViewSchema = T.Object(
  {
    project: projectSchema,
    captures: T.Array(captureSchema),
    editions: T.Array(
      T.Object(
        { ...sourceSchema.properties, status: short, testRevision: revision },
        closed,
      ),
    ),
    running: T.Boolean(),
  },
  closed,
);
export type ProjectView = Static<typeof projectViewSchema>;
export const catalogSchema = T.Object(
  {
    connections: T.Array(connectionSchema),
    objectives: T.Array(
      T.Object(
        {
          id: short,
          label: short,
          connection: short,
          canGenerate: T.Boolean(),
        },
        closed,
      ),
    ),
    projects: T.Array(projectViewSchema),
  },
  closed,
);
export type ProjectCatalog = Static<typeof catalogSchema>;
