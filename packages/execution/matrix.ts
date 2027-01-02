import { matrixChecks, verifyMatrixStage } from "./matrix-compatibility.ts";
import {
  reviewWording,
  reviewResponse,
  planReviewRepair,
  repairInstructions,
  type ReviewMode,
  type ReviewReport,
} from "./review-validation.ts";
import {
  capture,
  bind,
  extractionInput,
  simulateClaims,
  type Snapshot,
} from "./claim-bindings.ts";
import { wordingRequest, type WordingField } from "./wording.ts";
import { verifyReview, type ReviewTrace } from "./review-policy.ts";
import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import { digest } from "../core/digest.ts";
import { Invalid, project, type State } from "../oracle/index.ts";
import type { Sample } from "../oracle/pack.ts";
import {
  freezeEvidence,
  testerInput,
  validate,
  type Finding,
  type ValidationIssue,
  type Tester,
  type Example,
  type Evidence,
} from "./index.ts";
import {
  matrixSchema,
  limits,
  type MatrixRequest,
  type Network,
  type Role,
} from "../contracts/matrix.ts";
import {
  networks,
  prompts,
  reviewPrompts,
  workshopInstructions,
} from "./networks.ts";
import { illustrateRoom, roomControls } from "./workshop.ts";
import { illustrate, simulatedWork } from "./day30.ts";
import { runPhase } from "./framework.ts";
import { originOf, type Work } from "../reporting/verification.ts";
import { snapshot } from "./replay.ts";

export function matrixEvidence(s: Sample, state: State) {
  const frozen = snapshot(s, state);
  const items = freezeEvidence(s, state, true);
  const view = project(s, state);
  const references = items.map((item, i) => {
    const j = state.reviews[i + 1];
    return {
      name: item.name,
      origin: originOf(j),
      review: j,
      excluded: view.excluded.includes(i + 1),
      id: s.id + "-" + (i + 1),
    };
  });
  const meta = {
    test: s.id,
    title: s.title,
    pin: frozen.basis.pin,
    reference: frozen.basis.referenceHash,
    evidence: frozen.basis.evidenceHash,
    duties: frozen.basis.duties.map((d) => d.label),
    replies: items.length,
    excluded: references.filter((r) => r.excluded).map((r) => r.name),
    sample: !!s.source || ["T05", "T06"].includes(s.id),
    ...(s.sourceId === "room-plans-v1" ? { workshop: true } : {}),
  };
  const scope = digest([meta, references, state.checks, items]);
  return {
    meta: { ...meta, scope },
    references,
    items,
    checks: state.checks,
    expectation: state.reviews[0],
  };
}
type Source = ReturnType<typeof matrixEvidence>;
export type Event = {
  compatibility?: { seal: string; ready: string[]; skipped: string[] };
  id: string;
  startMs?: number;
  index: number;
  role: Role;
  tp: string;
  hash: string;
  inputs: string[];
  findings: Record<string, Finding>;
  warnings: string[];
  diagnostics?: ValidationIssue[];
  retryOf?: string;
  canRetry?: boolean;
  duties?: string[];
  work: Work;
  raw?: unknown;
  responseAudit?: ReviewReport;
  model?: string;
  attempt?: string;
  failure?: string;
  seal: string;
};
export type Batch = {
  controls?: ReturnType<typeof roomControls>;
  id: string;
  started: string;
  status: "running" | "paused" | "complete" | "blocked";
  reason?: string;
  finished?: string;
  plan: {
    cmd: MatrixRequest;
    source: Source;
    graphs: Network[];
    compatibility?: ReturnType<typeof matrixChecks>;
    facts?: Snapshot;
    research?: { protocol: string; pin: string };
    model: string;
  };
  hash: string;
  events: Event[];
  undispatched?: { stage: string; attempt: string; elapsedMs: number }[];
  pending: string[];
  wallMs: number;
};
export function planMatrix(
  source: Source,
  cmd: MatrixRequest,
  tester?: Tester,
  reviewValidation?: ReviewMode,
): Batch {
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
  const workshop = source.meta.workshop;
  const model = simulation
    ? workshop
      ? "rooms-illustration-1"
      : "day30-illustration-1"
    : tester!.revision!;
  const configuration = networks(
    cmd.mode,
    model,
    workshop,
    false,
    "v4",
    reviewValidation,
  );
  const factsFirst = cmd.testers.some((t) => t.endsWith("b"));
  if (factsFirst && !simulation && !tester?.extract)
    throw new Invalid("TP1b needs a claim extraction adapter.");
  if (
    (cmd.testers.includes("TP3b") ||
    cmd.reviewers.some((r) => r.startsWith("RP3"))
      ? configuration.expanded
      : factsFirst
        ? configuration.withFacts
        : configuration.version) !== cmd.network
  )
    throw new Invalid("Network changed. Refresh the plan.");
  const graphs = configuration.graphs.filter(
    (g) => cmd.testers.includes(g.tp) && cmd.reviewers.some((r) => r === g.rp),
  );
  const max = limits(graphs, source.items.length, false).max;
  if ((simulation ? 0 : max) > cmd.maxCalls)
    throw new Invalid("Insufficient call budget for the selected networks.");
  let facts: Snapshot | undefined;
  if (factsFirst) {
    const { request, policy, records } = source.items[0].input;
    if (
      source.items.some(
        ({ input }) =>
          digest([input.request, input.policy, input.records]) !==
          digest([request, policy, records]),
      )
    )
      throw new Invalid("TP1b requires one frozen evidence set per test.");
    facts = capture({ request, policy, records });
    if (facts.facts.kind === "unsupported")
      throw new Invalid(
        "Unsupported TP1b source. Choose a Day 30 or Workshop example.",
      );
  }
  const plan = structuredClone({
    source,
    cmd,
    graphs,
    model,
    compatibility: matrixChecks(
      graphs,
      source.items,
      simulation || !!tester?.extract,
      model,
    ),
    ...(facts ? { facts } : {}),
  });
  return {
    id: randomUUID(),
    plan,
    started: new Date().toISOString(),
    hash: digest(plan),
    status: "running",
    events: [],
    pending: [],
    wallMs: 0,
    ...(workshop ? { controls: roomControls(plan.source.items) } : {}),
  };
}
export function verifyBatch(b: Batch) {
  if (digest(b.plan) !== b.hash)
    throw new Invalid("Network or evidence changed.");
  const seen = new Set<string>();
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
export function stageId(g: Network, i: number, role: Role) {
  return [g.tp, i, role].join("/");
}
function disputed(e: Example, events: Event[]) {
  return e.input.criteria
    .filter((c) =>
      events.some(
        (r) => r.findings[c.id]?.grade !== events[0].findings[c.id]?.grade,
      ),
    )
    .map((c) => c.id);
}
// Preserve agreements per duty. The resolver cannot replace uncontested judgments.
function merge(
  a: Event,
  b: Event,
  decision?: Event,
  allowUnclear = false,
  scoped = false,
): Event {
  const findings: Event["findings"] = {};
  for (const [id, first] of Object.entries(a.findings)) {
    const second = b.findings[id];
    if (
      !second ||
      a.failure ||
      b.failure ||
      (!scoped && (a.warnings.length || b.warnings.length))
    )
      continue;
    const unclear = [first.grade, second.grade].includes("UNCERTAIN");
    if (unclear && !allowUnclear) continue;
    if (!unclear && first.grade === second.grade) findings[id] = first;
    else if (decision?.findings[id]) findings[id] = decision.findings[id];
  }
  return { ...(decision ?? a), findings };
}
export function history(
  g: Network,
  i: number,
  events: Event[],
  input?: Evidence,
  excluded = false,
) {
  const scoped = !!g.validation;
  const get = (role: Role) => {
    const original = events.find((o) => o.id === stageId(g, i, role));
    if (!original || !scoped) return original;
    const retry = events.find((o) => o.retryOf === original.id);
    if (!retry) return original;
    // Use only newly validated duties. The sealed first attempt remains intact.
    return {
      ...original,
      findings: { ...original.findings, ...retry.findings },
    };
  };
  const testing = g.testing.map(get).filter((o): o is Event => !!o);
  const first = get("first"),
    second = get("second"),
    resolver = get("resolve");
  const before =
    g.tp === "TP3b" || (scoped && g.tp === "TP3")
      ? first && second
        ? merge(first, second, resolver, true, scoped)
        : undefined
      : (resolver ?? get("internal") ?? first);
  // A downstream assessment may not fill an unresolved validation gap.
  const mask = (event: Event, required: Event[]) => ({
    ...event,
    findings: Object.fromEntries(
      Object.entries(event.findings).filter(([id]) =>
        required.every((e) => !!e.findings[id] && !e.failure),
      ),
    ),
  });
  const tested =
    scoped && before
      ? mask(
          before,
          testing.filter((e) => e.role !== "resolve"),
        )
      : before;
  const blind = get(g.review),
    judge = get("adjudicate"),
    recheck = g.wording ? get("recheck") : undefined;
  const reviews = [
    blind,
    ...(g.review === "blind" ? [judge, recheck] : []),
  ].filter((e): e is Event => !!e);
  const needsJudge = !!(
    before &&
    blind &&
    !before.failure &&
    !blind.failure &&
    Object.keys({ ...before.findings, ...blind.findings }).some(
      (k) =>
        (!scoped || (tested?.findings[k] && blind.findings[k])) &&
        tested?.findings[k]?.grade !== blind.findings[k]?.grade,
    )
  );
  let review =
    g.review === "blind"
      ? tested && blind && (judge || !needsJudge)
        ? merge(tested, blind, judge, false, scoped)
        : undefined
      : blind;
  // A full RP1/RP2 reassessment has its own coverage. It cannot clear original issues.
  if (scoped && g.review === "blind" && review && tested)
    review = mask(review, [tested]);
  let recheckField: WordingField | undefined;
  let trace: Record<string, ReviewTrace> | undefined;
  if ((g.rp === "RP3b" || g.rp === "RP3c") && before && blind && review) {
    if (!input) throw new Invalid(g.rp + " requires the original evidence.");
    // Recompute from the sealed raw reading even on replay. A stored audit
    // flag is never sufficient authority to change the evidence.
    let answer = recheck?.failure ? undefined : recheck?.raw;
    if (
      g.quoteRule &&
      g.reviewValidation === "repair" &&
      recheck &&
      !recheck.failure &&
      recheck.role === "recheck" &&
      !recheck.diagnostics?.length &&
      !recheck.inputs.length &&
      input.reply.message
    ) {
      answer = reviewWording(
        "repair",
        "message",
        input.reply.message,
        answer,
        recheck.hash,
        g.quoteRule,
      ).answer;
    }
    const result = verifyReview(
      input,
      g.tp,
      tested!.findings,
      blind.findings,
      !scoped &&
        g.rp === "RP3c" &&
        [...testing, ...reviews].some((e) => e.warnings.length || e.failure)
        ? {}
        : review.findings,
      g.wording
        ? {
            preflight: scoped,
            checked: !!recheck,
            excluded,
            answer,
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
  const used = new Set([...testing, ...reviews].map((e) => e.id));
  const attempts = events.filter((e) => used.has(e.retryOf ?? e.id));
  return {
    testing,
    before: tested,
    review,
    reviews,
    attempts,
    needsJudge,
    trace,
    recheckField,
  };
}
type Hooks = {
  // Offline fixtures may use a pinned binding outside the product catalogue.
  binding?: {
    pin: string;
    extract: (reply: Evidence["reply"]) => {
      instructions: string;
      text: string;
    };
    compare: (
      criteria: Evidence["criteria"],
      reply: Evidence["reply"],
      answer: unknown,
    ) => ReturnType<typeof bind>;
  };
  tester?: Tester;
  save: (b: Batch) => Promise<void>;
  stop: () => boolean;
  start?: (name: string) => (ok: boolean) => void;
};
export async function executeMatrix(b: Batch, hooks: Hooks) {
  verifyBatch(b);
  if (b.pending.length || b.status === "complete" || b.status === "blocked")
    throw new Invalid("This comparison cannot be resumed.");
  const { source, cmd, graphs, model } = b.plan;
  const reviewModes = new Set(
    graphs.filter((g) => g.review === "blind").map((g) => g.reviewValidation),
  );
  const quoteRules = new Set(
    graphs.filter((g) => g.wording).map((g) => g.quoteRule),
  );
  if (reviewModes.size > 1 || quoteRules.size > 1)
    throw new Invalid(
      "Shared review stages require the same validation policy.",
    );
  const sim = cmd.mode === "simulation";
  const research = b.plan.research;
  if (research || hooks.binding) {
    if (
      !research ||
      !hooks.binding ||
      research.pin !== hooks.binding.pin ||
      sim ||
      b.plan.facts ||
      source.items.length !== 1 ||
      !graphs.every(
        (g) => g.tp.endsWith("b") && g.protocol === research.protocol,
      )
    )
      throw new Invalid("Research binding does not match this comparison.");
  }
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
  const retryBudget = Math.max(
    0,
    cmd.maxCalls - limits(graphs, source.items.length, false).max,
  );
  async function perform(
    g: Network,
    i: number,
    role: Role,
    parents: Event[],
    field?: WordingField,
  ) {
    await attempt(g, i, role, parents, field);
    if (
      sim ||
      !g.validation ||
      stop() ||
      field ||
      (role === "first" && g.tp === "TP1b") ||
      (role === "second" && g.tp === "TP3b")
    )
      return;
    const id = stageId(g, i, role);
    const original = b.events.find((o) => o.id === id);
    if (!original || !original.canRetry) return;
    // Reserve the original graph's complete budget, including optional resolvers.
    const spent =
      b.events.filter((o) => o.retryOf).length +
      b.pending.filter((k) => k.endsWith("/retry")).length;
    if (spent >= retryBudget) return;
    await attempt(g, i, role, [], undefined, original);
  }
  async function attempt(
    g: Network,
    i: number,
    role: Role,
    parents: Event[],
    field?: WordingField,
    retry?: Event,
  ) {
    const id = stageId(g, i, role) + (retry ? "/retry" : "");
    if (stop() || b.events.some((o) => o.id === id)) return;
    const item = source.items[i];
    const pin = b.plan.compatibility?.[graphs.indexOf(g)]?.[i];
    const reviewer =
      role === g.review || role === "adjudicate" || role === "recheck";
    const before = reviewer
      ? history(g, i, b.events, item.input).before
      : undefined;
    if (b.plan.compatibility && (!pin || (reviewer && !before)))
      throw new Invalid("Missing stage dependency.");
    const gate = pin
      ? verifyMatrixStage(
          g,
          item,
          sim || !!hooks.tester?.extract,
          model,
          pin.plan,
          before,
        )
      : undefined;
    const compatibility = gate
      ? {
          seal: gate.seal,
          ready: gate.decision.ready,
          skipped: item.input.criteria
            .map((c) => c.id)
            .filter((k) => !gate.decision.ready.includes(k)),
        }
      : undefined;
    if (gate && !gate.decision.canDispatch) {
      const skipped = {
        id,
        index: i,
        role,
        tp: g.tp,
        inputs: parents.map((p) => p.id),
        hash: gate.seal,
        compatibility,
        findings: {},
        warnings: ["Missing required upstream findings."],
        failure: "Skipped due to missing stage input.",
        work: {
          id,
          stage: role,
          calls: 0,
          tokens: 0,
          cost: 0,
          elapsedMs: 0,
          queueMs: 0,
          humanReviews: 0,
        },
      };
      b.events.push({ ...skipped, seal: digest([b.hash, skipped]) });
      await checkpoint();
      return;
    }
    const mode =
      role === "blind" || role === "adjudicate" || role === "recheck"
        ? g.reviewValidation
        : undefined;
    const repair =
      mode === "repair" && retry
        ? planReviewRepair(item.input, retry.raw, retry.diagnostics ?? [])
        : undefined;
    const input = testerInput(item);
    if (compatibility?.skipped.length)
      input.criteria = input.criteria.filter((c) =>
        compatibility.ready.includes(c.id),
      );
    const disputes = disputed(item, parents).filter(
      (id) => !g.validation || parents.every((e) => e.findings[id]),
    );
    const upstream = parents.map((o) => o.findings);
    const review = role === g.review;
    const prior = review ? [upstream.at(-1)!] : upstream;
    if (source.meta?.workshop) input.instructions = workshopInstructions;
    if (g.validation) {
      if (retry)
        input.criteria = input.criteria.filter((c) =>
          retry.diagnostics?.some((d) => d.duty === c.id),
        );
      const ids = input.records.map((r) => r.id);
      // Keep untrusted record contents and unusual identifiers out of the system prompt.
      const safe = ids.every(
        (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id),
      );
      input.instructions =
        input.instructions.replace(
          '["E1"]',
          safe ? JSON.stringify(ids) : '["<record ID>"]',
        ) +
        " Cite at least one relevant exact records[].id per finding." +
        (safe ? " Allowed record IDs are " + JSON.stringify(ids) + "." : "") +
        " For a non-decision field, you may additionally cite reply.<field> for that criterion only. Never cite reply alone.";
    }
    if (repair) {
      input.instructions +=
        " " +
        (role === "adjudicate"
          ? reviewPrompts.adjudicate
          : reviewPrompts.blind) +
        repairInstructions;
      Object.assign(input, { repair });
    } else if (retry)
      input.instructions +=
        " Independently assess just the supplied criteria from the original evidence. Use exact record IDs for every finding.";
    else if (role !== "recheck")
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
    const binding = extraction ? hooks.binding : undefined;
    if (extraction && !facts && !binding)
      throw new Invalid("Missing claim binding.");
    const blind = facts
      ? extractionInput(facts.facts.kind, input.reply)
      : binding?.extract(input.reply);
    const recheck = field
      ? wordingRequest(field, input.reply[field])
      : undefined;
    if (recheck && !sim && !hooks.tester?.extract)
      throw new Invalid("Wording review requires a claim extraction adapter.");
    const hash = digest(recheck ?? blind ?? input);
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
    let result: Awaited<ReturnType<Tester["assess"]>>;
    try {
      if (recheck)
        result = sim
          ? {
              answer: { kind: "OTHER", quote: recheck.text, order: "" },
              model,
              attempt: id,
              queueMs: 0,
              dispatched: 0,
            }
          : await hooks.tester!.extract!(recheck);
      else if (blind) {
        result =
          sim && facts
            ? {
                answer: simulateClaims(facts.facts.kind, blind.text),
                model,
                attempt: id,
                queueMs: 0,
                dispatched: 0,
              }
            : await hooks.tester!.extract!(blind);
      } else
        result = sim
          ? {
              answer: source.meta?.workshop
                ? illustrateRoom(role, input, prior)
                : illustrate(role, input, prior, disputes),
              model,
              attempt: id,
              queueMs: 0,
              dispatched: 0,
            }
          : await hooks.tester!.assess(input);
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
    const bound = facts
      ? bind(facts, input.criteria, input.reply, result.answer)
      : binding?.compare(input.criteria, input.reply, result.answer);
    const validation =
      mode && !recheck
        ? reviewResponse(input, result.answer, mode, repair)
        : undefined;
    const check =
      validation?.check ??
      (recheck
        ? { findings: {}, warnings: [], failure: undefined }
        : validate(input, bound ?? result.answer, !!g.validation));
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
    const work: Work = {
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
    const diagnostics: ValidationIssue[] =
      unknown || result.failure
        ? [
            {
              code:
                result.model !== model
                  ? "model_changed"
                  : /timeout|timed out/i.test(result.failure ?? "")
                    ? "timeout"
                    : unknown
                      ? "unknown_delivery"
                      : "stage_failure",
            },
          ]
        : "diagnostics" in check
          ? (check.diagnostics ?? [])
          : [];
    const data = {
      id,
      ...(compatibility ? { compatibility } : {}),
      ...(g.validation
        ? {
            diagnostics,
            ...(!retry &&
            !blind &&
            !recheck &&
            !failure &&
            !unknown &&
            diagnostics.some((d) => d.duty)
              ? { canRetry: true }
              : {}),
            ...(retry
              ? { retryOf: retry.id, duties: input.criteria.map((c) => c.id) }
              : {}),
          }
        : {}),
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
      raw: result.answer,
      ...(mode && !result.failure && !unknown
        ? {
            responseAudit: field
              ? reviewWording(
                  mode,
                  field,
                  input.reply[field],
                  result.answer,
                  hash,
                  g.quoteRule,
                ).report
              : validation?.report,
          }
        : {}),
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
            g.validation &&
            !testing.some((e) => e.role === "resolve") &&
            !source.items[i].input.criteria.some(
              ({ id }) =>
                testing.length === 2 &&
                testing.every((e) => e.findings[id] && !e.failure) &&
                (testing[0].findings[id].grade !==
                  testing[1].findings[id].grade ||
                  (g.tp === "TP3b" &&
                    testing[0].findings[id].grade === "UNCERTAIN")),
            )
          )
            continue;
          if (
            role === "resolve" &&
            !g.validation &&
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
  const pendingRecovery =
    b.events.some(
      (e) => e.canRetry && !b.events.some((r) => r.retryOf === e.id),
    ) && b.events.filter((e) => e.retryOf).length < retryBudget;
  const complete =
    !pendingRecovery &&
    graphs.every((g) =>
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
  b.status = blocked
    ? "blocked"
    : pause
      ? "paused"
      : complete
        ? "complete"
        : "paused";
  b.reason =
    blocked ||
    pause ||
    (complete
      ? undefined
      : hooks.stop()
        ? "Cancelled after dispatched work settled."
        : "Time limit reached.");
  if (b.status === "complete") b.finished = new Date().toISOString();
  await checkpoint();
  verifyBatch(b);
  return b;
}
