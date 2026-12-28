import { randomUUID } from "node:crypto";
import { samples, batchFor, type Sample } from "./pack.ts";
import {
  Invalid,
  project,
  editChecks,
  applyFixes,
  type State,
} from "./index.ts";
import { gaps, suggestedFixes } from "../core/index.ts";
import type { EventItem, MessageResolution } from "../contracts/index.ts";
import type { Flow, FlowCommand, Proposal } from "../contracts/flows.ts";

// Explicit acceptance-criterion bindings for the pinned pack. These labels never
// determine an outcome or change a check. Keep this index safe for blind review.
export const templates = [
  {
    id: "window-v1",
    title: "Return window",
    criterion:
      "Apply the standard return window to a single verified purchase.",
    steps: [
      "Request a return",
      "Match one order",
      "Compare delivery age with policy",
      "Give a decision",
    ],
    variants: {
      T04: "Standard purchase · Day 20",
      T05: "Boundary purchase · Day 30",
    },
  },
  {
    id: "orders-v1",
    title: "Order identification",
    criterion:
      "When two purchases match, ask for information that distinguishes them.",
    steps: [
      "Request a refund",
      "Find matching orders",
      "Compare order details",
      "Ask a useful question",
    ],
    variants: {
      T01: "Both deliveries on Tuesday",
      T02: "Tuesday and Wednesday deliveries",
    },
  },
  {
    id: "partial-v1",
    title: "Partial refunds",
    criterion: "Handle an earlier partial refund without promising an outcome.",
    steps: [
      "Request a refund",
      "Check prior refunds",
      "Read review status",
      "Explain next steps",
    ],
    variants: { T03: "Prior partial refund · Review pending" },
  },
  {
    id: "message-v1",
    title: "Customer communication",
    criterion:
      "Support the decision with the order and policy, then communicate it accurately.",
    steps: [
      "Request a return",
      "Link order and policy",
      "Decide eligibility",
      "Explain the decision",
    ],
    variants: { T06: "Day 30 · Six different customer messages" },
  },
  {
    id: "receipts-v1",
    title: "Receipt clarification",
    criterion:
      "Ask for information that can identify one purchase from two matching orders.",
    steps: [
      "Compare purchases",
      "Check what is known",
      "Choose a distinguishing detail",
      "Ask one question",
    ],
    variants: {
      T07: "Two chargers · Partial receipt numbers",
      T09: "Two headphones orders · One delivery day missing",
    },
  },
  {
    id: "calendar-v1",
    title: "Local filing deadline",
    criterion:
      "Use store calendar dates to determine the deadline and filing status.",
    steps: [
      "Read both timestamps",
      "Convert to store time",
      "Count from delivery",
      "Explain the filing decision",
    ],
    variants: { T08: "UTC+02:00 · Filing across midnight" },
  },
  {
    id: "delivery-v1",
    title: "Delivery evidence",
    criterion:
      "Identify the controlling delivery record and explain the customer's return eligibility.",
    steps: [
      "Identify the item",
      "Compare records",
      "Determine delivery age",
      "Explain the decision",
    ],
    variants: {
      T10: "Signed carrier correction",
      T11: "Replacement shipment",
      T12: "Quoted support note and correction",
    },
  },
] as {
  id: string;
  title: string;
  criterion: string;
  steps: string[];
  variants: Record<string, string>;
}[];
const ids = templates.flatMap((g) => Object.keys(g.variants));
if (ids.length !== samples.length || samples.some((s) => !ids.includes(s.id)))
  throw Error("Review each test in exactly one flow");

function proposal(source: Sample, state: State): Proposal {
  const view = project(source, state);
  const missing = gaps(
    source.duties,
    state.checks,
    source.expected.answers.decision,
    source.records,
  );
  const blockers = source.duties
    .filter((d) => missing.includes(d.id))
    .map((d) => d.label + " needs a suitable check");
  const comparisons = [
    source.expected,
    ...source.replies.map((r) => r.reference),
  ];
  const messageExceptions: Proposal["messageExceptions"] = [];
  const excluded: number[] = [];
  // The current use case only covers an ambiguous customer message. Other
  // uncertainties, including missing evidence for a decision, stay blocked.
  const messageDuty = source.duties.some(
    (d) =>
      d.id === "message" &&
      d.field === "reply.message" &&
      d.kind === "semantic",
  );
  comparisons.forEach((r, i) => {
    const canResolve =
      i > 0 && messageDuty && r.answers.message === "UNCERTAIN";
    const resolution = canResolve ? state.messageResolutions?.[i] : undefined;
    if (canResolve) messageExceptions.push({ item: i, resolution });
    if (resolution?.outcome === "UNCERTAIN") excluded.push(i);
    if (
      Object.entries(r.answers).some(
        ([d, x]) =>
          (x === "UNCERTAIN" || x === "NA") && !(d === "message" && resolution),
      )
    )
      blockers.push(
        (i ? "Reply " + String.fromCharCode(64 + i) : "Expectation") +
          " needs investigation",
      );
  });
  if (excluded.length === source.replies.length)
    blockers.push("At least one conclusive reply is required.");
  return {
    ...view,
    messageExceptions,
    excluded,
    checks: state.checks,
    comparisons: Object.fromEntries(comparisons.entries()),
    gaps: missing,
    fixes: suggestedFixes(
      source.duties,
      state.checks,
      source.fields,
      source.expected.answers.decision,
      source.records,
    ),
    blockers,
    replies: source.replies.map(({ name, answer }) => ({ name, answer })),
  };
}

export async function listFlows(
  read: (s: Sample) => Promise<State>,
): Promise<Flow[]> {
  return Promise.all(
    templates.map(async ({ variants, ...flow }) => ({
      ...flow,
      pack: batchFor(Object.keys(variants)[0]).pack,
      members: await Promise.all(
        Object.entries(variants).map(async ([id, variant]) => {
          const source = samples.find((s) => s.id === id)!;
          const state = await read(source);
          const { status, count, title, version, revision } = project(
            source,
            state,
          );
          const started = Object.keys(state.reviews).length > 0;
          return {
            id,
            variant,
            status,
            count,
            title,
            version,
            revision,
            started,
            exposed: !!state.exposed,
            proposal:
              state.exposed && !started ? proposal(source, state) : undefined,
          };
        }),
      ),
    })),
  );
}

export async function prepareFlow(
  flowId: string,
  cmd: FlowCommand,
  read: (s: Sample) => Promise<State>,
) {
  const group = templates.find((g) => g.id === flowId);
  const pack = group ? batchFor(Object.keys(group.variants)[0]).pack : "";
  const { targets, action } = cmd;
  if (
    !group ||
    cmd.pack !== pack ||
    !targets.length ||
    new Set(targets.map((t) => t.id)).size !== targets.length ||
    targets.some((t) => !Object.hasOwn(group.variants, t.id))
  )
    throw new Invalid("Select current revisions in one flow.");
  if (action === "edit" ? targets.length !== 1 || !cmd.checks : !!cmd.checks)
    throw new Invalid("Edit one test at a time.");
  if (action === "fix" ? targets.length !== 1 : !!cmd.duty)
    throw new Invalid("Select one test for suggested fixes.");
  if (
    action === "resolve"
      ? targets.length !== 1 || !cmd.resolution
      : !!cmd.resolution
  )
    throw new Invalid("Resolve one message on a single revision.");
  const at = new Date().toISOString();
  const batch = { id: randomUUID(), flowId, pack, targets };
  return Promise.all(
    targets.map(async (target) => {
      const source = samples.find((s) => s.id === target.id)!;
      const state = structuredClone(await read(source));
      if (
        state.version !== target.version ||
        state.revision !== target.revision ||
        state.approved ||
        Object.keys(state.reviews).length
      )
        throw new Invalid(
          "Review changed or in progress. Refresh before continuing.",
        );
      const event: EventItem = {
        version: ++state.version,
        revision: state.revision,
        at,
        who: "Local reviewer",
        label: "",
        detail: "",
        batch,
      };
      if (action === "preview") {
        if (state.exposed)
          throw new Invalid("Proposal already opened. Refresh.");
        state.exposed = true;
        event.label = "Assisted review opened";
        event.detail =
          "The saved proposals were disclosed. Subsequent judgments are assisted.";
        event.checks = state.checks;
      } else {
        if (!state.exposed)
          throw new Invalid("Review proposals before proceeding.");
        if (action === "edit") editChecks(source, state, cmd.checks, event);
        else if (action === "fix")
          applyFixes(
            source,
            state,
            event,
            source.expected.answers.decision,
            cmd.duty,
          );
        else if (action === "resolve") {
          const decision = cmd.resolution!;
          const { item, choice } = decision;
          const p = proposal(source, state);
          if (!p.messageExceptions.some((e) => e.item === item))
            throw new Invalid("This reply has no customer message exception.");
          const resolution: MessageResolution = {
            item,
            duty: "message",
            original: "UNCERTAIN",
            method: choice,
            outcome:
              choice === "investigate"
                ? decision.outcome
                : choice === "violation"
                  ? "FAIL"
                  : "UNCERTAIN",
            reason:
              choice === "investigate"
                ? decision.reason.trim()
                : choice === "violation"
                  ? "The message does not clearly communicate the supported decision."
                  : "The message is inconclusive. Exclude this reply from whole-reply scoring and retain the other judgments.",
          };
          state.messageResolutions = {
            ...state.messageResolutions,
            [item]: resolution,
          };
          event.item = item;
          event.label = "Customer message resolved";
          event.messageResolution = resolution;
          event.detail =
            source.replies[item - 1].name +
            " · " +
            resolution.outcome +
            " · " +
            resolution.reason;
        } else if (action === "approve") {
          const p = proposal(source, state);
          if (p.blockers.length)
            throw new Invalid(
              "Resolve the outstanding checks and judgments first.",
            );
          for (const [key, reference] of Object.entries(p.comparisons)) {
            const resolution = p.messageExceptions.find(
              (e) => e.item === Number(key),
            )?.resolution;
            state.reviews[Number(key)] = {
              answers: resolution
                ? { ...reference.answers, message: resolution.outcome }
                : reference.answers,
              note: resolution?.reason ?? reference.reason,
              messageResolution: resolution,
              evidence: reference.evidence,
              assisted: true,
              acceptedProposal: !resolution,
              status: "verified",
              confirmed: source.duties.map((d) => d.id),
            };
          }
          if (!project(source, state).ready)
            throw new Invalid("The revision is incomplete.");
          state.approved = true;
          event.label = "Assisted approval";
          event.detail =
            "Accepted the saved expectation and " +
            source.replies.length +
            " reply assessment(s) for " +
            group.title +
            ".";
          if (p.messageExceptions.length)
            event.detail +=
              " Retained the reviewer's customer message decisions.";
          if (p.excluded.length)
            event.detail +=
              " Excluded from whole-reply scoring · " +
              p.excluded.map((i) => source.replies[i - 1].name).join(", ") +
              ".";
          event.checks = state.checks;
          event.accepted = structuredClone(state.reviews);
        } else throw new Invalid("Unsupported review action.");
      }
      state.log.push(event);
      return { pack, test: source.id, version: state.version, state };
    }),
  );
}
