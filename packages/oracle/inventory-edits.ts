import { isRecovery } from "../projects/inventory-recovery.ts";
import type {
  EditEvent,
  ExpectationEdit,
} from "../contracts/inventory-edits.ts";
import type { Plan, prepareHistory } from "../projects/inventory-suite.ts";
import type { Episode } from "../contracts/observations.ts";
import type { Inspection } from "./inventory-review.ts";
import { freezeObservation } from "../execution/observations.ts";
import { reportObservation } from "../reporting/observations.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "./index.ts";

type Rule = Plan["rules"][number];
type Dispute = Extract<ExpectationEdit, { kind: "dispute" }>;
export type Draft = {
  base: string;
  version: number;
  original: Rule[];
  events: EditEvent[];
  disputes: Dispute[];
  excluded: Rule[];
  fullReview?: boolean;
  manual: string[];
  basis: Record<string, string>;
};
const normalized = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "");
function changedPlan(plan: Plan, events: EditEvent[]) {
  const original = plan.rules;
  let rules = [...original];
  const disputes = new Map<string, Dispute>();
  const basis = new Map(original.map((r) => [r.id, r.id]));
  for (const [index, { edit: e }] of events.entries()) {
    const id = e.kind === "add" ? "extra-" + (index + 1) : e.id;
    const row = rules.find((r) => r.id === id);
    const initial = original.find((r) => r.id === id);
    if (!row && e.kind !== "add" && !(e.kind === "restore" && initial))
      throw new Invalid("Unknown expectation.");
    switch (e.kind) {
      case "dispute":
        if (disputes.has(id))
          throw new Invalid("This expectation already has an open dispute.");
        disputes.set(id, e);
        continue;
      case "keep":
        if (!disputes.has(id)) throw new Invalid("There is no open dispute.");
        break;
      case "exclude":
        if (
          !initial ||
          disputes.get(id)?.reason !== "Outside scope" ||
          rules.length === 1
        )
          throw new Invalid(
            "Keep at least one check and dispute its scope before excluding it.",
          );
        rules = rules.filter((r) => r.id !== id);
        break;
      case "restore":
        if (!initial && rules.length === 1)
          throw new Invalid("Keep at least one expectation.");
        rules = rules.filter((r) => r.id !== id);
        if (initial) {
          if (
            rules.some(
              (r) =>
                normalized(r.requirement) === normalized(initial.requirement),
            )
          )
            throw new Invalid(
              "A different check already uses this wording. Amend it before restoring the original.",
            );
          rules.push(initial);
          basis.set(id, id);
        } else basis.delete(id);
        break;
      case "add":
      case "amend": {
        if (e.kind === "add" && rules.length >= 500)
          throw new Invalid(
            "This observation already contains the maximum of 500 duties.",
          );
        const source =
          original.find((r) => r.id === e.basis)?.source ??
          (e.basis === "response" ? "Response · final message" : undefined);
        if (!source || !normalized(e.requirement) || !e.boundary.trim())
          throw new Invalid(
            "Specify a check, its timing and a supported evidence source.",
          );
        if (
          rules.some(
            (r) =>
              r.id !== id &&
              normalized(r.requirement) === normalized(e.requirement),
          )
        )
          throw new Invalid("This expectation already exists.");
        const next = {
          id,
          group: row?.group ?? "Additional checks",
          requirement: e.requirement.trim(),
          boundary: e.boundary.trim(),
          source,
          recovery: e.recovery.trim(),
        };
        if (row && digest(row) === digest(next) && basis.get(id) === e.basis)
          throw new Invalid("Change a field or keep the current expectation.");
        if (row) rules = rules.map((r) => (r.id === id ? next : r));
        else rules.push(next);
        basis.set(id, e.basis);
      }
    }
    disputes.delete(id);
  }
  const order = (r: Rule) => original.findIndex((o) => o.id === r.id);
  rules.sort(
    (a, b) =>
      (order(a) < 0 ? Infinity : order(a)) -
      (order(b) < 0 ? Infinity : order(b)),
  );
  const excluded = original.filter((o) => !rules.some((r) => r.id === o.id));
  const manual = rules
    .filter(
      (r) =>
        basis.get(r.id) !== r.id ||
        digest(r) !== digest(original.find((o) => o.id === r.id)),
    )
    .map((r) => r.id);
  return {
    rules,
    manual,
    basis: Object.fromEntries(basis),
    disputes: [...disputes.values()],
    excluded,
  };
}

// Rebind the saved facts to a separately sealed revision. Original readings
// can only support the original duties. Custom text has no executable checker.
export function applyEdits(
  raw: Inspection,
  capture: ReturnType<typeof prepareHistory>,
  events: EditEvent[],
) {
  const { rules, ...changes } = changedPlan(raw.plan, events);
  const draft: Draft = {
    ...changes,
    fullReview: isRecovery(raw.plan.test),
    events,
    version: events.length,
    original: raw.plan.rules,
    base: raw.expectationScope,
  };
  if (!events.length)
    return { inspection: { ...raw, draft }, observation: capture.observation };
  const revision = digest([raw.plan.revision, events]);
  const plan = { ...raw.plan, rules, revision };
  const expectationScope = digest([
    "inventory-expectations-v1",
    plan,
    raw.input,
  ]);
  const episode = capture.observation.episode;
  const duties = rules.map((r): Episode["duties"][number] => {
    const key = draft.basis[r.id];
    const prior = episode.duties.find((d) => d.id === key);
    if (!prior && key !== "response")
      throw new Invalid("The selected source is unavailable.");
    const duty: Episode["duties"][number] = prior ?? {
      id: r.id,
      occurrence: "order",
      category: "communication",
      requirement: r.requirement,
      applicability: "required",
      paths: [[{ kind: "response", field: "message" }]],
    };
    // Preserve original proof requirements if an amendment also changes the source.
    const own = episode.duties.find((d) => d.id === r.id);
    const paths =
      own && own.id !== key
        ? own.paths.flatMap((a) => duty.paths.map((b) => [...a, ...b]))
        : duty.paths;
    return { ...duty, id: r.id, requirement: r.requirement, paths };
  });
  const observation = freezeObservation({
    ...episode,
    revision,
    testRevision: revision,
    duties,
  });
  const report = reportObservation(observation, {
    evaluator: "inventory-custom",
    round: "initial",
    capabilities: ["Response", "State", "Trace"],
    through: "full",
  });
  const rows = rules.map((r, index): Inspection["rows"][number] => {
    if (!draft.manual.includes(r.id))
      return raw.rows.find((o) => o.id === r.id)!;
    const outcome = report.outcomes[index];
    const path = outcome.paths.find((p) => p.every(Array.isArray));
    return {
      ...r,
      check: "UNRESOLVED",
      suggestion: "UNRESOLVED",
      ledger: undefined,
      citations: Array.from(new Set(path?.flat() ?? [])),
      gap: outcome.observable ? undefined : outcome.gap,
    };
  });
  const inspection: Inspection = {
    ...raw,
    draft,
    plan,
    expectationScope,
    seal: observation.seal,
    rows,
    scope: digest([raw.scope, expectationScope, observation.seal]),
    view: report.view,
    evidenceCoverage: report.evidenceCoverage,
    verificationCoverage: report.verificationCoverage,
  };
  return { inspection, observation };
}
