import { registerBaseline } from "./inventory-baseline.ts";
import { applyEdits } from "../../packages/oracle/inventory-edits.ts";
import {
  expectationEdit,
  type EditCommand,
} from "../../packages/contracts/inventory-edits.ts";
import type { FastifyInstance } from "fastify";
import { traceComparison } from "../../packages/reporting/trace-oracles.ts";
import { Type as T } from "@sinclair/typebox";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import {
  attachComparison,
  approveExpectations,
  withExpectation,
  type ExpectationCommand,
  currentReview,
  inspectHistory,
  intervention,
  type Command,
} from "../../packages/oracle/inventory-review.ts";
import type { observationStore } from "../../packages/persistence/observations.ts";
import { Invalid } from "../../packages/oracle/index.ts";

const base = "/api/inventory/oracle";
const closed = { additionalProperties: false };
const params = T.Object(
  { key: T.String({ pattern: "^I(?:0[1-9]|1[0-2])-[A-I]$" }) },
  closed,
);
const scope = {
  scope: T.String({ pattern: "^[a-f0-9]{64}$" }),
  version: T.Integer({ minimum: 0 }),
};
type Retry = { action: "retry-reverification"; scope: string; version: number };
const body = T.Union([
  T.Object({ ...scope, action: T.Literal("retry-reverification") }, closed),
  T.Object(
    {
      ...scope,
      action: T.Literal("edit-expectations"),
      approved: T.Boolean(),
      edit: expectationEdit,
    },
    closed,
  ),
  T.Object(
    {
      ...scope,
      action: T.Literal("approve-expectations"),
      pin: T.Optional(scope.scope),
      acceptChallenges: T.Optional(T.Boolean()),
    },
    closed,
  ),
  T.Object({ ...scope, action: T.Literal("approve") }, closed),
  T.Object(
    {
      ...scope,
      action: T.Literal("revise"),
      changes: T.Array(
        T.Object(
          {
            id: T.String({ maxLength: 40 }),
            grade: T.Union([
              T.Literal("PASS"),
              T.Literal("FAIL"),
              T.Literal("UNRESOLVED"),
            ]),
          },
          closed,
        ),
        { minItems: 1, maxItems: 500 },
      ),
    },
    closed,
  ),
]);
type Route = { Params: { key: string } };
export function registerInventoryOracle(
  app: FastifyInstance,
  store: Awaited<ReturnType<typeof observationStore>>,
  rechecks: ReturnType<
    typeof import("./inventory-reverification.ts").inventoryReverification
  >,
  directory?: string,
) {
  // Queue entries are immutable. Rebuilding one creates the same observation,
  // and any change in evidence, rules or checks gives a new approval scope.
  function inspect(key: string, compare: ReturnType<typeof traceComparison>) {
    const item = inventoryQueue.find((i) => i.key === key);
    if (!item) throw new Invalid("Unknown inventory history.");
    const capture = prepareHistory(item);
    const inspection = inspectHistory(capture);
    return {
      capture,
      inspection: attachComparison(inspection, compare(key, inspection)),
    };
  }
  async function latestComparison() {
    const current = await store.traceRuns.latest();
    const original = current?.baseline
      ? await store.traceRuns.read(current.baseline.id)
      : undefined;
    return traceComparison(current, original);
  }
  app.get(base, async () => {
    const compare = await latestComparison();
    return Promise.all(
      inventoryQueue.map(async (item) => {
        const original = inspect(item.key, compare);
        const raw = applyEdits(
          original.inspection,
          original.capture,
          await store.edits(original.inspection.expectationScope),
        ).inspection;
        const inspection = withExpectation(
          await rechecks.attach(raw, item.key),
          await store.expectation(raw.expectationScope),
        );
        const history = await store.reviewHistory(inspection.scope);
        const {
          approved,
          blocked,
          onHold,
          rows: decisions,
        } = currentReview(inspection, history);
        const rows = decisions.flatMap((d) =>
          d.comparison ? [d.comparison] : [],
        );
        const summary = (entries: typeof rows) =>
          entries.map((d) => ({
            id: d.id,
            audit: d.audit,
            profiles: d.profiles.map(
              ({
                profile,
                grade,
                split,
                policyConflict,
                citationGap,
                disagrees,
                checks,
              }) => ({
                profile,
                grade,
                split,
                policyConflict,
                citationGap,
                disagrees,
                passes: checks.map((c) => c.grade),
              }),
            ),
          }));
        return {
          ...item,
          approved,
          blocked,
          onHold,
          expectationsApproved: !!inspection.expectation,
          insufficientEvidence: decisions.some((d) => !!d.insufficientEvidence),
          disputes: rows.filter((d) => d.disputed).length,
          gaps: rows.filter((d) => d.citationGap).length,
          waiting:
            !!inspection.live?.problem ||
            !!(inspection.recheck && !inspection.recheck.pin),
          running:
            inspection.live?.problem === "Review in progress" ||
            inspection.recheck?.state === "running",
          comparison: summary(rows),
          original: summary(inspection.live?.original?.comparison.rows ?? []),
        };
      }),
    );
  });
  async function review(
    key: string,
    command?: Command | ExpectationCommand | EditCommand | Retry,
  ) {
    const { capture, inspection: original } = inspect(
      key,
      await latestComparison(),
    );
    const baseScope = original.expectationScope;
    const events = await store.edits(baseScope);
    let active = applyEdits(original, capture, events);
    let inspection = withExpectation(
      await rechecks.attach(active.inspection, key),
      await store.expectation(active.inspection.expectationScope),
    );
    if (command?.action === "edit-expectations") {
      if (
        command.version !== events.length ||
        command.scope !== inspection.expectationScope ||
        command.approved !== !!inspection.expectation
      )
        throw new Invalid("These expectations changed. Reload this test.");
      const event = { at: Date.now(), edit: command.edit };
      active = applyEdits(original, capture, [...events, event]);
      await store.saveEdit(
        baseScope,
        events.length,
        command.scope,
        command.approved,
        event,
      );
      rechecks.start(active.inspection);
      inspection = await rechecks.attach(active.inspection, key);
    }
    if (command?.action === "retry-reverification") {
      if (
        command.scope !== inspection.expectationScope ||
        command.version !== events.length ||
        !inspection.recheck ||
        inspection.recheck.pin ||
        inspection.recheck.state === "running"
      )
        throw new Invalid("This review cannot be retried.");
      rechecks.start(active.inspection, true);
      inspection = withExpectation(
        await rechecks.attach(active.inspection, key),
        await store.expectation(inspection.expectationScope),
      );
    }
    if (capture.parent) await store.capture(capture.parent.episode);
    await store.capture(capture.observation.episode);
    if (active.observation.seal !== capture.observation.seal)
      await store.capture(active.observation.episode);
    if (command?.action === "approve-expectations") {
      if (
        command.version !== events.length ||
        inspection.draft?.disputes.length
      )
        throw new Invalid(
          "Reload the current revision and resolve open disputes before approving.",
        );
      const entry = approveExpectations(
        inspection,
        command.scope,
        command.pin,
        command.acceptChallenges,
      );
      await store.approveExpectation(
        entry,
        baseScope,
        events.length,
        inspection.live?.id,
      );
      inspection = withExpectation(inspection, entry);
    }
    const history = await store.reviewHistory(inspection.scope);
    if (
      command &&
      command.action !== "approve-expectations" &&
      command.action !== "edit-expectations" &&
      command.action !== "retry-reverification"
    ) {
      const entry = intervention(inspection, history, command);
      await store.appendReview(
        inspection.scope,
        history.length,
        entry,
        baseScope,
        events.length,
        inspection.live?.id,
      );
      history.push(entry);
    }
    return currentReview(inspection, history);
  }
  if (directory) registerBaseline(app, directory, review);
  app.get<Route>(base + "/:key", { schema: { params } }, (req) =>
    review(req.params.key),
  );
  app.post<
    Route & { Body: Command | ExpectationCommand | EditCommand | Retry }
  >(base + "/:key", { schema: { params, body } }, (req) =>
    review(req.params.key, req.body),
  );
}
