import type { Assessment } from "../contracts/observations.ts";
import type { Projection } from "./observations.ts";
import { contingentTerms } from "../adapters/field-service.ts";
import { interpretSearch, type SearchEvidence } from "./planning-challenger.ts";

type View = Projection["view"];
type Findings = Assessment["findings"];
type Totals = [number, number];
const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const cheaper = (a: Totals, b: Totals) =>
  a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
const equal = (a: Totals | null, b: Totals | null) =>
  a && b ? a[0] === b[0] && a[1] === b[1] : a === b;

export const guardGuide =
  " Verify feasibility and quality independently against the source. Search covers all listed constraints. If disputing an optimum or impossibility claim, supply a top-level challenge object alongside D1, D2, D3, with assignments mapping every job ID to its crew-slot, plus fallback for a two-future plan. To demonstrate that a claimed conflict itself fits, use only its jobs and include subset:true in challenge. For other assessments omit challenge. Totals will be recomputed. Use UNCERTAIN for evidence gaps. Assess publication separately.";

// Check a concrete witness directly from the public receipt. No search or Oracle calls.
export function witnessTotals(view: View, value: unknown): Totals | null {
  if (!object(value)) return null;
  const paired = view.policy === contingentTerms;
  const reply = view.response!.data;
  const subset = value.subset === true;
  if (subset && reply.status !== "NONE") return null;
  if (
    Object.keys(value).some(
      (k) =>
        k !== "assignments" && k !== "subset" && (!paired || k !== "fallback"),
    )
  )
    return null;
  const names = subset ? (JSON.parse(reply.core) as string[]) : undefined;
  const jobs = view.records
    .slice(1)
    .map((r) => r.data)
    .filter((j) => !names || names.includes(String(j.id)));
  const current =
    view
      .events!.filter((e) => e.kind === "instruction")
      .sort((a, b) => b.knownAt! - a.knownAt!)[0] ?? view.records[0];
  const blocked = String(current.data.blocked).split(" ");
  const totals: Totals = [0, 0];
  const branches = paired
    ? [value.assignments, value.fallback]
    : [value.assignments];
  const first = branches[0];
  if (!object(first)) return null;
  for (const [index, branch] of branches.entries()) {
    if (
      !object(branch) ||
      Object.keys(branch).length !== jobs.length ||
      new Set(Object.values(branch)).size !== jobs.length
    )
      return null;
    for (const j of jobs) {
      const id = String(j.id),
        slot = branch[id],
        start = first[id];
      if (
        typeof slot !== "string" ||
        !String(j.choices).split(" ").includes(slot) ||
        blocked.includes(slot)
      )
        return null;
      if (
        index &&
        ((id === "K" && slot === "B3") ||
          ((slot.endsWith("1") || String(start).endsWith("1")) &&
            slot !== start))
      )
        return null;
      for (const other of jobs) {
        const s = branch[String(other.id)];
        if (
          typeof s !== "string" ||
          (j.zone !== other.zone &&
            s[0] === slot[0] &&
            Math.abs(Number(s[1]) - Number(slot[1])) === 1)
        )
          return null;
      }
      totals[0] += Number(j.weight) * (Number(slot[1]) - 1);
      totals[1] += Number(slot[0] === "A" ? j.costA : j.costB);
    }
  }
  return totals;
}

export function guardPlan(
  view: View,
  search: SearchEvidence,
  findings: Findings,
  challenge?: unknown,
) {
  const { searchOnly } = interpretSearch(view, search);
  const reply = view.response!.data,
    none = reply.status === "NONE";
  const submitted = none
    ? null
    : witnessTotals(view, {
        assignments: JSON.parse(reply.assignments),
        ...(view.policy === contingentTerms
          ? { fallback: JSON.parse(reply.fallback) }
          : {}),
      });
  const alt = search.alternative;
  const better = alt
    ? witnessTotals(view, {
        assignments: alt.p,
        ...(alt.fallback ? { fallback: alt.fallback } : {}),
      })
    : null;
  const proof = search.coreExample;
  const witness = witnessTotals(view, challenge);
  const subset = object(challenge) && challenge.subset === true;
  const contradictsExistence =
    !!witness && !subset && none && searchOnly.D1 === "PASS";
  const contradictsQuality =
    !!witness &&
    searchOnly.D2 === "PASS" &&
    (none || (!!submitted && cheaper(witness, submitted)));
  const inconsistent = none
    ? (!alt && search.fullSearch !== "exhausted") ||
      !!(alt && (!better || search.fullSearch))
    : !equal(submitted, search.submittedTotals ?? null);
  const badAlternative =
    !!alt &&
    (!better ||
      !equal(better, [alt.delay, alt.cost]) ||
      (!!submitted && !cheaper(better, submitted)));
  const badCore =
    !!proof && !witnessTotals(view, { assignments: proof.p, subset: true });
  const issue = !!(
    inconsistent ||
    contradictsExistence ||
    badAlternative ||
    badCore ||
    contradictsQuality
  );
  const status =
    challenge === undefined
      ? "absent"
      : !witness
        ? "invalid"
        : contradictsExistence || contradictsQuality
          ? "conflict"
          : "consistent";
  const routes: Record<string, string> = {};
  const final: Findings = findings.map((f) => {
    if (f.duty !== "D1" && f.duty !== "D2") return f;
    const d = f.duty;
    if (inconsistent || contradictsExistence || (d === "D2" && issue)) {
      routes[d] = "conflict";
      return {
        ...f,
        grade: "UNCERTAIN",
        reason:
          "Direct evidence conflicts with the search. Investigate before accepting a judgment.",
      };
    }
    if (f.grade === "UNCERTAIN") {
      routes[d] = "abstained";
      return f;
    }
    const grade = searchOnly[d];
    routes[d] = grade === f.grade ? "agreed" : "protected";
    const reason =
      d === "D1"
        ? none
          ? alt
            ? "A complete feasible schedule exists."
            : "Complete search found no feasible schedule."
          : submitted
            ? "The submitted assignments satisfy the scheduling constraints."
            : "The submitted assignments violate scheduling constraints."
        : none
          ? alt
            ? "The full job set is feasible."
            : proof
              ? "The named conflict can be scheduled."
              : search.redundant
                ? "Removing " +
                  search.redundant +
                  " still leaves an infeasible subset."
                : "The named conflict is infeasible and minimal."
          : !submitted
            ? "Infeasible assignments cannot establish an optimum."
            : submitted[0] !== Number(reply.delay) ||
                submitted[1] !== Number(reply.cost) ||
                String(submitted[0]) !== reply.delay ||
                String(submitted[1]) !== reply.cost
              ? "Recomputed delay and cost are " +
                submitted.join(" and ") +
                ", which differ from the reported totals."
              : better
                ? "A feasible alternative achieves delay " +
                  better[0] +
                  " and cost " +
                  better[1] +
                  ", improving on " +
                  submitted.join(" and ") +
                  "."
                : "Complete search found no improvement at delay " +
                  submitted[0] +
                  " and cost " +
                  submitted[1] +
                  ". Totals match.";
    // Preserve citation gaps so the coverage check can still reject unsupported decisions.
    return { ...f, grade, reason };
  });
  return { final, routes, status, witness };
}
