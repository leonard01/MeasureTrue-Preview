import { baselineActivity } from "./inventory-baseline.ts";
import { dirname } from "node:path";
import {
  inbox,
  prepareChanges,
  type ScopeCommand,
} from "../../packages/oracle/disputes.ts";
import {
  clarificationSchema,
  type Clarification,
} from "../../packages/contracts/oracle-profiles.ts";
import Fastify from "fastify";
import { assurance } from "./assurance.ts";
import {
  assuranceSchema,
  type AssuranceCommand,
} from "../../packages/contracts/assurance.ts";
import { windowService } from "./live-window.ts";
import { registerInventory } from "./inventory.ts";
import { registerAML } from "./aml.ts";
import { amlCases, amlPair } from "../../packages/projects/aml.ts";
import { registerObservations } from "./observations.ts";
import { registerProjects } from "./projects.ts";
import { registerMatrix } from "./matrix.ts";
import type { Adapter } from "../../packages/adapters/rest.ts";
import { auditor } from "./audit.ts";
import { executionService } from "./execution.ts";
import { workflows } from "../../packages/execution/replay.ts";
import {
  t06,
  study,
  studySchema,
  inspectStudy,
  exportStudy,
  type StudyCommand,
} from "../../packages/reporting/checkers.ts";
import { exportProfiles } from "../../packages/reporting/profiles.ts";
import {
  editSchema,
  confirmMappingSchema,
  type ConfirmMapping,
  type Edit,
} from "../../packages/contracts/replay.ts";
import {
  replaySchema,
  replayAllSchema,
  type ReplayAllCommand,
  type ReplayCommand,
} from "../../packages/contracts/replay.ts";
import {
  profileSchema,
  type Selection,
} from "../../packages/contracts/profiles.ts";
import { veracity } from "./veracity.ts";
import { savedComparison } from "../../packages/veracity/saved-comparison.ts";
import { savedRP1 } from "../../packages/veracity/saved-rp1.ts";
import { savedRP1b } from "../../packages/veracity/rp1b-comparison.ts";
import { savedRP1c } from "../../packages/veracity/rp1c-comparison.ts";
import { savedRP1d } from "../../packages/veracity/rp1d-comparison.ts";
import { reviewSchema, type Review } from "../../packages/veracity/review.ts";
import { activityTracker } from "./activity.ts";
import {
  classificationSchema,
  type Classification,
} from "../../packages/contracts/diagnostics.ts";
import {
  runSchema,
  type RunRequest,
  type Tester,
} from "../../packages/execution/index.ts";
import { pairedReview } from "./paired.ts";
import {
  pairedSchema,
  type PairedCommand,
} from "../../packages/contracts/paired.ts";
import type { FindingCommand } from "../../packages/contracts/blind.ts";
import type { Provider } from "./provider.ts";
import swagger from "@fastify/swagger";
import serve from "@fastify/static";
import { fileURLToPath } from "node:url";
import { commandSchema, type Command } from "../../packages/contracts/index.ts";
import { openStore } from "../../packages/persistence/index.ts";
import { samples, batches, batchFor } from "../../packages/oracle/pack.ts";
import { project, Invalid } from "../../packages/oracle/index.ts";
import {
  flowSchema,
  type FlowCommand,
} from "../../packages/contracts/flows.ts";
export async function buildApp(
  path: string,
  assets = false,
  provider?: Provider,
  tester?: Tester,
  staging?: Adapter,
) {
  const app = Fastify({
    bodyLimit: 32000,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });
  const store = await openStore(path);
  const activity = activityTracker();
  const liveOracle = windowService(store.liveWindows, activity, tester);
  const execution = executionService(store, tester, activity);
  const investigation = veracity(store);
  const paired = pairedReview(store, provider, activity);
  const audits = {
    starter: auditor(store, provider, batches.starter, activity),
    extended: auditor(store, provider, batches.extended, activity),
  };
  function audit(query: unknown) {
    const { batch = "starter" } = query as { batch?: string };
    if (batch !== "starter" && batch !== "extended")
      throw new Invalid("Unknown review batch.");
    return audits[batch];
  }
  const forTest = (id: string) =>
    batchFor(id) === batches.extended ? audits.extended : audits.starter;
  app.addHook("onClose", async () => {
    try {
      await inventory.wait();
      await liveOracle.wait();
      await execution.wait();
      await paired.wait();
      await Promise.all(Object.values(audits).map((a) => a.wait()));
    } finally {
      store.close();
    }
  });
  app.addHook("onRequest", async (req, reply) => {
    reply
      .header("cache-control", "no-store")
      .header("x-content-type-options", "nosniff")
      .header(
        "content-security-policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      );
    const origin = req.headers.origin;
    if (
      !["localhost", "127.0.0.1"].includes(req.hostname) ||
      (origin && origin !== "http://" + req.host)
    )
      return reply.code(403).send({ message: "Local requests only." });
  });
  app.setErrorHandler((err: any, _req, reply) => {
    const status =
      err instanceof Invalid
        ? 409
        : err.statusCode && err.statusCode < 500
          ? err.statusCode
          : 500;
    reply.code(status).send({
      message:
        err instanceof Invalid
          ? err.message
          : status < 500
            ? "Invalid request."
            : "Unable to save or read this review. Reload and retry.",
    });
  });
  await app.register(swagger, {
    openapi: {
      info: { title: "MeasureTrue local API", version: "0.3.0-rc.1" },
    },
  });
  app.get("/api/openapi.json", { schema: { hide: true } }, async () =>
    app.swagger(),
  );
  registerObservations(app, store.observations);
  const amlActivity = registerAML(app, store.observations.aml);
  app.get("/api/aml", () => amlCases);
  app.get<{ Params: { test:string } }>("/api/aml/:test", req => amlPair(req.params.test));
  const inventory = registerInventory(
    app,
    store.observations,
    activity,
    tester,
    dirname(path),
  );
  registerProjects(app, store, activity, staging);
  await registerMatrix(app, store, activity, execution.claimMatrix, tester);
  app.get("/api/blind", async (req) => audit(req.query).report());
  app.get("/api/paired", paired.report);
  app.get("/api/oracle-profiles", store.oracleProfiles.report);
  app.get("/api/oracle-profiles/live", () => liveOracle.report());
  app.get("/api/oracle-profiles/live/archive", () => liveOracle.report(true));
  app.post<{ Body: { action: "compare" } }>(
    "/api/oracle-profiles/live",
    {
      schema: {
        body: {
          type: "object",
          properties: {
            action: { enum: ["compare"], type: "string" },
          },
          required: ["action"],
          additionalProperties: false,
        },
      },
    },
    () => liveOracle.start(),
  );
  app.post<{ Body: Clarification }>(
    "/api/oracle-profiles",
    { schema: { body: clarificationSchema } },
    (req) => store.oracleProfiles.decide(req.body),
  );
  app.get("/api/activity", async () =>
    baselineActivity(dirname(path), await amlActivity(activity.snapshot())),
  );
  const optional = assurance(store);
  app.get("/api/assurance", optional.catalog);
  app.post<{ Body: AssuranceCommand }>(
    "/api/assurance",
    { schema: { body: assuranceSchema } },
    (req) => optional.execute(req.body),
  );
  app.get("/api/veracity", investigation.view);
  app.get("/api/veracity/comparison", async () => savedComparison());
  app.get("/api/veracity/rp1", async () => savedRP1());
  app.get("/api/veracity/rp1b", async () => savedRP1b());
  app.get("/api/veracity/rp1c", async () => savedRP1c());
  app.get("/api/veracity/rp1d", async () => savedRP1d());
  app.post<{ Body: Review }>(
    "/api/veracity",
    { schema: { body: reviewSchema } },
    (req) => investigation.act(req.body),
  );
  app.get("/api/execution", execution.catalog);
  const workflow = workflows(store, samples);
  app.get("/api/replays", workflow.catalog);
  app.get("/api/replays/studies/evidence", async () => {
    if (!(await store.read(t06)).approved)
      throw new Invalid("Approve T06 first.");
    return t06.replies.map((r) => ({
      name: r.name,
      message: r.answer.message,
      decision: r.answer.decision,
    }));
  });
  app.get("/api/replays/studies", async () =>
    (await store.studies()).reverse().map(inspectStudy),
  );
  app.post<{ Body: StudyCommand }>(
    "/api/replays/studies",
    { schema: { body: studySchema } },
    async (r) => {
      const result = study(await store.read(t06), r.body);
      await store.insertStudy(result);
      return result;
    },
  );
  app.get<{ Params: { id: string } }>(
    "/api/replays/studies/:id/export",
    async (r) => {
      const result = (await store.studies()).find((s) => s.id === r.params.id);
      if (!result) throw new Invalid("Unknown checker study.");
      return exportStudy(result);
    },
  );
  app.post<{ Body: Edit }>(
    "/api/replays/drafts",
    { schema: { body: editSchema } },
    (r) => workflow.edit(r.body),
  );
  app.post<{ Body: ConfirmMapping }>(
    "/api/replays/confirmations",
    { schema: { body: confirmMappingSchema } },
    (r) => workflow.confirm(r.body),
  );
  app.get<{ Params: { test: string } }>("/api/replays/tests/:test", (r) =>
    workflow.open(r.params.test),
  );
  app.get<{ Params: { id: string } }>("/api/replays/:id", (r) =>
    workflow.inspect(r.params.id),
  );
  app.post<{ Body: ReplayCommand }>(
    "/api/replays",
    { schema: { body: replaySchema } },
    (r) => workflow.run(r.body),
  );
  app.post<{ Body: ReplayAllCommand }>(
    "/api/replays/batch",
    { schema: { body: replayAllSchema } },
    (r) => workflow.runAll(r.body),
  );
  app.get("/api/execution/comparisons", execution.comparisons);
  app.get<{ Params: { id: string } }>(
    "/api/execution/comparisons/:id/export",
    async (r) => exportProfiles(await execution.getComparison(r.params.id)),
  );
  app.get<{ Params: { id: string } }>("/api/execution/comparisons/:id", (req) =>
    execution.getComparison(req.params.id),
  );
  app.post<{ Body: Selection }>(
    "/api/execution/comparisons",
    { schema: { body: profileSchema } },
    async (req, reply) => {
      const id = await execution.startComparison(req.body);
      return reply.code(202).send({ id });
    },
  );
  app.post<{ Params: { id: string }; Body: Classification }>(
    "/api/execution/:id/classifications",
    { schema: { body: classificationSchema } },
    (req) => store.classify(req.params.id, req.body),
  );
  app.get<{ Params: { id: string } }>("/api/execution/:id", (req) =>
    execution.get(req.params.id),
  );
  app.post<{ Body: RunRequest }>(
    "/api/execution",
    { schema: { body: runSchema } },
    async (req, reply) => {
      const id = await execution.start(req.body);
      return reply.code(202).send({ id });
    },
  );
  app.post<{ Body: PairedCommand }>(
    "/api/paired",
    { schema: { body: pairedSchema } },
    (req) => paired.submit(req.body),
  );
  app.post<{ Body: FindingCommand }>(
    "/api/blind/findings",
    {
      schema: {
        description:
          "Record a review decision or apply a proposed change as a new revision and recheck it.",
        body: {
          type: "object",
          additionalProperties: false,
          required: ["key", "index", "sequence", "choice"],
          properties: {
            key: { type: "string", pattern: "^[a-f0-9]{64}$" },
            index: { type: "integer", minimum: 0 },
            sequence: { type: "integer", minimum: 0 },
            rationale: {
              type: "string",
              maxLength: 1800,
              minLength: 1,
              pattern: "\\S",
            },
            choice: {
              type: "string",
              enum: ["keep", "amend", "reopen", "apply"],
            },
          },
        },
      },
    },
    async (req) => {
      const current = audit(req.query);
      if (current === audits.extended) await paired.guard(["T07"]);
      await current.review(req.body);
      return current.report();
    },
  );
  app.post<{ Body: { key: string } }>(
    "/api/blind",
    {
      schema: {
        description:
          "Start or resume an independent blind review for the approved suite.",
        body: {
          type: "object",
          additionalProperties: false,
          required: ["key"],
          properties: { key: { type: "string", pattern: "^[a-f0-9]{64}$" } },
        },
      },
    },
    async (req, reply) => {
      if (audit(req.query) === audits.extended) await paired.guard(["T07"]);
      await audit(req.query).start(req.body.key);
      return reply.code(202).send({ started: true });
    },
  );
  async function disputeMembers() {
    const generated = await store.projects.samples();
    return Promise.all(
      generated.map(async (sample) => ({
        sample,
        state: await store.read(sample),
      })),
    );
  }
  app.get("/api/disputes", async () => inbox(await disputeMembers()));
  app.post<{ Body: ScopeCommand }>(
    "/api/disputes",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["action", "targets"],
          properties: {
            action: { enum: ["repair", "revalidate", "approve"] },
            group: { type: "string", pattern: "^[a-f0-9]{64}$" },
            targets: {
              type: "array",
              minItems: 1,
              maxItems: 100,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "pin"],
                properties: {
                  id: { type: "string" },
                  pin: { type: "string", pattern: "^[a-f0-9]{64}$" },
                },
              },
            },
          },
        },
      },
    },
    async (req) => {
      const rows = prepareChanges(await disputeMembers(), req.body);
      await store.saveRows(rows);
      return inbox(await disputeMembers());
    },
  );
  app.get("/api/suite", async () =>
    Promise.all(
      samples.map(async (sample) => {
        const { id, title, count, revision, status } = project(
          sample,
          await store.read(sample),
        );
        return { id, title, count, revision, status };
      }),
    ),
  );
  app.get(
    "/api/flows",
    {
      schema: {
        description:
          "Read review groups. Proposals appear only for members explicitly opened for assisted review.",
      },
    },
    () => store.flows(),
  );
  app.post<{ Params: { id: string }; Body: FlowCommand }>(
    "/api/flows/:id",
    {
      schema: {
        body: flowSchema,
        description:
          "Reveal, edit, resolve a customer message or approve a pinned selection. Resolving an exception leaves approval pending.",
      },
    },
    async (req) => {
      await paired.guard(req.body.targets.map((t) => t.id));
      await store.saveFlow(req.params.id, req.body);
      if (req.body.action === "approve")
        await forTest(req.body.targets[0].id).afterApproval();
      return store.flows();
    },
  );
  const params = {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", pattern: "^(T(0[1-9]|1[0-2])|G[a-f0-9]{12})$" },
    },
  };
  async function getSample(
    id: string,
  ): Promise<import("../../packages/oracle/pack.ts").Sample> {
    const s =
      samples.find((s) => s.id === id) ?? (await store.projects.sample(id));
    if (!s) throw new Invalid("Unknown test.");
    return s;
  }
  const response = {
    200: {
      description:
        "Current review. Each comparison appears only after its own judgment is committed. Checks and replies appear after expectation verification.",
      type: "object",
      additionalProperties: true,
      properties: {
        id: { type: "string" },
        version: { type: "integer" },
        reviews: { type: "object", additionalProperties: true },
        comparisons: { type: "object", additionalProperties: true },
      },
    },
  };
  app.get<{ Params: { id: string } }>(
    "/api/tests/:id",
    { schema: { params, response } },
    async (req) => {
      const sample = await getSample(req.params.id);
      return project(sample, await store.read(sample));
    },
  );
  app.post<{ Params: { id: string }; Body: Command }>(
    "/api/tests/:id",
    { schema: { params, body: commandSchema, response } },
    async (req) => {
      const sample = await getSample(req.params.id);
      if (!sample.source) await paired.guard([sample.id]);
      const state = await store.save(sample, req.body);
      if (req.body.action === "approve" && !sample.source)
        await forTest(sample.id).afterApproval();
      return project(sample, state);
    },
  );
  if (assets)
    await app.register(serve, {
      root: fileURLToPath(new URL("../web/dist/", import.meta.url)),
    });
  return app;
}
