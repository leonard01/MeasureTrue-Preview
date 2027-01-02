import { inventoryReverification } from "./inventory-reverification.ts";
import { registerInventoryOracle } from "./inventory-oracle.ts";
import type { FastifyInstance } from "fastify";
import { Type as T } from "@sinclair/typebox";
import { inventoryAdapter } from "../../packages/adapters/inventory.ts";
import {
  i05Controls,
  runI05,
  type Control,
} from "../../packages/projects/inventory.ts";
import type { observationStore } from "../../packages/persistence/observations.ts";
import { inventoryReport } from "../../packages/reporting/inventory.ts";

export function registerInventory(
  app: FastifyInstance,
  store: Awaited<ReturnType<typeof observationStore>>,
  activity: Parameters<typeof inventoryReverification>[1],
  tester?: Parameters<typeof inventoryReverification>[2],
  directory?: string,
) {
  const recheck = inventoryReverification(store, activity, tester);
  registerInventoryOracle(app, store, recheck, directory);
  app.get("/api/inventory", async () => ({
    adapter: inventoryAdapter,
    test: "I05",
    controls: i05Controls,
  }));
  // Callers may select a versioned synthetic control, never a tool or a script.
  app.post<{ Body: { control: Control } }>(
    "/api/inventory/i05",
    {
      schema: {
        body: T.Object(
          { control: T.Union(i05Controls.map((name) => T.Literal(name))) },
          { additionalProperties: false },
        ),
      },
    },
    async (req) => {
      const { observation, parent } = runI05(req.body.control);
      const report = inventoryReport(observation);
      await store.saveSimulation(req.body.control, observation, parent);
      return { ...report, control: req.body.control, parentSeal: parent?.seal };
    },
  );
  app.get<{ Params: { seal: string } }>(
    "/api/inventory/:seal/audit",
    {
      schema: {
        params: T.Object(
          { seal: T.String({ pattern: "^[a-f0-9]{64}$" }) },
          { additionalProperties: false },
        ),
      },
    },
    async (req) => {
      const { observation, control, parentSeal } = await store.simulation(
        req.params.seal,
      );
      return { ...inventoryReport(observation), control, parentSeal };
    },
  );
  return recheck;
}
