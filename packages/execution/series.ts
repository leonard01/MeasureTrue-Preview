import { roomControls } from "./workshop.ts";
import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import {
  seriesSchema,
  forecast,
  type SeriesRequest,
} from "../contracts/series.ts";
import { maxMatrixCalls, limits } from "../contracts/matrix.ts";
import { matrixReport, groupQuestions } from "../reporting/matrix.ts";
import {
  planMatrix,
  executeMatrix,
  verifyBatch,
  type Batch,
} from "./matrix.ts";
import type { Tester } from "./index.ts";

const batchPolicy = {
  qualification: "strict-all-required-v1",
  scoring: "last-supported-assessment-v1",
  tools: "none",
} as const;
type Plan = Batch["plan"];
type Source = Plan["source"];
export type Series = {
  id: string;
  started: string;
  status: Batch["status"];
  reason?: string;
  policy: typeof batchPolicy;
  cmd: SeriesRequest;
  plans: Plan[];
  hash: string;
};
export async function planSeries(
  cmd: SeriesRequest,
  load: (id: string) => Promise<Source>,
  tester?: Tester,
): Promise<Series> {
  if (
    !Value.Check(seriesSchema, cmd) ||
    new Set(cmd.tests.map((t) => t.test)).size !== cmd.tests.length
  )
    throw new Invalid(
      "Select each approved test once. Use rounds for repeats.",
    );
  const plans: Plan[] = [];
  let cap = 0;
  for (const pin of cmd.tests) {
    const source = await load(pin.test);
    if (source.meta.replies <= source.meta.excluded.length)
      throw new Invalid("Select tests with at least one scored reply.");
    const { testers, reviewers, mode, seconds, acknowledgeFree } = cmd;
    // Use the existing runner to enforce each source's own network and approval pins.
    const { plan } = planMatrix(
      source,
      {
        ...pin,
        testers,
        reviewers,
        mode,
        seconds,
        acknowledgeFree,
        maxCalls: mode === "live" ? maxMatrixCalls : 0,
      },
      tester,
    );
    plan.cmd.maxCalls =
      mode === "live" ? limits(plan.graphs, source.items.length).max : 0;
    cap += plan.cmd.maxCalls;
    plans.push(plan);
  }
  if (cmd.maxCalls !== cap * cmd.rounds)
    throw new Invalid("Batch call budget changed. Review the plan.");
  return {
    id: "batch-" + randomUUID(),
    started: new Date().toISOString(),
    status: "running",
    cmd,
    plans,
    policy: batchPolicy,
    hash: digest([cmd, plans, batchPolicy]),
  };
}
export function verifySeries(series: Series) {
  if (digest([series.cmd, series.plans, series.policy]) !== series.hash)
    throw new Invalid("Batch plan changed.");
}
export function trialSummary(b: Batch, index: number) {
  const r = matrixReport(b);
  return {
    index,
    id: b.id,
    hash: b.hash,
    status: r.status,
    started: r.started,
    wallMs: b.wallMs,
    pending: b.pending.length,
    calls: r.usage.calls,
    tokens: r.usage.tokens,
    reviews: r.reviews,
    policyQuestions: r.policyQuestions,
    pairs: r.pairs.map((p) => ({
      id: p.graph.id,
      qualified: p.qualified,
      correct: p.post.accuracy.n,
      assessed: p.post.coverage.n,
      falsePass: p.post.falsePass.n,
      falseFail: p.post.falseFail.n,
      failed: p.failed,
      processed: p.processed,
    })),
  };
}
export type TrialSummary = ReturnType<typeof trialSummary>;
export function seriesReport(s: Series, trials: TrialSummary[]) {
  verifySeries(s);
  const tests = s.plans.map((p) => p.source.meta);
  const graphs = s.plans[0].graphs;
  const totals = forecast(
    tests,
    s.plans.map((p) => p.graphs),
    s.cmd.rounds,
  );
  const hashes = s.plans.map((p) => digest(p));
  if (
    trials.length > totals.trials ||
    trials.some(
      (r, i) =>
        r.index !== i ||
        r.hash !== hashes[i % tests.length] ||
        (i < trials.length - 1 && r.status !== "complete"),
    ) ||
    new Set(trials.map((t) => t.id)).size !== trials.length
  )
    throw new Invalid("Inconsistent batch history.");
  const complete = trials.filter((t) => t.status === "complete").length;
  if (s.status === "complete" && complete !== totals.trials)
    throw new Invalid("Missing batch results.");
  const pairs = graphs.map((g, i) => {
    const results = trials.map((t) => t.pairs[i]);
    const clean = results.filter((p) => p.qualified).length;
    return {
      id: g.id,
      clean,
      qualified: s.status === "complete" && clean === totals.trials,
      correct: results.reduce((n, p) => n + p.correct, 0),
      assessed: results.reduce((n, p) => n + p.assessed, 0),
      falsePass: results.reduce((n, p) => n + p.falsePass, 0),
      falseFail: results.reduce((n, p) => n + p.falseFail, 0),
    };
  });
  const questions = trials.flatMap((t) =>
    (t.policyQuestions ?? []).map((q) => ({ ...q, index: t.index })),
  );
  const policyQuestions = groupQuestions(questions);
  return {
    policyQuestions,
    id: s.id,
    started: s.started,
    hash: s.hash,
    status: s.status,
    reason: s.reason,
    cmd: s.cmd,
    tests,
    policy: s.policy,
    totals,
    trials,
    complete,
    pairs,
    calls: trials.reduce((n, t) => n + t.calls, 0),
    reviews: trials.reduce((n, t) => n + t.reviews, 0),
    wallMs: trials.reduce((n, t) => n + t.wallMs, 0),
  };
}
export type SeriesReport = ReturnType<typeof seriesReport>;
type Hooks = Parameters<typeof executeMatrix>[1];
export async function executeSeries(
  s: Series,
  prior: TrialSummary[],
  hooks: {
    tester?: Tester;
    stop: () => boolean;
    save: (index: number, b: Batch) => Promise<void>;
    load: (index: number) => Promise<Batch>;
    start: (
      test: string,
      round: number,
      name: string,
    ) => ReturnType<NonNullable<Hooks["start"]>>;
  },
) {
  const report = seriesReport(s, prior);
  const limit = s.cmd.seconds * 1000;
  if (
    s.status !== "running" ||
    prior.some((t) => t.pending || t.status === "blocked")
  )
    throw new Invalid("Batch cannot safely continue.");
  let elapsed = prior
    .slice(0, report.complete)
    .reduce((n, t) => n + t.wallMs, 0);
  for (let i = report.complete; i < report.totals.trials; i++) {
    const plan = s.plans[i % s.plans.length];
    const round = 1 + Math.floor(i / s.plans.length);
    const b: Batch = prior[i]
      ? await hooks.load(i)
      : {
          id: randomUUID(),
          started: new Date().toISOString(),
          status: "running",
          plan,
          ...(plan.source.meta.workshop
            ? { controls: roomControls(plan.source.items) }
            : {}),
          hash: digest(plan),
          events: [],
          pending: [],
          wallMs: 0,
        };
    verifyBatch(b);
    if (b.hash !== digest(plan) || b.pending.length)
      throw new Invalid("Trial no longer matches the batch.");
    if (hooks.stop() || elapsed + b.wallMs >= limit) {
      s.status = "paused";
      s.reason = hooks.stop()
        ? "Cancelled between trials."
        : "Batch time limit reached.";
      return;
    }
    const begin = performance.now(),
      base = elapsed + b.wallMs;
    const timedOut = () => base + performance.now() - begin >= limit;
    await executeMatrix(b, {
      tester: hooks.tester,
      stop: () => hooks.stop() || timedOut(),
      save: async (snapshot) => {
        // Simulation has no external side effects. Persist it once per trial.
        if (s.cmd.mode === "live" || snapshot.status !== "running")
          await hooks.save(i, snapshot);
      },
      start: (name) => hooks.start(plan.cmd.test, round, name),
    });
    elapsed += b.wallMs;
    if (b.status !== "complete") {
      s.status = b.status;
      s.reason =
        b.status === "paused" && elapsed >= limit
          ? "Batch time limit reached."
          : b.reason;
      return;
    }
  }
  s.status = "complete";
}
