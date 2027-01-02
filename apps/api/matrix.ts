import { inspectMatrix } from "../../packages/execution/matrix-compatibility.ts";
import { capture } from "../../packages/execution/claim-bindings.ts";
import { analyse } from "../../packages/reporting/consistency.ts";
import {
  day30Study,
  batchStudy,
  singleStudy,
} from "../../packages/reporting/studies.ts";
import type { FastifyInstance } from "fastify";
import { Type as T } from "@sinclair/typebox";
import { samples } from "../../packages/oracle/pack.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import { networks } from "../../packages/execution/networks.ts";
import {
  type Batch,
  executeMatrix,
  matrixEvidence,
  planMatrix,
} from "../../packages/execution/matrix.ts";
import {
  matrixSchema,
  type MatrixRequest,
} from "../../packages/contracts/matrix.ts";
import type { Tester } from "../../packages/execution/index.ts";
import { matrixReport } from "../../packages/reporting/matrix.ts";
import {
  seriesSchema,
  type SeriesRequest,
} from "../../packages/contracts/series.ts";
import {
  executeSeries,
  planSeries,
  seriesReport,
  type Series,
} from "../../packages/execution/series.ts";
import {
  recommend,
  decision,
  reassess,
  decisionSchema,
  type SavedDecision,
  type DecisionInput,
} from "../../packages/reporting/recommendations.ts";
import type { openStore } from "../../packages/persistence/index.ts";
import type { activityTracker } from "./activity.ts";

export async function registerMatrix(
  app: FastifyInstance,
  store: Awaited<ReturnType<typeof openStore>>,
  activity: ReturnType<typeof activityTracker>,
  claim: (value: boolean) => void,
  tester?: Tester,
) {
  const db = store.matrices;
  const series = db.series;
  for (const row of await series.list()) {
    if (row.status !== "running") continue;
    const s = await series.get(row.id);
    const trials = await series.summaries(row.id);
    const unsafe = trials.some((t) => t.pending || t.status === "blocked");
    s.status = unsafe ? "blocked" : "paused";
    s.reason = unsafe
      ? "Delivery unknown after interruption. Check the provider ledger before starting again."
      : "Interrupted between stages. Completed work is preserved.";
    await series.save(s);
  }
  let busy = false,
    active = "",
    cancel = false,
    work: Promise<void> | undefined;
  for (const row of await db.list()) {
    if (row.status !== "running") continue;
    const b = await db.get(row.id);
    b.status = b.pending.length ? "blocked" : "paused";
    b.reason = b.pending.length
      ? "Interrupted provider call. Delivery unknown. No automatic retry."
      : "Interrupted between stages.";
    await db.save(b);
  }
  async function source(id: string) {
    const s =
      samples.find((s) => s.id === id) ?? (await store.projects.sample(id));
    if (!s) throw new Invalid("Unknown test.");
    return matrixEvidence(s, await store.read(s));
  }
  function config(mode: MatrixRequest["mode"], workshop = false) {
    if (mode === "simulation")
      return networks(
        "simulation",
        workshop ? "rooms-illustration-1" : "day30-illustration-1",
        workshop,
      );
    if (tester?.tools === "none" && tester.revision)
      return networks("live", tester.revision, workshop);
  }
  function saved(row: SavedDecision, now?: SavedDecision["meta"]) {
    return {
      ...row,
      stale: reassess(
        row.meta,
        row.baseline.graph,
        row.protocol,
        now,
        config(row.mode, row.meta.workshop),
      ),
    };
  }
  async function choices(id: string) {
    const report = matrixReport(await db.get(id));
    const { test, mode } = report.cmd;
    let now: SavedDecision["meta"] | undefined;
    try {
      now = (await source(test)).meta;
    } catch (err) {
      if (!(err instanceof Invalid)) throw err;
    }
    const configuration = config(mode, report.meta.workshop);
    const stale = report.pairs
      .map((p) =>
        reassess(report.meta, p.graph, report.cmd.network, now, configuration),
      )
      .find(Boolean);
    const history = await db.decisions(test, mode);
    const current = history.find((d) => d.action === "approve");
    const result = {
      advice: {
        cost: recommend(report, "cost"),
        speed: recommend(report, "speed"),
      },
      version: history[0]?.version ?? 0,
      history,
      current: current && saved(current, now),
      stale,
    };
    return { report, result };
  }
  async function catalog() {
    const tests = [];
    const supported: string[] = [];
    const unavailable: { test: string; title: string; reason: string }[] = [];
    for (const sample of [...(await store.projects.samples()), ...samples]) {
      const state = await store.read(sample);
      if (!state.approved) {
        unavailable.push({
          test: sample.id,
          title: sample.title,
          reason: "Oracle approval required",
        });
        continue;
      }
      try {
        const { meta, items } = matrixEvidence(sample, state);
        const { request, policy, records } = items[0].input;
        if (capture({ request, policy, records }).facts.kind !== "unsupported")
          supported.push(meta.test);
        if (meta.excluded.length === meta.replies)
          unavailable.push({
            test: sample.id,
            title: sample.title,
            reason: "No scored replies",
          });
        else tests.push(meta);
      } catch (err) {
        if (!(err instanceof Invalid)) throw err;
        unavailable.push({
          test: sample.id,
          title: sample.title,
          reason: err.message,
        });
      }
    }
    const defaults = [];
    for (const t of tests) {
      for (const mode of ["simulation", "live"] as const) {
        const row = (await db.decisions(t.test, mode)).find(
          (r) => r.action === "approve",
        );
        if (row) defaults.push(saved(row, t));
      }
    }
    return {
      tests,
      unavailable,
      factsFirst: { supported, live: !!tester?.extract },
      recentUsage: tester?.revision
        ? await db.recentUsage(tester.revision)
        : undefined,
      simulation: config("simulation")!,
      workshop: {
        simulation: config("simulation", true)!,
        live: config("live", true),
      },
      live: config("live"),
      defaults,
      active,
      history: [...(await db.list()), ...(await series.list())].sort((a, b) =>
        b.started.localeCompare(a.started),
      ),
    };
  }
  async function launch(make: () => Promise<Batch | Series>) {
    if (busy) throw new Invalid("Another comparison is running.");
    claim(true);
    busy = true;
    try {
      const batch = await make();
      active = batch.id;
      cancel = false;
      batch.status = "running";
      delete batch.reason;
      const multi = "plans" in batch;
      const prior = multi ? await series.summaries(batch.id) : [];
      if (multi) await series.save(batch);
      else await db.save(batch);
      activity.clear("matrix");
      work = (
        multi
          ? executeSeries(batch, prior, {
              tester,
              stop: () => cancel,
              save: (i, b) => series.saveTrial(batch.id, i, b),
              load: (i) => series.trial(batch.id, i),
              start: (test, round, name) => {
                const label = "Round " + round + " · " + name;
                activity.add("matrix", test, label);
                return activity.start("matrix", test, label);
              },
            })
          : executeMatrix(batch, {
              tester,
              save: db.save,
              stop: () => cancel,
              start: (name) => {
                activity.add("matrix", batch.plan.cmd.test, name);
                return activity.start("matrix", batch.plan.cmd.test, name);
              },
            })
      )
        .then(async () => {
          if (multi) await series.save(batch);
        })
        .catch(async () => {
          if (multi) {
            batch.status = "blocked";
            batch.reason =
              "Batch interrupted. Check saved evidence before starting another run.";
            await series.save(batch);
            return;
          }
          const last = await db.get(batch.id);
          last.status = "blocked";
          last.reason =
            "Execution interrupted. Confirm the stage history before starting another run.";
          await db.save(last);
        })
        .finally(() => {
          active = "";
          busy = false;
          claim(false);
          activity.finish("matrix");
        });
      return { id: batch.id };
    } catch (e) {
      busy = false;
      active = "";
      claim(false);
      throw e;
    }
  }
  type Path = { Params: { id: string } };
  app.get("/api/matrix", catalog);
  app.get<Path>("/api/matrix/:id/consistency", async (r) => {
    const { id } = r.params;
    if (id === "day30-live") return analyse(day30Study());
    if (!id.startsWith("batch-")) return analyse(singleStudy(await db.get(id)));
    const s = await series.get(id);
    if (s.status === "running")
      throw new Invalid("Wait for this batch to stop before comparing rounds.");
    const report = seriesReport(s, await series.summaries(id));
    return analyse(
      await batchStudy(
        s,
        report.trials.map((t) => t.id),
        (i) => series.trial(id, i),
      ),
    );
  });
  app.post<{ Body: SeriesRequest }>(
    "/api/matrix/series",
    {
      schema: {
        body: seriesSchema,
        description:
          "Freeze approved revisions and repeat selected networks across the batch.",
      },
    },
    (r) => launch(() => planSeries(r.body, source, tester)),
  );
  app.get<Path>("/api/matrix/series/:id", async (r) => {
    const s = await series.get(r.params.id);
    return seriesReport(s, await series.summaries(s.id));
  });
  app.get<{ Params: { id: string; index: string } }>(
    "/api/matrix/series/:id/trials/:index",
    async (r) => {
      const b = await series.trial(r.params.id, Number(r.params.index));
      return matrixReport(b);
    },
  );
  app.get<Path>("/api/matrix/series/:id/export", async (r, reply) => {
    const s = await series.get(r.params.id);
    if (s.status === "running")
      throw new Invalid("Pause the batch before exporting.");
    const report = seriesReport(s, await series.summaries(s.id));
    const trials = [];
    for (const t of report.trials)
      trials.push(await series.trial(s.id, t.index));
    reply.header(
      "Content-Disposition",
      'attachment; filename="' + s.id + '.json"',
    );
    return { report, series: s, trials };
  });
  app.post<Path>("/api/matrix/series/:id/resume", (r) =>
    launch(async () => {
      const s = await series.get(r.params.id);
      const trials = await series.summaries(s.id);
      const report = seriesReport(s, trials);
      if (
        s.status !== "paused" ||
        trials.some((t) => t.pending || t.status === "blocked")
      )
        throw new Invalid("Only safely paused batches can resume.");
      if (report.wallMs >= s.cmd.seconds * 1000)
        throw new Invalid("Batch time limit reached. Start a new comparison.");
      const checked = await planSeries(s.cmd, source, tester);
      if (checked.hash !== s.hash)
        throw new Invalid("Batch approval, profiles or evidence changed.");
      return s;
    }),
  );
  app.get<Path>(
    "/api/matrix/:id/choices",
    async (r) => (await choices(r.params.id)).result,
  );
  app.post<Path & { Body: DecisionInput }>(
    "/api/matrix/:id/choices",
    {
      schema: {
        body: decisionSchema,
        description:
          "Record a human decision on the current verified recommendation for one test and run mode.",
      },
    },
    async (r) => {
      const { report, result } = await choices(r.params.id);
      if (result.stale) throw new Invalid(result.stale);
      if (result.version !== r.body.version)
        throw new Invalid("Decision history changed. Refresh the comparison.");
      const row = decision(report, r.body);
      await db.decide(row);
      return row;
    },
  );
  app.get<Path>("/api/matrix/:id", async (r) =>
    matrixReport(await db.get(r.params.id)),
  );
  app.get<Path>("/api/matrix/:id/export", async (r, reply) => {
    const b = await db.get(r.params.id);
    reply.header(
      "Content-Disposition",
      'attachment; filename="comparison-' + b.id + '.json"',
    );
    const decisions = (
      await db.decisions(b.plan.cmd.test, b.plan.cmd.mode)
    ).filter((d) => d.run === b.id);
    return { report: matrixReport(b), batch: b, decisions };
  });
  app.post<{
    Body: Pick<
      MatrixRequest,
      "test" | "scope" | "mode" | "testers" | "reviewers"
    >;
  }>(
    "/api/matrix/compatibility",
    {
      schema: {
        body: T.Pick(
          matrixSchema,
          ["test", "scope", "mode", "testers", "reviewers"],
          { additionalProperties: false },
        ),
      },
    },
    async (req) => {
      const { test, scope, mode, testers, reviewers } = req.body;
      const current = await source(test);
      if (scope !== current.meta.scope)
        throw new Invalid("Stale selection. Refresh the test.");
      const available = config(mode, current.meta.workshop);
      if (!available) throw new Invalid("A tool-free adapter is required.");
      const graphs = available.graphs.filter(
        (g) => testers.includes(g.tp) && reviewers.some((r) => r === g.rp),
      );
      return inspectMatrix(
        graphs,
        current.items,
        mode === "simulation" || !!tester?.extract,
        available.model,
      );
    },
  );
  app.post<{ Body: MatrixRequest }>(
    "/api/matrix",
    {
      schema: {
        body: matrixSchema,
        description:
          "Pin approved references and start a profile comparison on the same frozen replies.",
      },
    },
    (r) =>
      launch(async () => planMatrix(await source(r.body.test), r.body, tester)),
  );
  app.post<Path>("/api/matrix/:id/cancel", async (r) => {
    if (active !== r.params.id) throw new Invalid("No active comparison.");
    cancel = true;
    return { stopping: true };
  });
  app.post<Path & { Body: { seconds: number } }>(
    "/api/matrix/:id/resume",
    {
      schema: {
        body: T.Object(
          { seconds: T.Integer({ minimum: 1, maximum: 7200 }) },
          { additionalProperties: false },
        ),
      },
    },
    (r) =>
      launch(async () => {
        const b = await db.get(r.params.id);
        if (b.status !== "paused" || b.pending.length)
          throw new Invalid("Only safely paused work can resume.");
        const current = planMatrix(
          await source(b.plan.cmd.test),
          b.plan.cmd,
          tester,
        );
        if (current.hash !== b.hash)
          throw new Invalid("Test, network or reference changed.");
        if (
          r.body.seconds !== b.plan.cmd.seconds ||
          b.wallMs >= b.plan.cmd.seconds * 1000
        )
          throw new Invalid(
            "Time limit reached or changed. Start a new bounded comparison.",
          );
        return b;
      }),
  );
  app.addHook("onClose", async () => {
    cancel = true;
    await work;
  });
  return catalog;
}
export type MatrixCatalog = Awaited<
  ReturnType<Awaited<ReturnType<typeof registerMatrix>>>
>;
