import { digest } from "../../packages/core/digest.ts";
import type { Tester } from "../../packages/execution/index.ts";
import type { Inspection } from "../../packages/oracle/inventory-review.ts";
import type { observationStore } from "../../packages/persistence/observations.ts";
import type { activityTracker } from "./activity.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import {
  freshRecheck,
  matchesPlan,
  recheckPlan,
  runRecheck,
  type RecheckPlan,
  type RecheckRun,
} from "../../packages/oracle/reverify.ts";
import {
  reviewResults,
  type CheckState,
} from "../../packages/reporting/reverification.ts";

export function inventoryReverification(
  store: Awaited<ReturnType<typeof observationStore>>,
  activity: ReturnType<typeof activityTracker>,
  tester?: Tester,
) {
  const plans = new Map<string, RecheckPlan>();
  const active = new Set<string>();
  const failures = new Set<string>();
  const send = tester?.tools === "none" ? tester.extract : undefined;
  const model = tester?.revision;
  let tail = Promise.resolve();
  let closing = false;
  function planFor(i: Inspection) {
    const key = i.expectationScope;
    const saved = plans.get(key);
    if (saved) return saved;
    const plan = recheckPlan(i.plan.test, i.draft!.events);
    if (plan.scope !== key) throw new Invalid("Stale expectation revision.");
    plans.set(key, plan);
    if (plans.size > 5) plans.delete(plans.keys().next().value!);
    return plan;
  }
  function start(i: Inspection, requested = false) {
    const draft = i.draft!;
    if ((!draft.fullReview && !draft.manual.length) || draft.disputes.length) {
      if (requested)
        throw new Invalid("Resolve open disputes before requesting a review.");
      return;
    }
    if (!send || !model || closing) {
      if (requested)
        throw new Invalid("Connect a tool-free Oracle reviewer and retry.");
      return;
    }
    const scope = i.expectationScope;
    if (active.has(scope)) return;
    const plan = planFor(i);
    const current = async () =>
      !closing && (await store.edits(draft.base)).length === draft.version;
    active.add(scope);
    failures.delete(scope);
    const title = i.plan.test + " · revision " + draft.version;
    const name = "Reverify expectations and executions";
    activity.add("inventory", title, name);
    const work = async () => {
      const finish = activity.start("inventory", title, name);
      let ok = false;
      try {
        if (!(await current())) return;
        const prior = await store.rechecks.latest(scope);
        if (prior?.finished && !prior.failure && matchesPlan(prior, plan)) {
          ok = true;
          return;
        }
        const run = freshRecheck(plan, model);
        if (
          prior &&
          prior.model === model &&
          prior.protocol === plan.protocol
        ) {
          const valid = prior.calls.filter(
            (c) => c.result && !c.error && !c.unknown,
          );
          if (matchesPlan({ ...run, calls: valid }, plan)) run.calls = valid;
        }
        await store.rechecks.save(run);
        await runRecheck(plan, run, send, store.rechecks.save, current);
        ok = !run.failure;
      } catch {
        failures.add(scope);
      } finally {
        active.delete(scope);
        finish(ok);
      }
    };
    tail = tail.then(work, work);
  }
  async function attach(i: Inspection, key: string): Promise<Inspection> {
    const draft = i.draft!;
    if (!draft.fullReview && !draft.manual.length) return i;
    const scope = i.expectationScope;
    if (draft.disputes.length) return i;
    const plan = planFor(i);
    if (plan.seals[key] !== i.seal)
      throw new Invalid("Execution evidence changed.");
    let run: RecheckRun | undefined = await store.rechecks.latest(scope);
    let state: CheckState = "interrupted",
      problem = run?.failure;
    if (run && !run.failure && !matchesPlan(run, plan)) {
      run = undefined;
      problem = "The saved evaluation no longer matches this revision.";
    }
    if (failures.has(scope)) {
      state = "failed";
      problem = "Unable to finish the review.";
    } else if (active.has(scope)) state = "running";
    else if (run?.finished && !run.failure) state = "complete";
    else if (!send || !model) state = "offline";
    else if (run?.failure) state = "failed";
    else if (!run && draft.fullReview) state = "ready";
    const recheck = reviewResults(i, key, plan, run, state, problem);
    return {
      ...i,
      recheck,
      scope: recheck.pin ? digest([i.scope, recheck.pin]) : i.scope,
    };
  }
  return {
    start,
    attach,
    wait: async () => {
      closing = true;
      await tail;
    },
  };
}
