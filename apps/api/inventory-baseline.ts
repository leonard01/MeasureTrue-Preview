import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { digest } from "../../packages/core/digest.ts";
import {
  inventoryMatrix,
  matrixCsv,
  type Baseline,
} from "../../packages/reporting/inventory-matrix.ts";
import { inventoryPlan } from "../../packages/execution/inventory-matrix.ts";
import { inventoryQueue } from "../../packages/projects/inventory-suite.ts";
import type { Review } from "../../packages/oracle/inventory-review.ts";
import { Invalid } from "../../packages/oracle/index.ts";

export function registerBaseline(
  app: FastifyInstance,
  folder: string,
  review: (key: string) => Promise<Review>,
) {
  app.get<{
    Params: { test: string };
    Querystring: { round?: string; format?: string };
  }>("/api/inventory/baseline/:test", async (req, reply) => {
    const { test } = req.params;
    const keys = inventoryQueue
      .filter((i) => i.test === test)
      .map((i) => i.key);
    if (!keys.length) throw new Invalid("Unknown test");
    const files = (await readdir(folder, { withFileTypes: true })).filter(
      (f) =>
        f.isFile() &&
        new RegExp("^" + test + "-\\w{1,30}-[a-f0-9]{12}\\.json$").test(f.name),
    );
    const rounds: string[] = [];
    let selected: Baseline | undefined;
    for (const file of files) {
      const data: Baseline = JSON.parse(
        await readFile(join(folder, file.name), "utf8"),
      );
      if (
        !inventoryPlan(data.version) ||
        data.test !== test ||
        data.mode !== "live" ||
        data.sources.length !== keys.length ||
        data.sources.some((s, i) => s.key !== keys[i])
      )
        continue;
      if (!selected || data.started > selected.started) {
        if (!req.query.round || req.query.round === data.round) selected = data;
      }
      rounds.push(data.round);
    }
    if (!selected) return { rounds: [] };
    // Revalidate human approvals against the local workbench. Never present
    // an earlier revision's results as evidence for the current test.
    for (const s of selected.sources) {
      const latest = await review(s.key);
      if (
        !latest.approved ||
        digest(latest.reference) !== digest(s.reference) ||
        latest.seal !== s.observation.seal ||
        digest(latest.plan.rules) !== digest(s.rules)
      )
        return { rounds: [], stale: true };
    }
    const report = inventoryMatrix(selected);
    reply.header("Cache-Control", "no-store");
    if (req.query.format === "csv")
      return reply
        .type("text/csv; charset=utf-8")
        .header(
          "Content-Disposition",
          'attachment; filename="' + test + '-matrix.csv"',
        )
        .send(matrixCsv(report));
    if (req.query.format === "json")
      return reply
        .header(
          "Content-Disposition",
          'attachment; filename="' + test + '-details.json"',
        )
        .send(report);
    return { rounds: [...new Set(rounds)], report };
  });
}

// The CLI is a separate process. Only expose task labels, never the trace.
export async function baselineActivity(
  folder: string,
  snapshot: import("./activity.ts").Activity,
) {
  const files = await readdir(folder, { withFileTypes: true });
  for (const file of files) {
    if (
      !file.isFile() ||
      !/^I(?:0[1-9]|1[0-2])-\w{1,30}-[a-f0-9]{12}\.json\.lock$/.test(file.name)
    )
      continue;
    try {
      const run: Baseline = JSON.parse(
        await readFile(join(folder, file.name.slice(0, -5)), "utf8"),
      );
      if (!inventoryPlan(run.version) || run.finished) continue;
      for (const c of run.cells) {
        const current = c.calls.find((x) => !x.end);
        if (current)
          snapshot.tasks.push({
            area: "inventory",
            test: c.key,
            name: c.tp + " · " + current.role,
            state:
              Date.now() - current.started > 300000 ? "stopped" : "running",
            started: current.started,
          });
      }
    } catch {
      /* A lock may precede the first atomic write. */
    }
  }
  return snapshot;
}
