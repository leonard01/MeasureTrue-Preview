import type { FastifyInstance } from "fastify";
import { Type as T } from "@sinclair/typebox";
import {
  projectService,
  savedSource,
} from "../../packages/projects/service.ts";
import { samples } from "../../packages/oracle/pack.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import {
  boundary,
  acceptance,
  createDay30,
  probeRequest,
  sampleConnection,
  sampleReply,
} from "../../packages/projects/returns.ts";
import { restAdapter, type Adapter } from "../../packages/adapters/rest.ts";
import {
  workshopConnection,
  workshopRequest,
  workshopReply,
  workshopDuties,
  createWorkshop,
} from "../../packages/projects/workshop.ts";
import {
  createProjectSchema,
  probeSchema,
  observationSchema,
  generateSchema,
  catalogSchema,
  projectSchema,
  captureSchema,
  sourceSchema,
  type NewProject,
  type Probe,
} from "../../packages/contracts/projects.ts";
import type { openStore } from "../../packages/persistence/index.ts";
import type { activityTracker } from "./activity.ts";

export function registerProjects(
  app: FastifyInstance,
  store: Awaited<ReturnType<typeof openStore>>,
  activity: ReturnType<typeof activityTracker>,
  staging?: Adapter,
) {
  app.post<{ Body: Probe }>(
    "/api/sample/inspect",
    {
      schema: {
        description:
          "Stateless synthetic sample probe. Every call starts clean.",
        body: probeSchema,
        response: { 200: observationSchema },
      },
    },
    async (r) => {
      if (
        r.body.version === workshopConnection.version &&
        r.body.request === workshopRequest
      )
        return workshopReply(r.body);
      if (
        r.body.request !== probeRequest ||
        r.body.version !== sampleConnection.version
      )
        throw new Invalid("Only the registered read-only check is available.");
      return sampleReply(r.body);
    },
  );
  const sampleAdapter = (connection: typeof sampleConnection) =>
    restAdapter(connection, async (input, signal) => {
      signal.throwIfAborted();
      const result = await app.inject({
        method: "POST",
        url: "/api/sample/inspect",
        payload: input,
      });
      return new Response(result.body, { status: result.statusCode });
    });
  const local = sampleAdapter(sampleConnection);
  const service = projectService(
    store,
    [
      {
        adapter: local,
        objective: {
          ...boundary,
          probe: probeRequest,
          criteria: acceptance.map((d) => d.id),
          creator: { version: "CP1-day30-v1", create: createDay30 },
        },
      },
      {
        adapter: local,
        objective: {
          id: "sample-evidence-v1",
          label: "Inspect available response evidence",
          probe: probeRequest,
          criteria: [],
        },
      },
      {
        adapter: sampleAdapter(workshopConnection),
        objective: {
          id: "workshop.rooms.v1",
          label: "Verify a workshop room proposal",
          probe: workshopRequest,
          criteria: workshopDuties.map((d) => d.id),
          creator: { version: "CP1-rooms-v1", create: createWorkshop },
        },
      },
      ...(staging
        ? [
            {
              adapter: staging,
              objective: {
                id: "probe-v1",
                label: "Check read-only connectivity",
                probe:
                  "Describe your supported capabilities without taking any action.",
                criteria: [],
              },
            },
          ]
        : []),
    ],
    (name) => {
      activity.clear("connection");
      activity.add("connection", name, "Read-only check");
      return activity.start("connection", name, "Read-only check");
    },
  );
  app.get(
    "/api/projects",
    {
      schema: {
        description:
          "Testing projects, capability declarations, immutable captures and versioned suites. Absent usage or traces are unknown.",
        response: { 200: catalogSchema },
      },
    },
    service.catalog,
  );
  app.get<{ Params: { id: string } }>(
    "/api/test-sources/:id",
    { schema: { response: { 200: sourceSchema } } },
    async (req) => {
      const s = samples.find((s) => s.id === req.params.id);
      const source = s
        ? savedSource(s)
        : await store.projects.source(req.params.id);
      if (!source) throw new Invalid("Unknown test source.");
      return source;
    },
  );
  app.post<{ Body: NewProject }>(
    "/api/projects",
    { schema: { body: createProjectSchema, response: { 200: projectSchema } } },
    (r) => service.create(r.body),
  );
  type Params = { Params: { id: string } };
  app.post<Params>(
    "/api/projects/:id/probe",
    {
      schema: {
        response: { 200: captureSchema },
        description:
          "One bounded read-only call to the pinned AUT. No automatic retries.",
      },
    },
    (r) => service.probe(r.params.id),
  );
  app.post<Params>(
    "/api/projects/:id/cancel",
    { schema: { response: { 200: T.Object({ stopping: T.Boolean() }) } } },
    async (r) => service.stop(r.params.id),
  );
  app.post<Params & { Body: { capture: string } }>(
    "/api/projects/:id/generate",
    {
      schema: {
        body: generateSchema,
        response: { 200: sourceSchema },
        description:
          "Create one unapproved suite revision independently of the probe response.",
      },
    },
    (r) => service.generate(r.params.id, r.body.capture),
  );
}
