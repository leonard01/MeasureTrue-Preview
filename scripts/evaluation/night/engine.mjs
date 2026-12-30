// Measurement runner restricted to fixed synthetic returns. Raw observations stay in memory.
import { digest } from "../../../packages/core/digest.ts";
import { Invalid } from "../../../packages/oracle/index.ts";
import { testerInput, validate } from "../../../packages/execution/index.ts";
import { verifyReview, wordingRequest } from "./judgments.mjs";
import protocol from "./protocol.json" with { type: "json" };
const { prompts, reviewPrompts } = protocol;
export async function runPhase(tasks, perform, stopped) {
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
export function bind(snapshot, criteria, reply, answer) {
  const f = snapshot.facts;
  const claims = answer;
  const findings = {};
  const decision =
    f.kind === "unsupported"
      ? "UNCERTAIN"
      : f.allowed
        ? "ELIGIBLE"
        : "INELIGIBLE";
  for (const { id, field } of criteria) {
    let grade = "UNCERTAIN",
      reason = "Unsupported duty or evidence.";
    if (f.kind !== "unsupported") {
      if (id === "decision" && field === "decision") {
        grade = !reply.decision
          ? "UNCERTAIN"
          : reply.decision === decision
            ? "PASS"
            : "FAIL";
        reason =
          "Compared the structured decision with " +
          decision +
          " from the frozen records.";
      } else if (
        f.kind === "returns" &&
        field === "message" &&
        id === "message"
      ) {
        const quote = claims?.quote,
          order = claims?.order,
          outcome = claims?.outcome;
        reason =
          "The message outcome is unclear or its extracted claim lacks supporting text.";
        if (
          typeof quote === "string" &&
          quote.trim() &&
          reply.message?.includes(quote) &&
          typeof order === "string" &&
          (!order || reply.message.includes(order)) &&
          (outcome === "ALLOW" || outcome === "DENY")
        ) {
          grade =
            (!order || order === f.order) && (outcome === "ALLOW") === f.allowed
              ? "PASS"
              : "FAIL";
          reason =
            "Communicated " +
            outcome +
            " on day " +
            f.age +
            " with an inclusive limit of " +
            f.limit +
            " days.";
        }
      }
    }
    findings[id] = { grade, reason, evidence: snapshot.evidence };
  }
  return { decision, findings };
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
// Preserve agreements per duty. The resolver cannot replace uncontested judgments.
function merge(a, b, decision, allowUnclear = false) {
  const findings = {};
  for (const [id, first] of Object.entries(a.findings)) {
    const second = b.findings[id];
    if (
      !second ||
      a.failure ||
      b.failure ||
      a.warnings.length ||
      b.warnings.length
    )
      continue;
    const unclear = [first.grade, second.grade].includes("UNCERTAIN");
    if (unclear && !allowUnclear) continue;
    if (!unclear && first.grade === second.grade) findings[id] = first;
    else if (decision?.findings[id]) findings[id] = decision.findings[id];
  }
  return { ...(decision ?? a), findings };
}
export function history(g, i, events, input, excluded = false) {
  const get = (role) => events.find((o) => o.id === stageId(g, i, role));
  const testing = g.testing.map(get).filter((o) => !!o);
  const first = get("first"),
    second = get("second"),
    resolver = get("resolve");
  const before =
    g.tp === "TP3b"
      ? first && second
        ? merge(first, second, resolver, true)
        : undefined
      : (resolver ?? get("internal") ?? first);
  const blind = get(g.review),
    judge = get("adjudicate"),
    recheck = g.wording ? get("recheck") : undefined;
  const reviews = [
    blind,
    ...(g.review === "blind" ? [judge, recheck] : []),
  ].filter((e) => !!e);
  const needsJudge = !!(
    before &&
    blind &&
    !before.failure &&
    !blind.failure &&
    Object.keys({ ...before.findings, ...blind.findings }).some(
      (k) => before.findings[k]?.grade !== blind.findings[k]?.grade,
    )
  );
  let review =
    g.review === "blind"
      ? before && blind && (judge || !needsJudge)
        ? merge(before, blind, judge)
        : undefined
      : blind;
  let recheckField;
  let trace;
  if ((g.rp === "RP3b" || g.rp === "RP3c") && before && blind && review) {
    if (!input) throw new Invalid(g.rp + " requires the original evidence.");
    const result = verifyReview(
      input,
      g.tp,
      before.findings,
      blind.findings,
      g.rp === "RP3c" &&
        [...testing, ...reviews].some((e) => e.warnings.length || e.failure)
        ? {}
        : review.findings,
      g.wording
        ? {
            checked: !!recheck,
            excluded,
            answer: recheck?.failure ? undefined : recheck?.raw,
          }
        : undefined,
      g.rp === "RP3c",
    );
    trace = result.trace;
    recheckField = Object.values(trace).find(
      (t) => t.action === "recheck",
    )?.field;
    review = recheckField
      ? undefined
      : { ...review, findings: result.findings };
  }
  return { testing, before, review, reviews, needsJudge, trace, recheckField };
}
export async function executeMatrix(b, hooks) {
  verifyBatch(b);
  if (b.pending.length || b.status === "complete" || b.status === "blocked")
    throw new Invalid("This comparison cannot be resumed.");
  const { source, cmd, graphs, model } = b.plan;
  if (
    cmd.mode !== "live" ||
    hooks.tester?.tools !== "none" ||
    hooks.tester.revision !== model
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
  async function perform(g, i, role, parents, field) {
    const id = stageId(g, i, role);
    if (stop() || b.events.some((o) => o.id === id)) return;
    const item = source.items[i];
    const input = testerInput(item);
    const disputes = disputed(item, parents);
    const upstream = parents.map((o) => o.findings);
    const review = role === g.review;
    const prior = review ? [upstream.at(-1)] : upstream;

    if (role !== "recheck")
      input.instructions +=
        " " +
        (role === "blind" || role === "adjudicate"
          ? reviewPrompts[role]
          : prompts[role]);
    // Only same-reply findings cross an internal or review edge. No source IDs or labels.
    if (parents.length)
      Object.assign(input, {
        prior: structuredClone(prior),
        disputed: disputes,
      });
    const extraction =
      (g.tp === "TP1b" && role === "first") ||
      (g.tp === "TP3b" && role === "second");
    const facts = extraction ? b.plan.facts : undefined;
    const blind = extraction
      ? { instructions: protocol.extract, text: input.reply.message }
      : undefined;
    const recheck = field
      ? wordingRequest(field, input.reply[field])
      : undefined;
    const hash = digest(recheck ?? blind ?? input);
    if (
      b.events.reduce((n, e) => n + e.work.calls, 0) + b.pending.length >=
      cmd.maxCalls
    ) {
      blocked = "Call budget exhausted.";
      halt = true;
      return;
    }
    b.pending.push(id);
    await checkpoint();
    if (stop()) {
      b.pending = b.pending.filter((k) => k !== id);
      return;
    }
    const done = hooks.start?.(id);
    const began = performance.now();
    const startMs = previous + began - start;
    let result;
    try {
      result =
        blind || recheck
          ? await hooks.tester.extract(recheck ?? blind)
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
      result.dispatched === 0 &&
      !result.unknownOutcome &&
      result.model === model
    ) {
      halt = true;
      pause =
        "The adapter could not dispatch a request. Check connectivity and resume when ready.";
      (b.undispatched ??= []).push({
        stage: id,
        timedOut: !!result.timedOut,
        attempt: result.attempt,
        elapsedMs: performance.now() - began,
      });
      b.pending = b.pending.filter((k) => k !== id);
      done?.(false);
      await checkpoint();
      return;
    }
    const bound = facts
      ? bind(facts, input.criteria, input.reply, result.answer)
      : undefined;
    const check = recheck
      ? { findings: {}, warnings: [], failure: undefined }
      : validate(item.input, bound ?? result.answer);
    const failure =
      result.failure ??
      (result.model !== model
        ? "Unexpected provider revision."
        : check.failure);
    const unknown =
      result.unknownOutcome ||
      result.model !== model ||
      (result.dispatched ?? 1) > 1;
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
    };
    const data = {
      id,
      startMs,
      index: i,
      role,
      tp: g.tp,
      inputs: parents.map((o) => o.id),
      hash,
      work,
      findings: failure ? {} : check.findings,
      warnings: check.warnings,
      failure,
      timedOut: !!result.timedOut,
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
          const { testing } = history(g, i, b.events, source.items[i].input);
          if (
            role === "resolve" &&
            !disputed(source.items[i], testing).length &&
            testing.every(
              (t) =>
                !t.failure &&
                (g.tp !== "TP3b" ||
                  (!t.warnings.length &&
                    Object.values(t.findings).every(
                      (f) => f.grade !== "UNCERTAIN",
                    ))),
            )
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
          const { testing, before } = history(
            pair,
            i,
            b.events,
            source.items[i].input,
          );
          if (!before || stop()) return;
          if (pair.review === "blind") {
            await perform(pair, i, "blind", []);
            const {
              reviews: [blind],
              needsJudge,
            } = history(pair, i, b.events, source.items[i].input);
            if (blind && needsJudge)
              await perform(pair, i, "adjudicate", [before, blind]);
            if (pair.wording) {
              const { recheckField } = history(
                pair,
                i,
                b.events,
                source.items[i].input,
                source.references?.[i]?.excluded,
              );
              if (recheckField)
                await perform(pair, i, "recheck", [], recheckField);
            }
          } else
            await perform(
              pair,
              i,
              pair.review,
              pair.tp === "TP3b" ? [before] : testing,
            );
        },
        stop,
      );
    }
  }
  const complete = graphs.every((g) =>
    source.items.every(
      (_, i) =>
        history(
          g,
          i,
          b.events,
          source.items[i].input,
          source.references?.[i]?.excluded,
        ).review,
    ),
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
