import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import { digest } from "../../packages/core/digest.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import { testerInput, validate } from "../../packages/execution/index.ts";
import { matrixSchema, limits } from "./profiles.mjs";
import { networks, prompts } from "./network.mjs";
import { illustrate, simulatedWork } from "./simulation.mjs";
async function runPhase(tasks, perform, stopped) {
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
export function planMatrix(source, cmd, tester) {
  if (
    !Value.Check(matrixSchema, cmd) ||
    cmd.test !== source.meta.test ||
    cmd.scope !== source.meta.scope
  )
    throw new Invalid("Approval or evidence changed. Refresh the selection.");
  const simulation = cmd.mode === "simulation";
  if (simulation && !source.meta.sample)
    throw new Invalid("Simulation requires a supported teaching example.");
  if (
    !simulation &&
    (!tester ||
      tester.tools !== "none" ||
      !tester.revision ||
      !cmd.acknowledgeFree)
  )
    throw new Invalid(
      "Live comparisons require a versioned tool-free adapter and confirmation of a no-charge account.",
    );
  const model = simulation ? "day30-illustration-1" : tester.revision;
  const configuration = networks(cmd.mode, model);
  if (configuration.version !== cmd.network)
    throw new Invalid("Network changed. Refresh the plan.");
  const graphs = configuration.graphs.filter(
    (g) => cmd.testers.includes(g.tp) && cmd.reviewers.includes(g.rp),
  );
  const max = limits(graphs, source.items.length).max;
  if ((simulation ? 0 : max) > cmd.maxCalls)
    throw new Invalid("Insufficient call budget for the selected networks.");
  const plan = structuredClone({ source, cmd, graphs, model });
  return {
    id: randomUUID(),
    plan,
    started: new Date().toISOString(),
    hash: digest(plan),
    status: "running",
    events: [],
    pending: [],
    wallMs: 0,
  };
}
export function verifyBatch(b) {
  if (digest(b.plan) !== b.hash)
    throw new Invalid("Network or evidence changed.");
  const seen = new Set();
  for (const { seal, ...o } of b.events) {
    if (
      seen.has(o.id) ||
      seal !== digest([b.hash, o]) ||
      o.inputs.some((k) => !seen.has(k))
    )
      throw new Invalid("Stage history changed.");
    seen.add(o.id);
  }
}
export function stageId(g, i, role) {
  return [g.tp, i, role].join("/");
}
function disputed(e, events) {
  return e.input.criteria
    .filter((c) =>
      events.some(
        (r) => r.findings[c.id]?.grade !== events[0].findings[c.id]?.grade,
      ),
    )
    .map((c) => c.id);
}
export function history(g, i, events) {
  const get = (role) => events.find((o) => o.id === stageId(g, i, role));
  const testing = g.testing.map(get).filter((o) => !!o);
  const before = get("resolve") ?? get("internal") ?? get("first");
  return { testing, before, review: get(g.review) };
}
export async function executeMatrix(b, hooks) {
  verifyBatch(b);
  if (b.pending.length || b.status === "complete" || b.status === "blocked")
    throw new Invalid("This comparison cannot be resumed.");
  const { source, cmd, graphs, model } = b.plan;
  const sim = cmd.mode === "simulation";
  if (
    !sim &&
    (hooks.tester?.tools !== "none" || hooks.tester.revision !== model)
  )
    throw new Invalid("Tester version changed.");
  const start = performance.now(),
    previous = b.wallMs;
  const used = () => previous + performance.now() - start;
  b.status = "running";
  delete b.reason;
  let blocked = "",
    pause = "",
    halt = false;
  const stop = () => halt || hooks.stop() || used() >= cmd.seconds * 1000;
  let writes = Promise.resolve();
  function checkpoint() {
    b.wallMs = used();
    const copy = structuredClone(b);
    writes = writes.then(() => hooks.save(copy));
    return writes;
  }
  async function perform(g, i, role, parents) {
    const id = stageId(g, i, role);
    if (stop() || b.events.some((o) => o.id === id)) return;
    const item = source.items[i];
    const input = testerInput(item);
    const disputes = disputed(item, parents);
    const upstream = parents.map((o) => o.findings);
    const review = role === g.review;
    const prior = review ? [upstream.at(-1)] : upstream;
    input.instructions += " " + prompts[role];
    // Only same-reply findings cross an internal or review edge. No source IDs or labels.
    if (parents.length)
      Object.assign(input, {
        prior: structuredClone(prior),
        disputed: disputes,
      });
    const hash = digest(input);
    if (
      !sim &&
      b.events.reduce((n, e) => n + e.work.calls, 0) + b.pending.length >=
        cmd.maxCalls
    ) {
      blocked = "Call budget exhausted.";
      halt = true;
      return;
    }
    b.pending.push(id);
    if (!sim) await checkpoint();
    if (stop()) {
      b.pending = b.pending.filter((k) => k !== id);
      return;
    }
    const done = hooks.start?.(id);
    const began = performance.now();
    const startMs = previous + began - start;
    let result;
    try {
      result = sim
        ? {
            answer: illustrate(role, input, prior, disputes),
            model,
            attempt: id,
            queueMs: 0,
            dispatched: 0,
          }
        : await hooks.tester.assess(input);
    } catch {
      result = {
        failure: "Unknown delivery. Check the provider ledger.",
        unknownOutcome: true,
        model,
        attempt: "",
        queueMs: 0,
      };
    }
    // A provider preparation failure is neither a verdict nor a model call.
    // Only a confirmed zero can be retried without risking duplicate work.
    if (
      !sim &&
      result.dispatched === 0 &&
      !result.unknownOutcome &&
      result.model === model
    ) {
      halt = true;
      pause =
        "The adapter could not dispatch a request. Check connectivity and resume when ready.";
      (b.undispatched ??= []).push({
        stage: id,
        attempt: result.attempt,
        elapsedMs: performance.now() - began,
      });
      b.pending = b.pending.filter((k) => k !== id);
      done?.(false);
      await checkpoint();
      return;
    }
    const check = validate(item.input, result.answer);
    const failure =
      result.failure ??
      (result.model !== model
        ? "Unexpected provider revision."
        : check.failure);
    const unknown =
      result.unknownOutcome ||
      result.model !== model ||
      (!sim && (result.dispatched ?? 1) > 1);
    if (unknown) {
      blocked =
        "Unknown delivery or provider change. Check the ledger before a new attempt.";
      halt = true;
    }
    const work = {
      id,
      stage: role,
      humanReviews: 0,
      calls: result.dispatched ?? 1,
      queueMs: result.queueMs,
      tokens: result.usage?.total ?? null,
      elapsedMs: performance.now() - began,
      cost: null,
      ...(sim ? simulatedWork(role, i) : {}),
    };
    const data = {
      id,
      ...(!sim ? { startMs } : {}),
      index: i,
      role,
      tp: g.tp,
      inputs: parents.map((o) => o.id),
      hash,
      work,
      findings: failure ? {} : check.findings,
      warnings: check.warnings,
      failure,
      ...(result.timedOut &&
      result.unknownOutcome &&
      result.dispatched === 0 &&
      result.model === model &&
      result.failure
        ? { timedOut: true }
        : {}),
      raw: result.answer,
      attempt: result.attempt,
      model: result.model,
    };
    b.events.push({ ...data, seal: digest([b.hash, data]) });
    b.pending = b.pending.filter((k) => k !== id);
    done?.(!failure);
    await checkpoint();
  }
  // Freeze each TP history once. Neither downstream reviewer can alter it or see its peer.
  const groups = Array.from(new Map(graphs.map((g) => [g.tp, g])).values());
  for (const g of groups) {
    await runPhase(
      source.items.map((_, i) => i),
      async (i) => {
        for (const role of g.testing) {
          const { testing } = history(g, i, b.events);
          if (
            role === "resolve" &&
            !disputed(source.items[i], testing).length &&
            testing.every((t) => !t.failure)
          )
            continue;
          await perform(
            g,
            i,
            role,
            role === "first" || role === "second" ? [] : testing,
          );
        }
      },
      stop,
    );
    for (const pair of graphs.filter((n) => n.tp === g.tp)) {
      await runPhase(
        source.items.map((_, i) => i),
        async (i) => {
          const { testing } = history(pair, i, b.events);
          await perform(pair, i, pair.review, testing);
        },
        stop,
      );
    }
  }
  const complete = graphs.every((g) =>
    source.items.every((_, i) => history(g, i, b.events).review),
  );
  b.status = blocked ? "blocked" : complete ? "complete" : "paused";
  b.reason =
    blocked ||
    pause ||
    (complete
      ? undefined
      : hooks.stop()
        ? "Cancelled after dispatched work settled."
        : "Time limit reached.");
  if (complete) b.finished = new Date().toISOString();
  await checkpoint();
  verifyBatch(b);
  return b;
}
