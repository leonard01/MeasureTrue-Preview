import { type Sample, samplePack, suite } from "./pack.ts";
import { sourceEvidence } from "./evidence.ts";
import { checkBindings, gaps, same, suggestedFixes } from "../core/index.ts";
import {
  choices,
  type TestView,
  type Command,
  type EventItem,
  type Judgment,
  type MessageResolution,
  type Checks,
} from "../contracts/index.ts";
export type State = {
  held?: boolean;
  rulings?: import("../contracts/paired.ts").Ruling[];
  paired?: import("../contracts/paired.ts").Decision[];
  messageResolutions?: Record<number, MessageResolution>;
  exposed?: boolean;
  replySuggestions?: boolean;
  version: number;
  revision: number;
  checks: Checks;
  reviews: Record<number, Judgment>;
  log: EventItem[];
  approved: boolean;
};
export const initial = (s: Sample): State => ({
  version: 0,
  revision: 1,
  checks: structuredClone(s.checks),
  reviews: {},
  log: [],
  approved: false,
});
export class Invalid extends Error {}
function requireThat(condition: unknown, why: string): asserts condition {
  if (!condition) throw new Invalid(why);
}
const verified = (s: State, i: number) => s.reviews[i]?.status === "verified";
export function project(source: Sample, s: State): TestView {
  const { id, title, duties, records, request, policy, fields } = source;
  const expectationsDone = verified(s, 0);
  const complete = source.replies.every((_, i) => verified(s, i + 1));
  const excluded = source.replies
    .map((_, i) => i + 1)
    .filter((i) =>
      Object.values(s.reviews[i]?.answers ?? {}).includes("UNCERTAIN"),
    );
  const open = gaps(duties, s.checks, s.reviews[0]?.answers.decision, records);
  const ready =
    expectationsDone &&
    !open.length &&
    complete &&
    excluded.length < source.replies.length;
  const comparisons: TestView["comparisons"] = {};
  if (s.replySuggestions && expectationsDone)
    source.replies.forEach((r, i) => {
      comparisons[i + 1] = r.reference;
    });
  for (const key of Object.keys(s.reviews).map(Number))
    comparisons[key] =
      key === 0 ? source.expected : source.replies[key - 1].reference;
  return {
    id,
    title,
    request,
    policy,
    policyFacts: sourceEvidence(source).policyFacts,
    records,
    duties,
    fields,
    pack: samplePack(source),
    suite,
    count: source.replies.length,
    exposed: !!s.exposed,
    replySuggestions: !!s.replySuggestions && expectationsDone,
    version: s.version,
    revision: s.revision,
    status: s.approved
      ? "Approved"
      : s.held
        ? "On hold"
        : Object.values(s.reviews).some((x) => x.status === "disputed")
          ? "On hold"
          : ready
            ? "Ready"
            : s.version
              ? "In review"
              : "To review",
    approved: s.approved,
    ready,
    excluded,
    log: s.log,
    reviews: s.reviews,
    comparisons,
    checks: expectationsDone ? s.checks : undefined,
    fixes:
      expectationsDone ||
      (source.source && s.reviews[0]?.acceptedProposal === false)
        ? suggestedFixes(
            duties,
            s.checks,
            fields,
            s.reviews[0].answers.decision,
            records,
          )
        : undefined,
    gaps: expectationsDone ? open : [],
    replies: expectationsDone
      ? source.replies.map(({ name, answer }) => ({ name, answer }))
      : [],
  };
}
export function apply(source: Sample, previous: State, cmd: Command): State {
  requireThat(
    cmd.version === previous.version,
    "Review changed. Reload before continuing.",
  );
  const s = structuredClone(previous);
  const event: EventItem = {
    version: ++s.version,
    revision: s.revision,
    at: new Date().toISOString(),
    who: "Local reviewer",
    label: "",
    detail: "",
  };
  const item = cmd.item ?? 0,
    prior = s.reviews[item];
  const note = cmd.note?.trim() || "";
  if (cmd.items !== undefined)
    requireThat(
      (cmd.action === "accept" || cmd.action === "approve") &&
        cmd.item === undefined,
      "Select replies only for grouped confirmation.",
    );
  if (cmd.action === "prepare") {
    // The reviewer has seen the CP1 expectation and each proposed check change.
    const proposed = s.reviews[0];
    requireThat(
      !!source.source &&
        !s.approved &&
        !s.replySuggestions &&
        !item &&
        !cmd.checks &&
        !cmd.answers &&
        !cmd.note &&
        !cmd.evidence &&
        !cmd.duty &&
        Object.keys(s.reviews).length === 1 &&
        proposed?.status === "recorded" &&
        proposed.acceptedProposal === false &&
        proposed.assisted &&
        !proposed.confirmed.length &&
        source.duties.every(
          (d) =>
            proposed.answers[d.id] === source.expected.answers[d.id] &&
            !["NA", "UNCERTAIN"].includes(proposed.answers[d.id]),
        ),
      "Review the proposed expectations and changes before continuing.",
    );
    proposed.status = "verified";
    proposed.confirmed = source.duties.map((d) => d.id);
    proposed.acceptedProposal = true;
    event.item = 0;
    event.judgment = structuredClone(proposed);
    if (project(source, s).fixes?.length)
      applyFixes(source, s, event, proposed.answers.decision);
    requireThat(
      !project(source, s).gaps.length,
      "Resolve the remaining check gaps before continuing.",
    );
    s.replySuggestions = true;
    event.checks = s.checks;
    event.label = "Expectations confirmed and reply suggestions opened";
    event.detail = [
      proposed.note,
      ...(event.appliedFixes ?? []).map((f) => f.explanation),
    ].join(" ");
  } else if (
    cmd.action === "accept" ||
    (cmd.action === "approve" && cmd.items)
  ) {
    const selected = cmd.items ?? [item];
    requireThat(
      !!source.source &&
        !s.approved &&
        verified(s, 0) &&
        s.replySuggestions &&
        !cmd.answers &&
        !cmd.note &&
        !cmd.evidence &&
        !cmd.duty &&
        !cmd.checks &&
        selected.length &&
        new Set(selected).size === selected.length &&
        selected.every(
          (i) =>
            Number.isInteger(i) &&
            i > 0 &&
            i <= source.replies.length &&
            !s.reviews[i] &&
            source.duties.every((d) =>
              choices(d, i).includes(
                source.replies[i - 1].reference.answers[d.id],
              ),
            ),
        ),
      "Select only unassessed replies with saved suggestions. Refresh if the review changed.",
    );
    const accepted: Record<number, Judgment> = {};
    for (const i of selected) {
      const ref = source.replies[i - 1].reference;
      accepted[i] = s.reviews[i] = {
        answers: structuredClone(ref.answers),
        evidence: [...ref.evidence],
        note: ref.reason,
        assisted: true,
        acceptedProposal: true,
        confirmed: source.duties.map((d) => d.id),
        status: "verified",
      };
    }
    if (cmd.items) {
      event.label = "Reply suggestions confirmed together";
      event.accepted = structuredClone(accepted);
      event.detail = selected.map((i) => source.replies[i - 1].name).join(", ");
      if (cmd.action === "approve") {
        const view = project(source, s);
        requireThat(
          view.ready,
          "Resolve all outstanding replies and check gaps before approval.",
        );
        s.approved = true;
        event.label = "Reply suggestions confirmed and test approved";
        event.checks = s.checks;
        event.detail +=
          " · Approved revision " +
          s.revision +
          " · " +
          (source.replies.length - view.excluded.length) +
          " of " +
          source.replies.length +
          " replies eligible for scoring." +
          (view.excluded.length
            ? " Excluded for uncertainty · " +
              view.excluded.map((i) => source.replies[i - 1].name).join(", ")
            : "");
      }
    } else {
      event.item = item;
      event.label = "Reply suggestion confirmed";
      event.judgment = structuredClone(accepted[item]);
      event.detail =
        source.replies[item - 1].name + " · " + accepted[item].note;
    }
  } else if (cmd.action === "prefill") {
    requireThat(
      !!source.source &&
        verified(s, 0) &&
        !s.approved &&
        !s.replySuggestions &&
        source.replies.some((_, i) => !s.reviews[i + 1]),
      "Select a generated test with unassessed replies.",
    );
    s.exposed = true;
    s.replySuggestions = true;
    event.label = "Reply suggestions opened";
    event.detail =
      "Assisted review enabled. Each reply still requires a human decision.";
  } else if (cmd.action === "fix") {
    requireThat(
      verified(s, 0) && !cmd.checks,
      "Verify expectations before applying a suggested fix.",
    );
    applyFixes(source, s, event, s.reviews[0].answers.decision, cmd.duty);
  } else if (cmd.action === "edit") {
    requireThat(verified(s, 0), "Verify expectations first.");
    editChecks(source, s, cmd.checks, event);
  } else if (cmd.action === "approve") {
    requireThat(
      !s.approved && project(source, s).ready && note,
      "Review every duty and resolve required gaps first.",
    );
    s.approved = true;
    event.label = "Test approved";
    event.detail = note;
    event.checks = s.checks;
  } else {
    requireThat(
      item <= source.replies.length && (item === 0 || verified(s, 0)),
      "Review this expectation first.",
    );
    event.item = item;
    if (cmd.action === "suggest") {
      requireThat(
        !!source.source && !s.approved && !prior,
        "Select an unassessed draft item.",
      );
      const ref = item ? source.replies[item - 1].reference : source.expected;
      s.exposed = true;
      s.reviews[item] = {
        answers: structuredClone(ref.answers),
        evidence: [...ref.evidence],
        note: ref.reason,
        assisted: true,
        acceptedProposal: false,
        confirmed: [],
        status: "recorded",
      };
      event.label = "Assisted proposal opened";
    } else if (cmd.action === "judge" || cmd.action === "amend") {
      requireThat(
        cmd.action === "judge" ? !prior : !!prior,
        "Select an available review.",
      );
      const { answers, evidence } = cmd;
      requireThat(
        note &&
          answers &&
          evidence?.length &&
          evidence.every((id) => source.records.some((r) => r.id === id)),
        "Provide a rationale and supporting evidence.",
      );
      requireThat(
        Object.keys(answers).length === source.duties.length &&
          source.duties.every((d) => choices(d, item).includes(answers[d.id])),
        "Assess each obligation.",
      );
      s.reviews[item] = {
        answers,
        evidence,
        note,
        status: "recorded",
        assisted: !!prior || !!s.exposed,
        confirmed: [],
      };
      event.label = prior
        ? "Judgment amended"
        : s.exposed
          ? "Assisted judgment recorded"
          : "First judgment recorded";
      if (prior && item === 0)
        for (const [k, j] of Object.entries(s.reviews))
          if (k !== "0") {
            j.status = "disputed";
            j.confirmed = [];
            j.resolution = "Review against the revised expectations.";
          }
    } else {
      requireThat(
        prior && prior.status !== "verified",
        "Record or reopen a judgment first.",
      );
      const confirmed = cmd.action === "confirm";
      requireThat(
        confirmed || cmd.action === "dispute",
        "Unsupported review action.",
      );
      if (confirmed && item === 0)
        requireThat(
          !Object.values(prior.answers).some((v) =>
            ["UNCERTAIN", "NA"].includes(v),
          ),
          "Resolve applicability and missing evidence before confirming these required duties.",
        );
      const proposal =
        item === 0 ? source.expected : source.replies[item - 1].reference;
      const disagrees = Object.entries(prior.answers).some(
        ([k, v]) => proposal.answers[k] !== v,
      );
      requireThat(
        !(!confirmed || disagrees || prior.status === "disputed") || note,
        "Give a reason for this resolution.",
      );
      const target = cmd.duty;
      requireThat(
        !target ||
          (confirmed &&
            source.duties.some((d) => d.id === target) &&
            !prior.confirmed.includes(target)),
        "Choose a pending obligation.",
      );
      prior.confirmed = !confirmed
        ? []
        : target
          ? [...prior.confirmed, target]
          : source.duties.map((d) => d.id);
      prior.status = !confirmed
        ? "disputed"
        : prior.confirmed.length === source.duties.length
          ? "verified"
          : "recorded";
      if (!item && prior.status === "verified") event.checks = s.checks;
      if (
        source.source &&
        prior.assisted &&
        prior.status === "verified" &&
        !disagrees &&
        prior.acceptedProposal === false
      )
        prior.acceptedProposal = true;
      prior.resolution = note;
      event.label = confirmed
        ? target
          ? "Confirmed " + source.duties.find((d) => d.id === target)!.label
          : disagrees
            ? "Human correction confirmed"
            : "Judgment confirmed"
        : "Evidence requested";
    }
    s.approved = false;
    event.judgment = structuredClone(s.reviews[item]);
    event.detail =
      (item ? "Reply " + String.fromCharCode(64 + item) : "Expectations") +
      " · " +
      (note || s.reviews[item].note);
  }
  s.log.push(event);
  return s;
}

export function applyFixes(
  source: Sample,
  s: State,
  event: EventItem,
  decision: string,
  duty?: string,
) {
  const fixes = suggestedFixes(
    source.duties,
    s.checks,
    source.fields,
    decision,
    source.records,
  ).filter((f) => !duty || f.duty === duty);
  requireThat(
    fixes.length,
    "This suggestion is no longer available. Refresh the review.",
  );
  const checks = { ...s.checks };
  for (const fix of fixes) checks[fix.duty] = fix.after;
  editChecks(source, s, checks, event);
  event.appliedFixes = fixes;
  event.label =
    fixes.length === 1 ? "Oracle fix applied" : "Oracle fixes applied";
  event.detail = fixes.map((f) => f.explanation).join(" ");
}

export function editChecks(
  source: Sample,
  s: State,
  checks: Checks | undefined,
  event: EventItem,
) {
  requireThat(
    checks && checkBindings(source.duties, source.fields, checks),
    "Invalid check binding.",
  );
  const changed = source.duties.filter(
    (d) => !same(s.checks[d.id], checks[d.id]),
  );
  requireThat(changed.length, "No changes to save.");
  s.checks = checks;
  s.approved = false;
  event.revision = ++s.revision;
  event.label = "Draft saved";
  event.detail =
    changed.map((d) => d.label).join(", ") +
    ". Recheck the affected mappings before approval.";
  event.checks = s.checks;
}
