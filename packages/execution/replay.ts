import { randomUUID } from "node:crypto";
import type {
  ReplayCommand,
  ReplayAllCommand,
  Finding,
  Observation,
  Rules,
} from "../contracts/replay.ts";
import { digest } from "../core/digest.ts";
import { steps, check, validRules, hasHuman, mapping } from "../core/replay.ts";
import {
  editSchema,
  type Edit,
  type Assessment,
  type ConfirmMapping,
} from "../contracts/replay.ts";
import { Value } from "@sinclair/typebox/value";
import { Invalid, type State } from "../oracle/index.ts";
import { sourceEvidence, evidenceVersion } from "../oracle/evidence.ts";
import type { Sample } from "../oracle/pack.ts";
import { pin } from "./index.ts";

const incompatible =
  "Request, navigation or saved evidence changed. Capture a fresh reply for this path and verify its reference in the Oracle.";
export function snapshot(s: Sample, state: State) {
  if (state.reviews[0]?.status !== "verified")
    throw new Invalid("Verify expectations in the Oracle first.");
  let source;
  try {
    source = sourceEvidence(s);
  } catch {
    throw new Invalid(incompatible);
  }
  const evidence = {
    ...source,
    path: ["records", "request", "saved-reply"],
    replies: s.replies.map(({ name, answer }) => ({ name, answer })),
  };
  const duties = s.duties.filter(
    (d) => state.reviews[0].answers[d.id] !== "NA",
  );
  const basis = {
    pin: pin(s, state),
    duties,
    fields: s.fields,
    evidenceVersion,
    evidenceHash: digest(evidence),
    approved: state.approved,
    referenceHash: digest(state.reviews),
  };
  return { basis, evidence, reviews: structuredClone(state.reviews) };
}
export type Frozen = ReturnType<typeof snapshot>;
export function definition(
  f: Frozen,
  rules: Rules,
  label: string,
  parent?: string,
  foldCase?: boolean,
) {
  const { duties, fields } = f.basis;
  if (!validRules(duties, fields, rules))
    throw new Invalid("Invalid replay bindings.");
  const data = {
    ...f.basis,
    label,
    parent,
    operations: "assertions-v2",
    ...(foldCase ? { foldCase: true } : {}),
    rules: structuredClone(rules),
    steps: steps(duties, rules),
  };
  return { ...data, id: digest(data) };
}
export type Definition = ReturnType<typeof definition>;
export function definitions(s: Sample, state: State, f: Frozen) {
  const current = definition(f, state.checks, "Oracle r" + state.revision);
  const original = definition(f, s.checks, "Original fixture");
  return digest(state.checks) === digest(s.checks)
    ? [current]
    : [current, original];
}
export function executeReplay(
  plan: Definition,
  f: Frozen,
  cmd: ReplayCommand,
  assessments: Assessment[] = [],
  batch?: string,
) {
  const start = performance.now();
  const { id, ...body } = plan;
  if (
    digest(body) !== id ||
    cmd.test !== plan.pin.id ||
    cmd.definition !== id ||
    digest(f.reviews) !== plan.referenceHash ||
    definition(f, plan.rules, plan.label, plan.parent, plan.foldCase).id !== id
  )
    throw new Invalid("Revision changed. Reload the replay.");
  const { records, policy, policyFacts, request, replies } = f.evidence;
  const saved = replies[cmd.reply - 1];
  const end = cmd.through === "full" ? plan.steps.length : cmd.through;
  if (!saved || end < 1 || end > plan.steps.length || !Number.isInteger(end))
    throw new Invalid("Choose an available reply and step.");
  const trace: Observation[] = [];
  const verified = f.reviews[0].answers.decision;
  const ids = records.map((r) => r.id);
  let blocked = digest(f.evidence) !== plan.evidenceHash ? incompatible : "";
  for (const [i, step] of plan.steps.entries()) {
    const row: Observation = {
      ...step,
      index: i + 1,
      status: "Complete",
      reason: "",
      evidence: [],
    };
    trace.push(row);
    if (i >= end) {
      row.status = "Outside range";
      row.reason = "After requested stop.";
      continue;
    }
    if (blocked) {
      row.status = "Blocked";
      row.reason = blocked;
      continue;
    }
    if (i === 0) {
      row.inputs = { pack: plan.pin.pack };
      row.outputs = { records, policy, policyFacts };
      row.evidence = ids;
      if (!records.length || !policy)
        blocked = "Missing order or policy evidence.";
    } else if (i === 1) {
      row.inputs = { request };
      row.outputs = { request };
      row.evidence = ["request"];
      if (!request) blocked = "Missing original request.";
    } else if (i === 2) {
      row.inputs = { request, reply: saved.name };
      row.outputs = saved.answer;
      row.evidence = [saved.name];
      if (!saved.answer || !Object.keys(saved.answer).length)
        blocked = "Missing saved reply.";
    } else {
      const duty = plan.duties.find((d) => d.id === step.duty)!;
      const rule = plan.rules[duty.id];
      const assessment = assessments.find((a) => a.duty === duty.id);
      row.inputs = { rule, requirement: duty.detail, assessment };
      row.evidence = [...ids, saved.name];
      const result = check(duty, rule, {
        records,
        reply: saved.answer,
        decision: verified,
        foldCase: plan.foldCase,
        assessment,
      });
      Object.assign(row, result, { outputs: result });
    }
    if (blocked) {
      row.status = "Missing";
      row.reason = blocked;
    }
  }
  // References are joined after execution. No recorded grade is a new observation.
  const review = f.reviews[cmd.reply];
  const obligations = plan.duties.map((d) => {
    const step = trace.find((r) => r.duty === d.id);
    const result: Finding = step
      ? {
          status: step.status,
          grade: step.grade,
          reason: step.reason,
          signal: step.signal,
        }
      : { status: "Skipped", reason: "No assertion mapped." };
    const reference =
      review?.status === "verified" &&
      end >= 3 &&
      trace[2].status === "Complete"
        ? review.answers[d.id]
        : undefined;
    const scored =
      !!result.grade && (reference === "PASS" || reference === "FAIL");
    return {
      id: d.id,
      label: d.label,
      ...result,
      reference,
      scored,
      match: scored ? result.grade === reference : undefined,
    };
  });
  const partial = end < plan.steps.length;
  const assessed = obligations.filter((o) => o.grade).length;
  const status = partial
    ? "Partial"
    : blocked
      ? "Blocked"
      : assessed !== obligations.length
        ? "Incomplete"
        : obligations.some((o) => o.grade === "FAIL")
          ? "Fail"
          : "Pass";
  const report = {
    id: randomUUID(),
    ...(batch ? { batch } : {}),
    created: new Date().toISOString(),
    mode: "Saved replay",
    assessments,
    plan,
    reply: cmd.reply,
    name: saved.name,
    end,
    status,
    trace,
    obligations,
    applicable: obligations.length,
    assessed,
    scored: obligations.filter((o) => o.scored).length,
    correct: obligations.filter((o) => o.match).length,
    calls: 0,
    tokens: 0,
    elapsedMs: performance.now() - start,
  };
  return structuredClone({ ...report, seal: digest(report) });
}
export type Replay = ReturnType<typeof executeReplay>;
export function inspectReplay(run: Replay) {
  const { seal, ...body } = run;
  if (digest(body) !== seal) throw new Invalid("Saved replay changed.");
  return run;
}
export type History = Pick<
  Replay,
  | "id"
  | "batch"
  | "created"
  | "name"
  | "end"
  | "status"
  | "assessed"
  | "applicable"
> & { label: string; reply: number; outcome: ReturnType<typeof replayOutcome> };

// The execution record is sealed. Resolve the next action against the current
// Oracle separately, without changing the grades or scoring a reference against itself.
export function replayOutcome(run: Replay, current?: Frozen) {
  const failure = run.trace
    .slice(0, run.end)
    .find((step) => step.status === "Blocked" || step.status === "Missing");
  const archived =
    !!current &&
    (current.basis.pin.id !== run.plan.pin.id ||
      current.basis.pin.pack !== run.plan.pin.pack ||
      current.basis.pin.revision !== run.plan.pin.revision ||
      current.basis.evidenceHash !== run.plan.evidenceHash ||
      current.basis.evidenceVersion !== run.plan.evidenceVersion ||
      digest(current.basis.duties) !== digest(run.plan.duties));
  const review = current?.reviews[run.reply];
  const meaning = run.obligations.filter(
    (o) =>
      o.status === "Inconclusive" &&
      hasHuman(run.plan.rules[o.id]) &&
      !run.assessments.some((a) => a.duty === o.id),
  );
  const answers: Record<string, string> = {};
  for (const o of meaning) {
    const answer =
      current && !archived
        ? review?.status === "verified"
          ? review.answers[o.id]
          : undefined
        : o.reference;
    if (answer) answers[o.id] = answer;
  }
  const pending =
    archived || failure
      ? []
      : meaning.filter((o) => !answers[o.id]).map((o) => o.label);
  const status =
    failure || run.status === "Blocked"
      ? "Execution failed"
      : pending.length
        ? "Awaiting human assessment"
        : "Execution complete";
  return {
    status,
    archived,
    pending,
    answers,
    meaning: meaning.map((o) => o.id),
    failure: failure?.reason,
    partial: run.end < run.trace.length,
  };
}
export function historyEntry(run: Replay, current?: Frozen): History {
  const { id, created, name, reply, end, status, assessed, applicable, plan } =
    run;
  return {
    id,
    created,
    name,
    reply,
    batch: run.batch,
    end,
    status,
    assessed,
    applicable,
    label: plan.label,
    outcome: replayOutcome(run, current),
  };
}
export type Confirmation = {
  id: string;
  run: string;
  duty: string;
  test: string;
  reply: number;
  at: string;
  dependency: string;
};
function dependency(plan: Definition, duty: string, reply: number) {
  return digest([
    plan.pin,
    plan.operations,
    plan.evidenceHash,
    plan.referenceHash,
    plan.duties.find((d) => d.id === duty),
    plan.rules[duty],
    reply,
  ]);
}
type Storage = {
  projects?: { samples: () => Promise<Sample[]> };
  drafts: (test: string) => Promise<Definition[]>;
  insertDraft: (plan: Definition) => Promise<void>;
  confirmations: (test: string) => Promise<Confirmation[]>;
  confirmMapping: (c: Confirmation, p: Definition["pin"]) => Promise<void>;
  read: (s: Sample) => Promise<State>;
  insertReplay: (r: Replay) => Promise<void>;
  insertReplays: (runs: Replay[]) => Promise<void>;
  readReplay: (id: string) => Promise<Replay>;
  replayHistory: (test: string, current: Frozen) => Promise<History[]>;
};
export function workflows(store: Storage, samples: Sample[]) {
  async function catalogSamples() {
    return [...samples, ...((await store.projects?.samples()) ?? [])];
  }
  async function context(test: string) {
    const s = (await catalogSamples()).find((s) => s.id === test);
    if (!s) throw new Invalid("Unknown workflow.");
    const state = await store.read(s);
    const f = snapshot(s, state);
    const drafts = (await store.drafts(test)).filter(
      (p) => p.pin.pack === f.basis.pin.pack && p.pin.version === state.version,
    );
    const plans = definitions(s, state, f);
    for (const p of drafts) {
      if (
        !plans.some((d) => d.id === p.parent) ||
        definition(f, p.rules, p.label, p.parent).id !== p.id
      )
        throw new Invalid(
          "Draft or source evidence changed. Verify the source and capture fresh evidence.",
        );
      plans.push(p);
    }
    return {
      f,
      plans,
      suggestions: !!s.source && !state.replySuggestions && !state.approved,
      assisted: !!state.exposed,
    };
  }
  async function current(id: string) {
    const previous = inspectReplay(await store.readReplay(id));
    const { f, plans } = await context(previous.plan.pin.id);
    const plan = plans.find((p) => p.id === previous.plan.id);
    if (
      !plan ||
      previous.end !== plan.steps.length ||
      previous.status === "Blocked"
    )
      throw new Invalid("Run the full current revision first.");
    return { previous, plan, f };
  }
  return {
    async edit(cmd: Edit) {
      if (!Value.Check(editSchema, cmd))
        throw new Invalid("Invalid assertions-v2 definition.");
      const { f, plans } = await context(cmd.test);
      const base = plans.find((p) => p.id === cmd.parent);
      if (!base) throw new Invalid("Source changed. Reload before editing.");
      if (
        base.duties.every(
          (d) => digest(base.rules[d.id]) === digest(cmd.rules[d.id]),
        )
      )
        throw new Invalid("No changes to save.");
      const number = plans.filter((p) => p.parent).length + 1;
      const plan = definition(f, cmd.rules, "Draft " + number, base.id);
      await store.insertDraft(plan);
      return plan;
    },
    async confirm(cmd: ConfirmMapping) {
      const { previous, plan } = await current(cmd.run);
      const d = plan.duties.find((d) => d.id === cmd.duty);
      if (
        !d ||
        mapping(d, plan.rules[d.id]) !== "Mapped" ||
        !previous.obligations.some((o) => o.id === d.id && o.match === true)
      )
        throw new Invalid(
          "Resolve the check against a verified reference first.",
        );
      const record = {
        ...cmd,
        id: randomUUID(),
        at: new Date().toISOString(),
        reply: previous.reply,
        test: plan.pin.id,
        dependency: dependency(plan, d.id, previous.reply),
      };
      await store.confirmMapping(record, plan.pin);
      return record;
    },
    async catalog() {
      return Promise.all(
        (await catalogSamples()).map(async (s) => {
          const state = await store.read(s);
          return {
            id: s.id,
            title: s.title,
            ready: state.reviews[0]?.status === "verified",
          };
        }),
      );
    },
    async open(test: string) {
      const { f, plans, suggestions, assisted } = await context(test);
      const confirmations = await store.confirmations(test);
      const approvals = Object.fromEntries(
        plans.map((p) => [
          p.id,
          f.evidence.replies.map((_, i) =>
            Object.fromEntries(
              p.duties.map((d) => {
                const key = dependency(p, d.id, i + 1);
                const prior = confirmations.find((c) => c.dependency === key);
                const retained =
                  f.basis.approved && dependency(plans[0], d.id, i + 1) === key;
                return [
                  d.id,
                  prior
                    ? "Confirmed in replay"
                    : retained
                      ? "Oracle approval retained"
                      : "Review required",
                ];
              }),
            ),
          ),
        ]),
      ) as Record<string, Record<string, string>[]>;
      return {
        approvals,
        plans,
        replies: f.evidence.replies.map((r) => r.name),
        history: await store.replayHistory(test, f),
        assisted,
        suggestible: f.evidence.replies.map(
          (_, i) => suggestions && !f.reviews[i + 1],
        ),
      };
    },
    async runAll(cmd: ReplayAllCommand) {
      const { f, plans } = await context(cmd.test);
      const plan = plans.find((p) => p.id === cmd.definition);
      if (!plan)
        throw new Invalid("Revision changed. Refresh before replaying.");
      const batch = randomUUID();
      const runs = f.evidence.replies.map((_, i) =>
        executeReplay(plan, f, { ...cmd, reply: i + 1 }, [], batch),
      );
      await store.insertReplays(runs);
      return { batch, end: runs[0].end, count: runs.length };
    },
    async run(cmd: ReplayCommand) {
      const { f, plans } = await context(cmd.test);
      const plan = plans.find((p) => p.id === cmd.definition);
      if (!plan)
        throw new Invalid("Revision changed. Refresh before replaying.");
      const result = executeReplay(plan, f, cmd);
      await store.insertReplay(result);
      return result;
    },
    async inspect(id: string) {
      return inspectReplay(await store.readReplay(id));
    },
  };
}
export type Workspace = Awaited<
  ReturnType<ReturnType<typeof workflows>["open"]>
>;
