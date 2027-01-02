import { planProfiles, type Snapshot } from "../../packages/execution/plan.ts";
import { executeProfiles } from "../../packages/execution/framework.ts";
import { comparisonReport } from "../../packages/reporting/profiles.ts";
import { originOf } from "../../packages/reporting/verification.ts";
import {
  recordedItems,
  readRecording,
} from "../../packages/veracity/recordings.ts";
import {
  needsProvider,
  incompatible,
  type Selection,
} from "../../packages/contracts/profiles.ts";
import { randomUUID } from "node:crypto";
import { activityTracker } from "./activity.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import { samples } from "../../packages/oracle/pack.ts";
import type { openStore } from "../../packages/persistence/index.ts";
import {
  freezeExamples,
  pin,
  pilotIds,
  instructions,
  validate,
  type Run,
  type Observation,
  type RunRequest,
  type Tester,
} from "../../packages/execution/index.ts";
import { report } from "../../packages/execution/score.ts";
import {
  evidenceVersion,
  verifyDigest,
} from "../../packages/oracle/evidence.ts";

type Store = Awaited<ReturnType<typeof openStore>>;
const pilot = samples.filter((s) => pilotIds.includes(s.id));

export function executionService(
  store: Store,
  tester?: Tester,
  activity = activityTracker(),
) {
  let comparison: string | undefined;
  let active: string | undefined;
  let job: Promise<void> | undefined;
  const live = tester?.tools === "none";
  async function catalog() {
    const tests = await Promise.all(
      pilot.map(async (source) => {
        const state = await store.read(source);
        let ready = false,
          checks = 0;
        try {
          checks = freezeExamples(source, state).reduce(
            (n, e) => n + e.input.criteria.length,
            0,
          );
          ready = true;
        } catch (error) {
          if (!(error instanceof Invalid)) throw error;
        }
        return {
          pin: pin(source, state),
          title: source.title,
          replies: source.replies.length,
          ready,
          checks,
        };
      }),
    );
    return { tests, live, active, history: await store.listRuns() };
  }
  async function get(id: string) {
    const frozen = await store.readRun(id);
    if (frozen.evidenceVersion)
      for (const e of frozen.examples) verifyDigest(e.input, e.inputHash);
    return {
      ...report(frozen, active === id),
      classifications: await store.classifications(id),
      review: frozen.reviewId
        ? await store.readReview(frozen.reviewId)
        : undefined,
    };
  }
  // Preserve the original API and report shape while executing the same stages.
  async function execute(run: Run) {
    activity.clear("runs");
    const track = run.mode === "live";
    if (track)
      for (const e of run.examples)
        activity.add("runs", e.pin.id, "TP1 · " + e.name);
    const items = run.examples.map((e, i) => ({ ...e, key: String(i) }));
    const plan = planProfiles(
      {
        mode: track ? "live" : "offline",
        suite: "approved",
        testers: run.profiles.map((p) => (p === "TP1" ? "TP1a" : "TP0")),
        reviewers: ["none"],
        targets: [...new Map(items.map((e) => [e.pin.id, e.pin])).values()],
      },
      items,
    );
    const result = await executeProfiles(
      { id: run.id, started: run.started, plan, events: [] },
      {
        tester,
        start: track
          ? (t) => {
              const e = items[t.index];
              return t.stage === "assess"
                ? activity.start("runs", e.pin.id, "TP1 · " + e.name)
                : () => {};
            }
          : undefined,
        checkpoint: async (_, o) => {
          const {
            calls,
            queueMs,
            elapsedMs,
            attempt,
            model,
            input,
            output,
            tokens,
          } = o.metric;
          const row: Observation = {
            index: o.index,
            profile: o.stage === "decision" ? "TP0" : "TP1",
            calls,
            queueMs,
            elapsedMs,
            attempt,
            model,
            usage:
              input !== undefined && output !== undefined && tokens !== null
                ? { input, output, total: tokens }
                : undefined,
            warnings: o.warnings,
            raw: o.answer,
            findings: {},
            failure: o.failure,
          };
          if (row.profile === "TP0")
            row.findings = o.answer as Observation["findings"];
          else if (!o.failure)
            Object.assign(row, validate(items[o.index].input, o.answer));
          run.observations.push(row);
          await store.saveRun(run);
        },
      },
    );
    run.finished = result.finished;
    run.error = result.error;
    run.elapsedMs = result.elapsedMs;
    await store.saveRun(run);
  }
  async function comparisons() {
    const { tests, live } = await catalog();
    return {
      tests,
      live,
      active: comparison,
      busy: !!(comparison || active),
      history: await store.listComparisons(),
    };
  }
  async function getComparison(id: string) {
    return comparisonReport(await store.readComparison(id), comparison === id);
  }
  async function startComparison(cmd: Selection) {
    if (active || comparison || matrixActive)
      throw new Invalid("A profile run is already active.");
    const problem = incompatible(cmd);
    if (problem) throw new Invalid(problem);
    if (
      needsProvider(cmd) &&
      (!live || (cmd.testers.includes("TP1bFacts") && !tester?.extract))
    )
      throw new Invalid("Connect a compatible tool-free provider first.");
    const id = randomUUID();
    comparison = id;
    try {
      const items = cmd.suite === "approved" ? [] : recordedItems(cmd.suite);
      for (const target of cmd.targets) {
        const source = pilot.find((s) => s.id === target.id);
        if (!source) throw new Invalid("Unknown test.");
        const state = await store.read(source);
        items.push(
          ...freezeExamples(source, state).map((e, i) => ({
            ...e,
            key: target.id + " · " + e.name + " (" + (i + 1) + ")",
            referenceSource: originOf(state.reviews[i + 1]),
          })),
        );
      }
      const plan = planProfiles(cmd, items);
      const run: Snapshot = {
        id,
        plan,
        started: new Date().toISOString(),
        events: [],
      };
      await store.startRun(run);
      activity.clear("runs");
      job = executeProfiles(run, {
        tester,
        record: readRecording,
        start: (t) => {
          const e = items[t.index],
            label = [e.key, t.tp, t.stage, t.criterion]
              .filter(Boolean)
              .join(" · ");
          activity.add("runs", e.pin.id, label);
          return activity.start("runs", e.pin.id, label);
        },
        checkpoint: async (current) => {
          if (cmd.mode === "live") await store.saveRun(current);
        },
      })
        .then(() => store.saveRun(run))
        .catch(() =>
          console.error("Comparison interrupted. Check the last saved stage."),
        )
        .finally(() => {
          activity.finish("runs");
          comparison = undefined;
        });
      return id;
    } catch (error) {
      comparison = undefined;
      throw error;
    }
  }
  async function start(cmd: RunRequest, reviewId?: string) {
    if (active || comparison || matrixActive)
      throw new Invalid("A profile run is already active.");
    const id = randomUUID();
    active = id;
    try {
      const mode = !cmd.profiles.includes("TP1")
        ? "deterministic"
        : cmd.mode === "offline"
          ? "simulation"
          : "live";
      if (mode === "live" && !live)
        throw new Invalid("Connect a tool-free tester first.");
      if (new Set(cmd.targets.map((p) => p.id)).size !== cmd.targets.length)
        throw new Invalid("Duplicate test.");
      const examples = [];
      for (const target of cmd.targets) {
        const s = pilot.find((s) => s.id === target.id);
        if (!s) throw new Invalid("Unknown test.");
        const state = await store.read(s);
        if (
          target.pack !== pin(s, state).pack ||
          state.revision !== target.revision ||
          state.version !== target.version
        )
          throw new Invalid("Approval changed. Refresh the selection.");
        if (mode === "simulation" && !["T04", "T05"].includes(s.id))
          throw new Invalid("Simulation supports only T04 and T05.");
        examples.push(...freezeExamples(s, state));
      }
      if (reviewId) {
        const review = await store.readReview(reviewId);
        if (
          !review.matched ||
          review.evidenceVersion !== evidenceVersion ||
          cmd.targets.length !== 1 ||
          JSON.stringify(review.pin) !== JSON.stringify(examples[0].pin) ||
          JSON.stringify(review.inputHashes) !==
            JSON.stringify(examples.map((e) => e.inputHash))
        )
          throw new Invalid("Evidence review does not cover these inputs.");
      }
      const run: Run = {
        evidenceVersion,
        reviewId,
        id,
        mode,
        profiles: cmd.profiles,
        examples,
        observations: [],
        instructions,
        started: new Date().toISOString(),
        versions: {
          TP0: "decision-v1",
          TP1: mode === "simulation" ? "simulation-v1" : "independent-v2",
          review: "RP0",
          score: "obligations-v1",
        },
      };
      await store.startRun(run);
      job = execute(run)
        .catch(() =>
          console.error("Execution stopped. Check the last saved observation."),
        )
        .finally(() => {
          activity.finish("runs");
          active = undefined;
        });
      return id;
    } catch (error) {
      active = undefined;
      throw error;
    }
  }
  let matrixActive = false;
  function claimMatrix(value: boolean) {
    if (value && (active || comparison || matrixActive))
      throw new Invalid("A profile run is already active.");
    matrixActive = value;
  }
  return {
    claimMatrix,
    catalog,
    start,
    get,
    comparisons,
    startComparison,
    getComparison,
    wait: () => job,
  };
}
export type Catalog = Awaited<
  ReturnType<ReturnType<typeof executionService>["catalog"]>
>;
export type SavedReport = Awaited<
  ReturnType<ReturnType<typeof executionService>["get"]>
>;
export type ComparisonCatalog = Awaited<
  ReturnType<ReturnType<typeof executionService>["comparisons"]>
>;
