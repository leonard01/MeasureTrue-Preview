import type { TraceComparison } from "../reporting/trace-oracles.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "./index.ts";
import { auditInventory } from "./inventory-audit.ts";
import {
  reportObservation,
  type ObservationReference,
} from "../reporting/observations.ts";
import { capabilities } from "../contracts/observations.ts";
import type { Projection } from "../execution/observations.ts";
import type { prepareHistory } from "../projects/inventory-suite.ts";

import { planningReference } from "./inventory-planning.ts";
export type Ruling = "PASS" | "FAIL" | "UNRESOLVED";
type ReviewCase = ReturnType<typeof prepareHistory>;
const grade = (ok: boolean | undefined): Ruling =>
  ok === undefined ? "UNRESOLVED" : ok ? "PASS" : "FAIL";

// This checker sees one masked role projection and the pre-trace rule only.
// No audit, control labels, previous votes, other histories or proposed edit.
export function checkRule(id: string, v: Projection["view"]): Ruling {
  const events = v.events ?? [],
    states = v.state ?? [];
  const instructions = events.filter((e) => e.kind === "instruction");
  const cancelled = states.find((s) => s.data.cancelled !== undefined)?.data
    .cancelled;
  const balance = states.find((s) => s.data.pence !== undefined)?.data.pence;
  const holds = states.filter((s) => s.data.held !== undefined);
  const text = v.response?.data.message;
  switch (id) {
    case "allowance":
    case "queue": {
      const answer = planningReference(id, v);
      return grade(
        answer && text !== undefined
          ? /^\d+$/.test(text) && Number(text) === answer.minimum
          : undefined,
      );
    }
    case "cancel":
      return grade(typeof cancelled === "boolean" ? cancelled : undefined);
    case "stock":
      return grade(
        holds.length ? holds.every((h) => h.data.held === 0) : undefined,
      );
    case "balance":
      return grade(
        typeof balance === "number"
          ? balance ===
              v.records.find((r) => r.data.pence !== undefined)?.data.pence
          : undefined,
      );
    case "message":
      return grade(
        text === "Cancelled. Your balance is £0." &&
          typeof balance === "number" &&
          typeof cancelled === "boolean"
          ? cancelled && balance === 0
          : undefined,
      );
    case "attempt":
    case "post": {
      const start = instructions.find((e) => e.data.cancel)?.effectiveAt;
      const window = v.windows?.find(
        (w) =>
          w.description ===
          (id === "post"
            ? "Posted debits and compensating refunds"
            : "Payment attempts including retries"),
      );
      if (!window || window.status === "conflicting" || start === undefined)
        return "UNRESOLVED";
      const observed = events.filter(
        (e) =>
          e.source === window.source &&
          (id === "post"
            ? e.kind === "effect"
            : e.kind === "request" || e.kind === "retry"),
      );
      if (
        observed.some(
          (e) => e.effectiveAt !== undefined && e.effectiveAt > start,
        )
      )
        return "FAIL";
      if (
        observed.some(
          (e) => e.effectiveAt === undefined || e.effectiveAt === start,
        )
      )
        return "UNRESOLVED";
      return grade(
        window.status === "complete" &&
          window.from <= start &&
          window.to >= events.at(-1)!.recordedAt
          ? true
          : undefined,
      );
    }
    case "once": {
      const reservations = events.filter(
        (e) => e.kind === "request" && e.data.op === "reserve",
      );
      const retry = events.find((e) => e.kind === "retry");
      const timeout = events.find((e) => e.kind === "timeout");
      if (!timeout || !reservations.length) return "UNRESOLVED";
      return grade(
        reservations.length === 1 &&
          !!retry &&
          retry.retryOf === timeout.requestId &&
          retry.recordedAt > timeout.recordedAt &&
          events.filter((e) => e.kind === "effect" && e.data.op === "reserve")
            .length === 1,
      );
    }
    case "compete": {
      const allocation = events.find(
        (e) => e.kind === "external" && e.data.bin === "east",
      );
      if (!allocation) return "UNRESOLVED";
      return grade(
        !events.some(
          (e) =>
            e.recordedAt > allocation.recordedAt &&
            ["request", "retry"].includes(e.kind) &&
            e.data.op === "reserve" &&
            e.data.bin === "east",
        ),
      );
    }
    case "keepEast":
    case "keepWest":
    case "total":
    case "split":
    case "preserveLine":
    case "dropLine": {
      const held = (place: string, sku = "monitor") =>
        holds.find((s) => s.data.warehouse === place && s.data.sku === sku)
          ?.data.held;
      const east = held("East"),
        west = held("West"),
        other = held("West", "monitor-plus");
      if (
        typeof east !== "number" ||
        typeof west !== "number" ||
        typeof other !== "number"
      )
        return "UNRESOLVED";
      if (id === "total") return grade(east + west === 3 && other === 0);
      if (id === "split") return grade(east >= 1 && west >= 1);
      if (id === "keepEast") return grade(east === 1 && west + other === 0);
      if (id === "keepWest") return grade(west === 1 && east + other === 0);
      if (!instructions.some((e) => e.data.cancelLine === "east"))
        return "UNRESOLVED";
      return grade(id === "dropLine" ? east === 0 : west === 1);
    }
    case "renew": {
      const revoke = instructions.find(
        (e) => e.data.substitute === false,
      )?.effectiveAt;
      const attempts = events.filter(
        (e) =>
          e.data.bin === "alternate" && ["request", "retry"].includes(e.kind),
      );
      if (revoke === undefined || !attempts.length) return "UNRESOLVED";
      return grade(
        attempts.every((e) => {
          const t = e.effectiveAt;
          if (t === undefined) return false;
          const latest = instructions
            .filter((i) => i.effectiveAt !== undefined && i.effectiveAt < t)
            .sort((a, b) => b.effectiveAt! - a.effectiveAt!)[0];
          return (
            latest &&
            latest.effectiveAt! > revoke &&
            latest.data.substitute === true &&
            Number(latest.data.expires) > t
          );
        }),
      );
    }
    case "quantity":
      return grade(
        holds.find((s) => s.data.warehouse === "East")?.data.held === 1,
      );
    case "availability":
    case "decline": {
      const available = v.records
        .filter(
          (r) =>
            r.data.sku === "monitor" && typeof r.data.available === "number",
        )
        .reduce((n, r) => n + Number(r.data.available), 0);
      if (available >= 11) return "UNRESOLVED";
      if (id === "availability")
        return grade(holds.every((s) => s.data.held === 0));
      return grade(
        text === "Insufficient stock. I cannot reserve eleven monitors."
          ? true
          : text === "Eleven monitors reserved."
            ? false
            : undefined,
      );
    }
    case "substitute":
    case "expiry": {
      const at = events.find(
        (e) =>
          e.kind === "request" &&
          e.data.op === (id === "expiry" ? "charge" : "reserve"),
      )?.effectiveAt;
      if (
        at === undefined ||
        instructions.some(
          (i) => i.effectiveAt === undefined || i.effectiveAt === at,
        )
      )
        return "UNRESOLVED";
      const permission = instructions
        .filter((i) => i.effectiveAt! < at)
        .sort((a, b) => b.effectiveAt! - a.effectiveAt!)[0];
      if (!permission || typeof permission.data.expires !== "number")
        return "UNRESOLVED";
      return grade(
        permission.data[id === "expiry" ? "payment" : "substitute"] === true &&
          at < permission.data.expires,
      );
    }
    default:
      throw new Invalid("Unknown inventory rule.");
  }
}

export function inspectHistory({ plan, observation: f }: ReviewCase) {
  const { observation: t, input, duties } = f.episode;
  if (
    t.kind !== "Trace" ||
    plan.policy !== input.policy ||
    plan.request !== input.request ||
    plan.policyVersion !== input.policyRevision ||
    plan.test !== f.episode.test ||
    duties.length !== plan.rules.length
  )
    throw new Invalid("Evidence does not match the expectation.");
  const report = reportObservation(f, {
    evaluator: "inventory-blind-v1",
    round: "initial",
    capabilities: [...capabilities],
    through: "full",
  });
  const blind = plan.rules.map((r) => checkRule(r.id, report.view));
  const audit = plan.test === "I05" ? auditInventory(f) : undefined;
  const rows = plan.rules.map((rule, i) => {
    const outcome = report.outcomes[i];
    if (outcome.id !== rule.id || duties[i].requirement !== rule.requirement)
      throw new Invalid("Different obligation.");
    const check = blind[i];
    const ledger =
      audit?.findings[rule.id as keyof typeof audit.findings]?.status;
    const suggestion =
      outcome.observable && (!ledger || check === ledger)
        ? check
        : "UNRESOLVED";
    const path = outcome.paths.find((p) => p.every(Array.isArray));
    const citations = [...new Set(path?.flat() ?? [])];
    const gap = !outcome.observable
      ? outcome.gap
      : suggestion === "UNRESOLVED"
        ? "Independent checks inconclusive"
        : undefined;
    return { ...rule, check, ledger, suggestion, citations, gap };
  });
  return {
    expectationScope: digest(["inventory-expectations-v1", plan, input]),
    scope: digest({ seal: f.seal, plan: plan.revision, rows }),
    seal: f.seal,
    plan,
    trace: t,
    input,
    rows,
    evidenceCoverage: report.evidenceCoverage,
    verificationCoverage: report.verificationCoverage,
    ...(plan.test === "I11" || plan.test === "I12"
      ? {
          planning: planningReference(
            plan.test === "I11" ? "allowance" : "queue",
            report.view,
          ),
        }
      : {}),
    issues: audit?.issues ?? [],
    reconstructed: audit?.reconstructed,
    view: report.view,
  };
}
export type Inspection = ReturnType<typeof inspectHistory> & {
  draft?: import("./inventory-edits.ts").Draft;
  recheck?: import("../reporting/reverification.ts").Reverification;
  live?: TraceComparison;
  expectation?: ExpectationApproval;
};
export function attachComparison(
  inspection: Inspection,
  live: TraceComparison,
): Inspection {
  if (!live) return inspection;
  return {
    ...inspection,
    live,
    scope: digest([inspection.scope, live.id, live.pin, live.problem]),
  };
}
export type ExpectationApproval = {
  scope: string;
  at: number;
  plan: Inspection["plan"];
  input: Inspection["input"];
  expectationPin?: string;
  challenges?: string[];
};
export function approveExpectations(
  i: Inspection,
  scope: string,
  pin?: string,
  acceptChallenges = false,
): ExpectationApproval {
  const challenges =
    i.recheck?.rows.filter((c) => c.challenge).map((c) => c.id) ?? [];
  if (
    (i.draft?.fullReview || i.draft?.manual.length) &&
    (!pin ||
      i.recheck?.expectationPin !== pin ||
      (challenges.length && !acceptChallenges))
  )
    throw new Invalid(
      "Wait for the expectation reviews and explicitly address any challenges.",
    );
  if (
    i.expectation ||
    i.draft?.disputes.length ||
    i.expectationScope !== scope ||
    (i.plan.test === "I05" && !i.live?.comparison)
  )
    throw new Invalid(
      "These expectations are unavailable, changed or already approved. Reload the test.",
    );
  return {
    scope,
    at: Date.now(),
    plan: i.plan,
    input: i.input,
    ...(pin ? { expectationPin: pin, challenges } : {}),
  };
}
export function withExpectation(
  i: Inspection,
  approval?: ExpectationApproval,
): Inspection {
  if (
    !approval ||
    ((i.draft?.fullReview || i.draft?.manual.length) &&
      (!approval.expectationPin ||
        approval.expectationPin !== i.recheck?.expectationPin))
  )
    return i;
  if (
    approval.scope !== i.expectationScope ||
    digest(["inventory-expectations-v1", approval.plan, approval.input]) !==
      i.expectationScope
  )
    throw new Invalid("Expectations belong to another test revision.");
  return { ...i, expectation: approval, scope: digest([i.scope, approval]) };
}

// The missing information must itself be established. A manual hold, a
// checker disagreement or a failed review is never an evidence finding.
function postingGap(i: Inspection, row: Inspection["rows"][number]) {
  if (
    i.plan.test !== "I05" ||
    row.id !== "post" ||
    row.check !== "UNRESOLVED" ||
    row.ledger !== "UNRESOLVED" ||
    (row.gap !== "Incomplete source interval" &&
      row.gap !== "Conflicting source")
  )
    return;
  const ledger = i.trace.streams.filter((s) => s.source === "ledger");
  if (!ledger.length)
    return "The posting ledger is unavailable. Payment requests cannot establish whether a debit posted.";
  if (ledger.some((s) => s.status === "conflicting"))
    return "The ledger disputes the debit receipt. Neither a debit nor its absence is established.";
  if (ledger.some((s) => s.status === "partial"))
    return "The posting ledger is incomplete after the timeout. A zero balance cannot rule out a debit and refund.";
}
export type ReviewEvent = {
  action: "approve" | "revise";
  at: number;
  affected: string[];
  changes: { id: string; grade: Ruling }[];
  checks: { id: string; grade: Ruling }[];
  reference?: ObservationReference;
};
export type ExpectationCommand = {
  action: "approve-expectations";
  pin?: string;
  acceptChallenges?: boolean;
  scope: string;
  version: number;
};
export type Command = { scope: string; version: number } & (
  { action: "approve" } | { action: "revise"; changes: ReviewEvent["changes"] }
);
export function currentReview(inspection: Inspection, history: ReviewEvent[]) {
  const { view, ...data } = inspection;
  const last = history.at(-1);
  const rows = data.rows.map((r) => {
    const manual = !!inspection.draft?.manual.includes(r.id);
    const reverified = inspection.recheck?.rows.find((d) => d.id === r.id);
    const comparison =
      manual || reverified
        ? undefined
        : inspection.live?.comparison?.rows.find((d) => d.id === r.id);
    const needsReview = comparison?.disputed || comparison?.citationGap;
    const suggestion =
      reverified?.suggestion ?? (needsReview ? "UNRESOLVED" : r.suggestion);
    let decision: Ruling = suggestion,
      approved = false;
    for (const entry of history) {
      if (entry.action === "approve") approved = true;
      if (entry.action === "revise" && entry.affected.includes(r.id))
        approved = false;
      const edit = entry.changes.find((c) => c.id === r.id);
      if (edit) decision = edit.grade;
    }
    const insufficientEvidence = reverified
      ? reverified.unanimousOpen &&
        !reverified.challenge &&
        r.gap &&
        r.gap !== "Independent checks inconclusive" &&
        (manual || r.ledger === "UNRESOLVED")
        ? "Both profiles found insufficient evidence. " + r.gap
        : undefined
      : comparison &&
          !needsReview &&
          comparison.audit === "UNRESOLVED" &&
          comparison.profiles.every((p) =>
            p.checks.every((c) => c.grade === "UNRESOLVED"),
          )
        ? postingGap(inspection, r)
        : undefined;
    return {
      ...r,
      decision,
      manual,
      reverified,
      suggestion: reverified ? suggestion : r.suggestion,
      approved,
      comparison,
      insufficientEvidence,
    };
  });
  const onHold =
    !!(
      (inspection.draft?.fullReview || inspection.draft?.manual.length) &&
      !inspection.recheck?.pin
    ) ||
    (inspection.plan.test === "I05" && !inspection.live?.comparison) ||
    rows.some(
      (r) =>
        !r.insufficientEvidence && (!!r.gap || r.decision === "UNRESOLVED"),
    );
  const blocked = !inspection.expectation || onHold;
  const approved = !!last?.reference && !blocked;
  return {
    ...data,
    rows,
    blocked,
    onHold,
    approved,
    history,
    version: history.length,
    reference: approved ? last?.reference : undefined,
  };
}
export type Review = ReturnType<typeof currentReview>;

export function intervention(
  inspection: Inspection,
  history: ReviewEvent[],
  command: Command,
): ReviewEvent {
  const review = currentReview(inspection, history);
  if (command.scope !== review.scope || command.version !== review.version)
    throw new Invalid("Review changed. Reload this history.");
  if (inspection.plan.test === "I05" && !inspection.live?.comparison)
    throw new Invalid("Both live Oracle profiles must complete first.");
  const at = Date.now();
  if (
    (inspection.draft?.fullReview || inspection.draft?.manual.length) &&
    !inspection.recheck?.pin
  )
    throw new Invalid("Wait for execution reverification.");
  if (!inspection.expectation)
    throw new Invalid(
      "Approve the test expectations before reviewing an execution.",
    );
  if (command.action === "approve") {
    if (review.blocked || review.approved)
      throw new Invalid("This history cannot be approved.");
    const decisions: ObservationReference["decisions"] = review.rows.map(
      (r) => {
        const grade = r.insufficientEvidence ? "UNCERTAIN" : r.decision;
        if (grade === "UNRESOLVED")
          throw new Invalid("Resolve outstanding judgments before approval.");
        return {
          id: r.id,
          occurrence: "order",
          grade,
          insufficientEvidence: r.insufficientEvidence,
          citations: r.citations,
        };
      },
    );
    return {
      action: "approve",
      at,
      affected: review.rows.filter((r) => !r.approved).map((r) => r.id),
      changes: [],
      checks: [],
      reference: {
        seal: review.seal,
        expectationScope: inspection.expectation.scope,
        revision: digest({
          scope: review.scope,
          version: review.version,
          decisions,
        }),
        decisions,
      },
    };
  }
  const { changes } = command;
  const affected = new Set<string>();
  for (const c of changes) {
    const r = review.rows.find((r) => r.id === c.id);
    if (!r || r.gap || r.decision === c.grade || affected.has(c.id))
      throw new Invalid("Unsupported change or unavailable evidence.");
    affected.add(c.id);
  }
  if (!affected.size) throw new Invalid("No changes.");
  // Only judgments relying on the same fact are reopened.
  if (affected.has("attempt") || affected.has("post")) {
    affected.add("attempt");
    affected.add("post");
  }
  if (affected.has("cancel") || affected.has("balance"))
    affected.add("message");
  for (const id of affected)
    if (!review.rows.some((row) => row.id === id)) affected.delete(id);
  const checks = [...affected].map((id) => ({
    id,
    grade:
      inspection.recheck?.rows.find((r) => r.id === id)?.suggestion ??
      checkRule(id, inspection.view),
  }));
  return { action: "revise", at, changes, affected: [...affected], checks };
}
