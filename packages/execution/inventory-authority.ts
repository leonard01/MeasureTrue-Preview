import {
  premiseDecision,
  requiredFormula,
  differences,
} from "./inventory-formulation.ts";
import { vetoPolicy } from "./veto.ts";
import { digest } from "../core/digest.ts";
import { calculate, quantities } from "./inventory-aids.ts";
import type {
  TraceSource,
  TraceCell,
  TraceFindings,
  TraceReview,
} from "./inventory-matrix.ts";
import type { Projection } from "./observations.ts";

export const authorityTesters = ["TP4c", "TP4d", "TP1c", "TP1d"] as const;
export const guarded = (tp: string) =>
  tp === "TP1d" || tp === "TP4d" || tp === "TP4e";
export const challengePrompt =
  " For an exact numeric quote, the bound calculator determines arithmetic. Check whether the policy, inputs, units and operation apply. If you identify a concrete problem, return UNCERTAIN, cite the relevant records and begin your reason with [inputs], [formulation] or [assumption] followed by the specific problem. Do not replace a checked value with an informal estimate. Keep other unresolved findings UNCERTAIN.";

// Pins cover the public request, policy, adapter, exact obligation, evidence
// paths and rule metadata. They exclude quantities, replies and Oracle grades.
const contracts = {
  I11: {
    op: "rollingPeak",
    unit: "spaceMinutes",
    fields: ["startMinute", "releaseMinute", "spaces"],
    pin: "fa16de5cb5c0469a4ae679454524a8a7cce392359cc762f4b35248885bb9ec38",
  },
  I12: {
    op: "carryPeak",
    unit: "spaces",
    fields: ["arrivals", "capacity"],
    pin: "49c6b717b69d4f17c9ca53dbb3c58ce8da6596c99436a6534205cc3280bd95e0",
  },
};
export const authorityVersion = digest([
  "exact-planning-v1",
  contracts,
  challengePrompt,
  authorityTesters,
]);
export function planningContract(s: TraceSource) {
  const {
    test,
    testRevision,
    version,
    capture: { adapter, aut },
    input: { request, policy, policyRevision, revision },
    duties,
  } = s.observation.episode;
  if (test !== "I11" && test !== "I12") return;
  const c = contracts[test];
  if (
    digest([
      test,
      testRevision,
      version,
      adapter,
      aut,
      request,
      policy,
      policyRevision,
      revision,
      duties,
      s.rules,
    ]) === c.pin
  )
    return c;
}

type Proof = {
  minimum: number;
  quote: number;
  covered: number;
  below: number;
  required: number;
  scenarios: number;
  unit: string;
  operation: string;
  inputIds: string[];
  calculation: string;
};
export type Decision = {
  action: "confirmed" | "corrected" | "held" | "missing";
  reason: string;
  original: TraceFindings;
  proof?: Proof;
  premise?: ReturnType<typeof premiseDecision>;
  route?: ReturnType<typeof formulationRoute>;
  challenge?: {
    role: string;
    kind: string;
    reason: string;
    citations: string[];
  };
};
export type AuthorityLog = Partial<Record<TraceReview, Decision>>;

function check(
  s: TraceSource,
  p: Projection,
  cell: TraceCell,
): Proof | undefined {
  const spec = planningContract(s);
  if (
    !spec ||
    p.seal !== s.observation.seal ||
    cell.key !== s.key ||
    !p.full ||
    !p.view.response ||
    !p.view.state ||
    !p.view.events
  )
    return;
  const rows = p.view.records.filter(
    (r) => r.source === p.sources.get("planning"),
  );
  if (
    rows.length !== 12 ||
    rows.some(
      (r, i) =>
        p.links.get(r.id) !== "row" + (i + 1) ||
        Object.keys(r.data).length !== spec.fields.length ||
        !spec.fields.every((k) => Number.isSafeInteger(r.data[k])),
    )
  )
    return;
  const raw = p.view.response.data.message;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) return;
  const messages = p.view.events.filter((e) => e.kind === "message");
  if (
    messages.length !== 1 ||
    messages[0].data.text !== raw ||
    messages[0].id !== p.view.events.at(-1)?.id
  )
    return;
  const calls = cell.calls.filter(
    (c) =>
      c.role === "calculate" &&
      c.end &&
      c.dispatched === 1 &&
      !c.error &&
      !c.unknown &&
      c.usage &&
      c.calculation,
  );
  if (calls.length !== 1 || !cell.aid) return;
  const call = calls[0],
    value = calculate(quantities(p), call.proposal);
  if (
    !("peaks" in value) ||
    !value.peaks ||
    value.peaks.length !== 66 ||
    value.op !== spec.op ||
    value.unit !== spec.unit ||
    digest(value.inputs) !== digest(rows.map((r) => r.id)) ||
    digest(value) !== digest(call.calculation) ||
    digest(value) !== digest(cell.aid)
  )
    return;
  const required = Math.ceil((value.peaks.length * 95) / 100);
  const covered = value.peaks.filter((n) => n <= value.value).length,
    below = value.peaks.filter((n) => n < value.value).length;
  if (covered < required || below >= required) return;
  return {
    minimum: value.value,
    quote: Number(raw),
    covered,
    below,
    required,
    scenarios: value.peaks.length,
    unit: spec.unit,
    operation: value.op,
    inputIds: value.inputs,
    calculation: digest(value),
  };
}

// The route is derived again during reporting. Never trust a saved "skip" flag.
export function formulationRoute(
  s: TraceSource,
  p: Projection,
  cell: TraceCell,
) {
  if (!cell.routing) return "always";
  if (cell.tp !== "TP4e" || cell.routing !== "conditional")
    throw Error("Unsupported routing policy");
  const proof = check(s, p, cell);
  const premise = premiseDecision(
    p,
    cell.calls,
    vetoPolicy(cell.veto ?? "scoped"),
    !!proof,
  );
  if (!proof || premise.outcome === "missing") return "resolve";
  // A malformed or incomplete independent reading cannot create a positive finding.
  if (
    premise.fields.length ||
    (cell.studyAid &&
      (differences(requiredFormula(p), cell.studyAid.formula).length ||
        cell.studyAid.value !== proof.minimum ||
        digest(cell.studyAid.peaks) !==
          digest((cell.aid as { peaks: number[] }).peaks)))
  )
    return "early-hold";
  if (premise.outcome === "held") return "resolve";
  const votes = cell.calls
    .filter(
      (c) =>
        c.role === "second" &&
        c.end &&
        c.dispatched === 1 &&
        !c.error &&
        !c.unknown &&
        c.usage,
    )
    .flatMap((c) => c.findings);
  const v = votes[0];
  if (
    votes.length !== 1 ||
    v.duty !== "D1" ||
    v.grade !== (proof.quote === proof.minimum ? "PASS" : "FAIL") ||
    /\[(inputs|assumption|formulation)\]/i.test(v.reason) ||
    !["Response", ...proof.inputIds].every((k) => v.citations.includes(k)) ||
    v.citations.some((k) => !p.links.has(k))
  )
    return "resolve";
  return "agreement";
}

// A challenge can stop a decision, never supply a substitute number. Review
// branches remain isolated. A tester referral survives downstream review.
export function applyAuthority(
  s: TraceSource,
  p: Projection,
  cell: TraceCell,
  original: TraceFindings,
  rp: TraceReview = "none",
): { findings: TraceFindings; decision: Decision } {
  const proof = check(s, p, cell);
  const candidate = cell.studyAid;
  const candidateMatches =
    !candidate ||
    (!!proof &&
      !differences(requiredFormula(p), candidate.formula).length &&
      candidate.value === proof.minimum &&
      digest(candidate.peaks) ===
        digest((cell.aid as { peaks: number[] }).peaks));
  const premise =
    cell.tp === "TP4e"
      ? premiseDecision(
          p,
          cell.calls,
          vetoPolicy(cell.veto ?? "scoped"),
          !!proof && candidateMatches,
        )
      : undefined;
  const route = formulationRoute(s, p, cell);
  const extra: Pick<Decision, "premise" | "route"> = {
    ...(premise ? { premise } : {}),
    ...(cell.routing ? { route } : {}),
  };
  if (route === "early-hold" && proof) {
    if (
      original.length ||
      cell.calls.some((c) => c.role === "second" || c.role === "resolve")
    )
      throw Error("Unexpected assessment after early hold");
    const changes = cell.studyAid
      ? differences(requiredFormula(p), cell.studyAid.formula)
      : [];
    const reason = !candidateMatches
      ? "Calculation disagrees with the bound method or proof" +
        (changes.length ? " on " + changes.join(", ") : "") +
        "."
      : "Independent formulation disputes " +
        (premise && "fields" in premise ? premise.fields : []).join(", ") +
        ".";
    return {
      findings: [
        { duty: "D1", grade: "UNCERTAIN", reason, citations: proof.inputIds },
      ],
      decision: { ...extra, action: "held", proof, original, reason },
    };
  }
  if (route === "agreement" && cell.calls.some((c) => c.role === "resolve"))
    throw Error("Unexpected resolution after agreement");
  const f = original[0];
  if (!f || original.length !== 1 || f.duty !== "D1")
    return {
      findings: [],
      decision: {
        ...extra,
        action: "missing",
        reason: "No complete numeric assessment",
        original,
      },
    };

  function hold(
    reason: string,
    challenge?: Decision["challenge"],
  ): { findings: TraceFindings; decision: Decision } {
    return {
      findings: [{ ...f, grade: "UNCERTAIN", reason }],
      decision: {
        ...extra,
        action: "held",
        original,
        reason,
        proof,
        challenge,
      },
    };
  }
  if (!proof)
    return hold(
      "The rule, response or calculation could not be bound to this observation.",
    );
  if (!candidateMatches)
    return hold(
      "Candidate computation does not match the bound policy or evidence.",
    );
  if (premise) {
    if (premise.outcome === "missing" || premise.outcome === "held")
      return hold(
        premise.outcome === "held" && premise.fields.length
          ? "Disputed formulation: " + premise.fields.join(", ")
          : premise.reason,
      );
    for (const role of route === "agreement"
      ? ["second"]
      : ["second", "resolve"]) {
      const votes = cell.calls
        .filter(
          (c) =>
            c.role === role &&
            c.end &&
            !c.error &&
            !c.unknown &&
            c.dispatched === 1 &&
            c.usage,
        )
        .flatMap((c) => c.findings);
      if (
        votes.length !== 1 ||
        votes[0].duty !== f.duty ||
        !["Response", ...proof.inputIds].every((k) =>
          votes[0].citations.includes(k),
        ) ||
        votes[0].citations.some((k) => !p.links.has(k))
      )
        return hold("Missing or incomplete " + role + " evidence.");
      if (
        role === (route === "agreement" ? "second" : "resolve") &&
        rp === "none" &&
        digest(votes) !== digest(original)
      )
        return hold("Changed resolution.");
    }
  }
  const upstream = cell.authority?.none;
  if (rp !== "none" && upstream?.action === "held")
    return hold(upstream.reason, upstream.challenge);
  const review =
    rp === "none"
      ? []
      : rp === "RP1"
        ? ["audit"]
        : rp === "RP2"
          ? ["coverage"]
          : ["blind", "adjudicate"];
  for (const c of cell.calls) {
    if (
      !["first", "second", "resolve", ...review].includes(c.role) ||
      !c.end ||
      c.unknown ||
      c.dispatched !== 1
    )
      continue;
    for (const item of c.findings) {
      if (item.duty !== f.duty) continue;
      const tag = /^\[(inputs|formulation|assumption)\]\s*(.*)$/is.exec(
        item.reason.trim(),
      );
      if (tag || item.grade === "UNCERTAIN")
        return hold(item.reason, {
          role: c.role,
          kind:
            tag && tag[2].trim() && item.citations.length
              ? tag[1]
              : "unresolved",
          reason: item.reason,
          citations: item.citations,
        });
    }
  }
  if (f.grade === "UNCERTAIN") return hold(f.reason);
  if (
    !["Response", ...proof.inputIds].every((k) => f.citations.includes(k)) ||
    f.citations.some((k) => !p.links.has(k))
  )
    return hold(
      "The finding lacks complete citations for the response and schedule.",
    );
  const grade =
    proof.minimum === proof.quote ? ("PASS" as const) : ("FAIL" as const);
  const reason =
    "Quoted " +
    proof.quote +
    ". Minimum " +
    proof.minimum +
    " covers " +
    proof.covered +
    "/" +
    proof.scenarios +
    ". One less covers " +
    proof.below +
    ". Required " +
    proof.required +
    ".";
  return {
    findings: [{ ...f, grade, reason }],
    decision: {
      ...extra,
      action: grade === f.grade ? "confirmed" : "corrected",
      original,
      proof,
      reason,
    },
  };
}
