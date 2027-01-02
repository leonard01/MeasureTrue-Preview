import type { Activity } from "./activity.ts";
import type { FastifyInstance } from "fastify";
import { Type as T } from "@sinclair/typebox";
import { amlPlan } from "../../packages/oracle/aml.ts";
import { amlResults } from "../../packages/reporting/aml.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import type { AMLStore, Ruling } from "../../packages/persistence/aml.ts";

const schema = T.Object(
  {
    kind: T.Union([T.Literal("expectation"), T.Literal("execution")]),
    pin: T.String({ pattern: "^[a-f0-9]{64}$" }),
    grades: T.Array(
      T.Union([T.Literal("PASS"), T.Literal("FAIL"), T.Literal("UNRESOLVED")]),
      { minItems: 4, maxItems: 4 },
    ),
    resolved: T.Array(T.String({ pattern: "^D[1-4]$" }), {
      uniqueItems: true,
      maxItems: 4,
    }),
  },
  { additionalProperties: false },
);

export function registerAML(app: FastifyInstance, store: AMLStore) {
  const revised = amlPlan("shared"),
    legacy = amlPlan("legacy");
  async function activePlan() {
    const run = await store.latest(revised.plan.protocol);
    const queue = run ? undefined : await store.waiting(revised.plan.protocol);
    if (run || queue) return { pilot: revised, run, queue };
    const prior = await store.latest(legacy.plan.protocol);
    const waiting = prior
      ? undefined
      : await store.waiting(legacy.plan.protocol);
    return prior || waiting
      ? { pilot: legacy, run: prior, queue: waiting }
      : { pilot: revised, run: undefined, queue: undefined };
  }
  async function snapshot() {
    const { pilot, run, queue } = await activePlan();
    const decisions = run ? await store.decisions(run.id) : [];
    return { run, report: amlResults(pilot, run, decisions, queue) };
  }
  app.get("/api/aml/oracles", async () => (await snapshot()).report);
  app.post<{ Params: { test: string }; Body: typeof schema.static }>(
    "/api/aml/:test/approve",
    { schema: { body: schema } },
    async (req) => {
      const { run, report } = await snapshot();
      const item = report.items.find((x) => x.key === req.params.test);
      if (!item || !run || report.state !== "complete")
        throw new Invalid("A complete blind comparison is required.");
      const { kind, pin, grades, resolved } = req.body;
      const expectation = kind === "expectation";
      if (pin !== (expectation ? item.expectationPin : item.executionPin))
        throw new Invalid("The investigation changed. Reload the comparison.");
      if (expectation && grades.some((g) => g !== "PASS"))
        throw new Invalid("Challenged checks cannot be approved as written.");
      if (!expectation && !item.approved)
        throw new Invalid("Approve the shared expectations first.");
      if (
        item.rows.some(
          (r, i) =>
            (expectation
              ? r.challenge
              : r.disputed || grades[i] !== r.audit.status) &&
            !resolved.includes(r.alias),
        )
      )
        throw new Invalid("Resolve each flagged check before approving.");
      const entry: Ruling = {
        kind,
        pin,
        grades,
        at: new Date().toISOString(),
        authority: "local operator",
        ...(!expectation ? { seal: item.seal } : {}),
      };
      await store.approve(
        run,
        entry,
        expectation ? undefined : item.expectationPin,
      );
      return (await snapshot()).report;
    },
  );
  return async (snapshot: Activity) => {
    const { pilot, run, queue: wait } = await activePlan();
    if (!run && !wait) return snapshot;
    if (run?.finished && !run.failure) return snapshot;
    const stale =
      run && Date.now() - (run.calls.at(-1)?.started ?? run.started) > 600000;
    snapshot.tasks.push({
      area: "oracle",
      test: "AML",
      name:
        "Blind reviews · " +
        (run?.calls.length ?? 0) +
        " of " +
        pilot.plan.jobs.length,
      state:
        stale || run?.failure || wait?.state === "blocked"
          ? "failed"
          : run
            ? "running"
            : "queued",
      started: run?.started,
    });
    return snapshot;
  };
}
