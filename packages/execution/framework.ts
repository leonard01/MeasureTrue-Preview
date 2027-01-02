import { digest } from "../core/digest.ts";
import { needsProvider, type TP } from "../contracts/profiles.ts";
import {
  deterministic,
  simulate,
  testerInput,
  validate,
  type Tester,
  type TesterInput,
} from "./index.ts";
import {
  verifySnapshot,
  testingStage,
  task,
  type Event,
  type Task,
  type Snapshot,
  type Item,
} from "./plan.ts";
import { reviewInput, resolve, certain } from "./rp1.ts";
import { blindInput, adjudicate } from "./rp1b.ts";
import { factBinder } from "./rp1c.ts";
import {
  proseInput,
  checkClaims,
  establish,
  factsInput,
} from "../veracity/facts-first.ts";
import { payload, gradeArm } from "../veracity/independence.ts";
import type { readRecording } from "../veracity/recordings.ts";

export type Request =
  | (TesterInput & { policyFacts: TesterInput["policyFacts"] })
  | ReturnType<typeof reviewInput>
  | ReturnType<typeof proseInput>;
type Hooks = {
  tester?: Tester;
  record?: typeof readRecording;
  checkpoint?: (run: Snapshot, event: Event) => Promise<void>;
  start?: (task: Task) => (ok: boolean) => void;
};
const duration = (start: number) =>
  Math.round((performance.now() - start) * 1000) / 1000;
const probe = (e: Item) => ({
  sourceId:
    e.pin.id === "T08" ? "local-return-cutoff" : "unknown-delivery-weekday",
  checks: { decision: e.check },
  evidence: e.input,
});
const unknown = "Unknown outcome. Check the provider ledger before retrying.";
export function conflict(before: string, after: string) {
  return certain(before) && certain(after) && before !== after;
}
// Both comparison protocols use the same bounded headless scheduler.
export async function runPhase<T>(
  tasks: T[],
  perform: (task: T) => Promise<void>,
  stopped: () => boolean,
) {
  let next = 0,
    failed = false;
  async function worker() {
    try {
      while (!failed && !stopped() && next < tasks.length)
        await perform(tasks[next++]);
    } catch (error) {
      failed = true;
      throw error;
    }
  }
  const result = await Promise.allSettled([worker(), worker()]);
  const error = result.find((r) => r.status === "rejected");
  if (error) throw error.reason;
}
// Only this scheduler owns fan-out. Shared work is keyed by reply, stage,
// and (only where the input depends on it) tester and obligation.
export async function executeProfiles(run: Snapshot, hooks: Hooks = {}) {
  verifySnapshot(run);
  if (run.events.length || run.finished)
    throw Error("Start a new run for each attempt.");
  const { items, selection: s } = run.plan;
  const { testers, reviewers } = s;
  const archive = s.mode === "recorded";
  if (archive && !hooks.record) throw Error("Missing recordings");
  if (
    needsProvider(s) &&
    (hooks.tester?.tools !== "none" ||
      (testers.includes("TP1bFacts") && !hooks.tester.extract))
  )
    throw Error("Missing tool-free provider");
  const started = performance.now(),
    events = new Map<string, Event>();
  const usesA = reviewers.some((k) => ["RP1a", "RP1b", "RP1c"].includes(k));
  const useFacts =
    testers.includes("TP1bFacts") ||
    reviewers.includes("RP1c") ||
    reviewers.includes("RP1d");
  const bind = factBinder(establish);
  const frozen = items.map((e) => {
    if (!useFacts) return;
    const source = factsInput(e.input);
    return {
      snapshot: establish(e.pin.id, source),
      apply: bind(e.pin.id, { ...source, policyFacts: source.policyFacts }),
    };
  });
  const lookup = (t: Task) => events.get(t.key);
  const testerEvent = (i: number, tp: TP) => lookup(task(i, testingStage[tp]));
  function request(t: Task): Request {
    const { index: i, stage, tp, criterion } = t,
      e = items[i];
    switch (stage) {
      case "prose":
        return proseInput(e.input.reply);
      case "extract":
        return payload(e.input, "Extract");
      case "audit":
        return payload(e.input, "Reviewed", lookup(task(i, "extract"))!.answer);
      case "review":
        return reviewInput(e.input, testerEvent(i, tp!)!.grades);
      case "full":
      case "facts":
      case "blind": {
        const blind = blindInput(reviewInput(e.input, {}), criterion!);
        return stage === "blind" ? blind : frozen[i]!.apply(blind).payload;
      }
      default:
        return {
          ...testerInput(e),
          policyFacts: structuredClone(e.input.policyFacts),
        };
    }
  }
  function grade(o: Event, input: Request) {
    const e = items[o.index],
      raw = o.answer;
    if (o.stage === "decision") {
      if (archive) o.grades = gradeArm(probe(e), "Repair", null);
      else {
        const f = deterministic(e.input, e.check, e.expected);
        o.answer = f;
        if (f.decision) {
          o.grades.decision = f.decision.grade;
          o.reasons.decision = f.decision.reason;
        } else o.warnings.push("Decision unavailable.");
      }
    } else if (o.stage === "assess") {
      const result = validate(e.input, raw);
      o.decision = result.decision;
      o.failure = result.failure;
      o.warnings = result.warnings;
      for (const [id, f] of Object.entries(result.findings)) {
        o.grades[id] =
          id === "decision" &&
          result.warnings.some((w) => w.includes("contradicts"))
            ? "OPEN"
            : f.grade;
        o.reasons[id] = f.reason;
      }
    } else if (o.stage === "extract" || o.stage === "audit") {
      o.grades = gradeArm(
        probe(e),
        o.stage === "extract" ? "Extract" : "Reviewed",
        raw,
      );
    } else if (o.stage === "prose") {
      o.grades = checkClaims(frozen[o.index]!.snapshot, e.input.reply, raw);
    } else if ("criteria" in input) {
      const findings =
        "verdict" in input ? resolve(input, raw) : adjudicate(input, raw);
      for (const [id, f] of Object.entries(findings)) {
        o.grades[id] = f.after;
        o.reasons[id] = f.reason;
      }
    }
  }
  let halted = false,
    saving = Promise.resolve();
  async function perform(t: Task) {
    const e = items[t.index],
      start = performance.now();
    const input = request(t);
    const o: Event = {
      ...t,
      metric: { calls: 0, elapsedMs: 0, tokens: 0, queueMs: 0 },
      requestHash: digest(input),
      grades: {},
      warnings: [],
      reasons: {},
      seal: "",
    };
    if (["facts", "full", "prose"].includes(t.stage))
      o.factHash = frozen[t.index]!.snapshot.hash;
    const done = hooks.start?.(t);
    try {
      if (archive) {
        Object.assign(o, hooks.record!(e.key, t, input));
        o.recorded = true;
      } else if (t.stage !== "decision") {
        if (s.mode === "offline") o.answer = simulate(e.input);
        else {
          o.metric.calls = 1;
          o.metric.tokens = null;
          try {
            const result = await ("text" in input
              ? hooks.tester!.extract!(structuredClone(input))
              : hooks.tester!.assess(structuredClone(input)));
            const {
              attempt,
              model,
              usage,
              queueMs,
              dispatched,
              unknownOutcome,
            } = result;
            Object.assign(o.metric, {
              attempt,
              model,
              queueMs,
              calls: dispatched ?? 1,
              tokens: usage?.total ?? null,
              input: usage?.input,
              output: usage?.output,
            });
            o.answer = structuredClone(result.answer);
            if (unknownOutcome) {
              o.failure = unknown;
              halted = o.unknown = true;
            } else if (result.failure || o.metric.calls !== 1)
              o.failure = "Tester did not return one complete response.";
          } catch {
            halted = o.unknown = true;
            o.failure = unknown;
          }
        }
      }
      if (!o.failure) grade(o, input);
    } catch {
      halted = true;
      o.failure = archive
        ? "Missing or incompatible recorded evidence."
        : "Stage could not be evaluated.";
    }
    if (!o.recorded) o.metric.elapsedMs = duration(start);
    const { seal, ...event } = o;
    o.seal = digest([run.plan.hash, event]);
    saving = saving.then(async () => {
      events.set(t.key, o);
      run.events.push(o);
      await hooks.checkpoint?.(run, o);
    });
    await saving;
    done?.(!o.failure);
  }
  async function phase(tasks: Task[]) {
    try {
      await runPhase(tasks, perform, () => halted);
    } catch {
      halted = true;
      run.error = "Execution interrupted.";
    }
  }
  const each = (fn: (i: number) => Task[]) => items.flatMap((_, i) => fn(i));
  if (testers.includes("TP0")) await phase(each((i) => [task(i, "decision")]));
  await phase(
    each((i) => [
      ...(testers.includes("TP1a") ? [task(i, "assess")] : []),
      ...(testers.includes("TP1bExtract") || testers.includes("TP2")
        ? [task(i, "extract")]
        : []),
      ...(testers.includes("TP1bFacts") ? [task(i, "prose")] : []),
      ...(reviewers.includes("RP1d")
        ? items[i].input.criteria.map((c) => task(i, "full", undefined, c.id))
        : []),
    ]),
  );
  if (testers.includes("TP2"))
    await phase(
      each((i) =>
        lookup(task(i, "extract"))?.failure ? [] : [task(i, "audit")],
      ),
    );
  if (usesA) {
    await phase(
      each((i) =>
        testers.flatMap((tp) => {
          const prior = testerEvent(i, tp);
          return prior && !prior.failure ? [task(i, "review", tp)] : [];
        }),
      ),
    );
    await phase(
      each((i) =>
        testers.flatMap((tp) =>
          items[i].input.criteria.flatMap(({ id }) => {
            const a = lookup(task(i, "review", tp));
            if (
              !a ||
              a.failure ||
              !conflict(testerEvent(i, tp)!.grades[id], a.grades[id])
            )
              return [];
            // The recorded protocol excluded this question before routing.
            if (items[i].excludedConflicts?.includes(id)) return [];
            return [
              ...(reviewers.includes("RP1b") ? [task(i, "blind", tp, id)] : []),
              ...(reviewers.includes("RP1c") ? [task(i, "facts", tp, id)] : []),
            ];
          }),
        ),
      ),
    );
  }
  if (halted || run.events.some((o) => o.failure))
    run.error = "One or more assessments did not finish successfully.";
  run.finished = new Date().toISOString();
  run.elapsedMs = duration(started);
  run.seal = digest([
    run.plan.hash,
    run.events.map((e) => e.seal),
    run.finished,
    run.elapsedMs,
    run.error,
  ]);
  verifySnapshot(run);
  return run;
}
