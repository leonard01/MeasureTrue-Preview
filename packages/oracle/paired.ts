import type {
  PairedRound,
  PairedCommand,
  Decision,
} from "../contracts/paired.ts";
import type { EventItem } from "../contracts/index.ts";
import { gaps, suggestedFixes } from "../core/index.ts";
import { applyFixes, Invalid, project, type State } from "./index.ts";
import type { Sample } from "./pack.ts";
import { grade, inspectEvidence } from "./objective.ts";
import { roundEvidence } from "./consistency.ts";
import { sourceEvidence } from "./evidence.ts";
const known = (answer: string) => answer !== "UNCERTAIN";
function drafts(source: Sample, state: State) {
  const refs = [source.expected, ...source.replies.map((r) => r.reference)];
  return refs.map((ref, item) => {
    const changes: Record<string, string> = {},
      answers = { ...ref.answers };
    for (const d of state.paired ?? []) {
      if (d.choice === "keep" || !d.key.startsWith(item + "/")) continue;
      const duty = d.key.split("/")[1];
      answers[duty] = d.to;
      changes[duty] = d.reason;
    }
    return { ...ref, answers, changes };
  });
}

export function pairedTest(
  source: Sample,
  state: State,
  rounds: PairedRound[],
  queued = false,
) {
  const { id, title, request, policy, records, duties, replies } = source;
  const { version, revision, approved, checks } = state;
  const history = state.paired ?? [];
  const current = rounds.find((r) => r.revision === revision);
  const calls = rounds.flatMap((r) => r.calls);
  const status = queued ? "queued" : (current?.status ?? "pending");
  const completed = rounds.filter((r) => r.status === "complete").length;
  const common = {
    held: !!state.held,
    lastAction: state.log.at(-1)?.label,
    id,
    title,
    version,
    revision,
    approved,
    status,
    completed,
    attempts: calls.length,
    received: current?.calls.filter((c) => c.rows).length ?? 0,
    tokens: calls.reduce((n, c) => n + (c.usage?.total ?? 0), 0),
    unmetered: calls.filter((c) => !c.usage).length,
    time: calls.reduce((n, c) => n + c.elapsedMs, 0),
    queue: calls.reduce((n, c) => n + c.queueMs, 0),
    acted: !!history.length || !!state.rulings?.length,
    accepted: history.filter((d) => !["keep", "linked"].includes(d.choice))
      .length,
    declined: history.filter((d) => d.choice === "keep" && d.to !== d.from)
      .length,
  };
  if (status !== "complete" || !current)
    return { ...common, ready: false, review: null };
  const refs = drafts(source, state);
  const proof = inspectEvidence(source);
  const rulings = state.rulings ?? [];
  const resolved = Object.fromEntries(
    rulings.flatMap((r) => Object.entries(r.values)),
  );
  const decision = resolved["0/decision"] ?? refs[0].answers.decision;
  const missing = gaps(duties, checks, decision, records);
  const fixes = suggestedFixes(
    duties,
    checks,
    source.fields,
    decision,
    records,
  );
  const evidence = rounds
    .filter((r) => r.status === "complete" && r.revision <= revision)
    .map((r) => roundEvidence(source, r, proof));
  const { verdict, conflicts } = evidence.find((r) => r.revision === revision)!;
  const rows = refs.flatMap((ref, item) =>
    duties.map((d) => {
      const key = item + "/" + d.id;
      const a = verdict("A", item),
        b = verdict("B", item);
      const A = a.answers[d.id],
        B = b.answers[d.id],
        draft = ref.answers[d.id];
      const isGrade = item > 0 && d.id === "decision";
      const reply = replies[item - 1]?.answer;
      const calculated = proof?.calculated[key];
      const inconsistency = conflicts.some((c) => c.key === key);
      const effective = resolved[key] ?? draft;
      const linked =
        isGrade &&
        known(A) &&
        known(B) &&
        !inconsistency &&
        known(verdict("A", 0).answers.decision) &&
        known(verdict("B", 0).answers.decision) &&
        grade(reply.decision, decision) === effective;
      const issue =
        inconsistency ||
        (calculated !== undefined && calculated !== draft) ||
        A !== draft ||
        B !== draft ||
        !known(A) ||
        !known(B) ||
        (isGrade && !linked);
      const settled =
        resolved[key] !== undefined ||
        (!calculated &&
          history.some(
            (d) =>
              d.choice === "keep" && d.key === key && d.revision === revision,
          ));
      const reversal = history.some(
        (d) =>
          d.key === key &&
          d.from !== draft &&
          (d.from === A || d.from === B) &&
          d.choice !== "keep",
      );
      const canUse = (v: string) =>
        !calculated &&
        known(v) &&
        v !== draft &&
        (!isGrade || v === grade(reply.decision, decision));
      return {
        effective,
        calculated,
        inconsistency,
        hint: proof?.hints[key],
        votes: evidence.map((r) => ({ revision: r.revision, ...r.votes[key] })),
        ruling: rulings.find((r) => r.values[key] !== undefined)?.key,
        choices: calculated
          ? []
          : isGrade
            ? [grade(reply.decision, decision)]
            : [...new Set([draft, A, B].filter(known))],
        key,
        item,
        label: d.label,
        detail: d.detail,
        duty: d.id,
        draft,
        A,
        B,
        reasonA: a.reason,
        reasonB: b.reason,
        assumptionsA: a.assumptions?.filter((x) => x.duty === d.id),
        assumptionsB: b.assumptions?.filter((x) => x.duty === d.id),
        reason: ref.changes[d.id] ?? ref.reason,
        issue,
        linked: linked && issue,
        settled,
        reversal,
        canA: canUse(A),
        canB: canUse(B),
      };
    }),
  );
  const open = rows.filter(
    (r) => r.issue && !r.settled && !r.calculated && !r.linked,
  );
  const needsCalculation = rows.some(
    (r) => r.calculated && r.issue && !r.settled,
  );
  const blockers =
    open.length + Number(needsCalculation) + Number(!!proof?.error);
  return {
    ...common,
    ready: !approved && !state.held && !blockers && !missing.length,
    review: {
      legacy: current.calls.some((c) => c.rows && !c.inputHash),
      proof,
      needsCalculation,
      rulings,
      conflicts,
      request,
      policy,
      policyFacts: sourceEvidence(source).policyFacts,
      records,
      checks,
      replies: replies.map((r) => r.answer),
      missing,
      fixes,
      rows,
      open: blockers,
      pendingSuggestions:
        open.filter((r) => r.canA || r.canB).length + fixes.length,
    },
  };
}
export type PairedTest = ReturnType<typeof pairedTest>;

export function decide(
  source: Sample,
  state: State,
  test: PairedTest,
  cmd: PairedCommand,
) {
  const { action, key } = cmd;
  const { review } = test;
  if (!review || state.approved || Object.keys(state.reviews).length)
    throw new Invalid("A complete pair on an unapproved draft is required.");
  if (state.held !== true ? action === "resume" : action !== "resume")
    throw new Invalid("Check the current hold before continuing.");
  const event: EventItem = {
    version: ++state.version,
    revision: state.revision,
    at: new Date().toISOString(),
    who: "Local reviewer",
    label: "",
    detail: "",
  };
  state.exposed = true;
  const history = (state.paired ??= []);
  const record = (d: Omit<Decision, "revision">) =>
    history.push({ revision: state.revision, ...d });
  if (action === "hold" || action === "resume") {
    state.held = action === "hold";
    event.label = state.held ? "Review put on hold" : "Review resumed";
    event.detail = state.held
      ? "Insufficient evidence. Approval paused for investigation."
      : "Returned to the approval queue. Existing judgments retained.";
  } else if (action === "rule" || action === "calculate") {
    const values: Record<string, string> = {};
    let reason: string;
    const root = action === "calculate" ? "0/decision" : key;
    if (!root) throw new Invalid("Select a judgment.");
    if (action === "calculate") {
      if (
        key ||
        cmd.outcome ||
        !review.needsCalculation ||
        !review.proof ||
        review.proof.error
      )
        throw new Invalid("No supported calculation to settle.");
      Object.assign(values, review.proof.calculated);
      reason = review.proof.steps.join(". ");
    } else {
      const row = review.rows.find(
        (r) => r.key === key && r.issue && !r.linked && !r.settled,
      );
      if (!row || !cmd.outcome || !row.choices.includes(cmd.outcome))
        throw new Invalid("Choose an available judgment.");
      values[root] = cmd.outcome;
      const basis =
        cmd.outcome === row.draft
          ? row.reason
          : cmd.outcome === row.B
            ? row.reasonB
            : row.reasonA;
      reason = row.label + " · " + basis;
      if (root === "0/decision") {
        review.replies.forEach(
          (reply, i) =>
            (values[i + 1 + "/decision"] = grade(reply.decision, cmd.outcome!)),
        );
      }
    }
    if (
      review.rulings.some((r) =>
        Object.keys(values).some((k) => r.values[k] !== undefined),
      )
    )
      throw new Invalid("Reopen the existing ruling first.");
    (state.rulings ??= []).push({
      key: root,
      values,
      revision: state.revision,
      version: state.version,
      at: event.at,
      reason,
    });
    event.label = "Human ruling";
    event.detail =
      Object.entries(values)
        .map(([k, v]) => k + " → " + v)
        .join(", ") +
      " · " +
      reason;
  } else if (action === "reopen") {
    const prior = review.rulings.find((r) => r.key === key);
    if (!prior) throw new Invalid("No ruling to reopen.");
    state.rulings = review.rulings.filter((r) => r !== prior);
    event.label = "Human ruling reopened";
    event.detail = "Returned " + prior.key + " to review. " + prior.reason;
  } else if (action === "approve") {
    if (!test.ready)
      throw new Invalid(
        "Resolve all outstanding checks and disagreements first.",
      );
    drafts(source, state).forEach(
      ({ answers, reason, evidence, changes }, item) => {
        for (const duty of source.duties) {
          const k = item + "/" + duty.id;
          const ruling = review.rulings.find((r) => r.values[k] !== undefined);
          if (ruling) {
            answers[duty.id] = ruling.values[k];
            changes[duty.id] = ruling.reason;
          }
        }
        const changed = Object.keys(changes).length > 0;
        state.reviews[item] = {
          answers,
          evidence,
          note: changed ? Object.values(changes).join(" ") : reason,
          changes,
          assisted: true,
          acceptedProposal: !changed,
          status: "verified",
          confirmed: source.duties.map((d) => d.id),
        };
      },
    );
    if (!project(source, state).ready) throw new Invalid("Review incomplete.");
    state.approved = true;
    event.label = "Human approval after two blind passes";
    event.detail =
      "Approved the expectation and all reply judgments for " + source.id + ".";
    event.accepted = structuredClone(state.reviews);
    event.checks = state.checks;
  } else if (action === "fix") {
    for (const fix of review.fixes)
      record({
        key: "check/" + fix.duty,
        choice: "fix",
        from: fix.before.op,
        to: fix.after.op,
        reason: fix.explanation,
      });
    applyFixes(source, state, event, review.rows[0].draft);
  } else {
    const row = review.rows.find(
      (r) => r.key === key && r.issue && !r.settled && !r.linked,
    );
    if (!row || action === "start" || row.calculated)
      throw new Invalid("This disagreement is unavailable.");
    event.item = row.item;
    if (action === "keep") {
      record({
        key: row.key,
        choice: action,
        from: row.draft,
        to: row.canA ? row.A : row.canB ? row.B : row.draft,
        reason: row.reason,
      });
      event.label = "Draft retained";
      event.detail = row.label + " · " + row.draft + " · " + row.reason;
    } else {
      if (row.reversal || row.votes.filter((v) => v.A !== v.B).length >= 2)
        throw new Invalid(
          "Settle this repeated disagreement with a human ruling.",
        );
      if (review.rulings.length)
        throw new Invalid("Reopen prior rulings before amending judgments.");
      if (!(action === "A" ? row.canA : row.canB))
        throw new Invalid("This judgment cannot be applied.");
      const to = row[action],
        reason = action === "A" ? row.reasonA : row.reasonB;
      record({ key: row.key, choice: action, from: row.draft, to, reason });
      if (row.item === 0 && row.duty === "decision") {
        for (const child of review.rows.filter(
          (r) => r.item && r.duty === "decision",
        )) {
          const next = grade(review.replies[child.item - 1].decision, to);
          if (next !== child.draft)
            record({
              key: child.key,
              choice: "linked",
              from: child.draft,
              to: next,
              reason: "Recomputed against the revised decision " + to + ".",
            });
        }
      }
      event.label = "Applied reviewer " + action + " suggestion";
      event.detail =
        row.label + " · " + row.draft + " → " + to + " · " + reason;
      event.revision = ++state.revision;
    }
  }
  state.log.push(event);
  return state;
}
