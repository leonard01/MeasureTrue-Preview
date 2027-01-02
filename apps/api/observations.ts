import { bindObservation } from "../../packages/execution/capability-bindings.ts";
import {
  profileIds,
  planCompatibility,
  checkStage,
} from "../../packages/execution/compatibility.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import type { FastifyInstance } from "fastify";
import { Type as T } from "@sinclair/typebox";
import {
  episodeSchema,
  inspectObservationSchema,
  type Episode,
  type Inspection,
} from "../../packages/contracts/observations.ts";
import { reportObservation } from "../../packages/reporting/observations.ts";
import type { observationStore } from "../../packages/persistence/observations.ts";

export function registerObservations(
  app: FastifyInstance,
  store: Awaited<ReturnType<typeof observationStore>>,
) {
  const params = T.Object(
    { seal: T.String({ pattern: "^[a-f0-9]{64}$" }) },
    { additionalProperties: false },
  );
  type Route = { Params: { seal: string } };
  app.post<{ Body: Episode }>(
    "/api/observations",
    { schema: { body: episodeSchema } },
    (req) => store.capture(req.body),
  );
  app.get<Route>("/api/observations/:seal", { schema: { params } }, (req) =>
    store.read(req.params.seal),
  );
  // Only inspect the sealed local observation. The client cannot claim a
  // solver, grant tool access, inject outputs or substitute an answer key.
  const selection = T.Object(
    {
      stages: T.Array(T.String({ enum: profileIds }), {
        minItems: 1,
        maxItems: 2,
        uniqueItems: true,
      }),
      tp5bVersion: T.Optional(T.Union([T.Literal(1), T.Literal(2)])),
      mode: T.Union([T.Literal("standard"), T.Literal("sandbox")]),
    },
    { additionalProperties: false },
  );
  app.post<
    Route & {
      Body: {
        tp5bVersion?: 1 | 2;
        stages: string[];
        mode: "standard" | "sandbox";
      };
    }
  >(
    "/api/observations/:seal/compatibility",
    { schema: { params, body: selection } },
    async (req) => {
      const frozen = await store.read(req.params.seal);
      const input = bindObservation(frozen, req.body.stages, {
        configuration: "local-replay-v1",
        mode: req.body.mode,
        advertised: ["Response", "State", "Trace"],
        tools: [],
        permissions: [],
      });
      if (req.body.tp5bVersion !== undefined) {
        if (input.stages[0].id !== "TP5b")
          throw new Invalid("A TP5b version requires TP5b as the first stage.");
        input.stages[0].version = req.body.tp5bVersion;
      }
      try {
        const plan = planCompatibility(input);
        return {
          selection: plan.selection,
          plan: plan.seal,
          first: checkStage(plan, input, 0),
          pending: req.body.stages.slice(1),
        };
      } catch {
        throw new Invalid("Incompatible profile stage declarations.");
      }
    },
  );
  // Local diagnostic inspection. Accept no answer key, provider settings or executable steps.
  app.post<Route & { Body: Inspection }>(
    "/api/observations/:seal/replay",
    { schema: { params, body: inspectObservationSchema } },
    async (req) => {
      const { run, assessment } = req.body;
      return reportObservation(
        await store.read(req.params.seal),
        run,
        assessment,
      );
    },
  );
}
