import { digest } from "../core/digest.ts";
import type { Projection } from "../execution/observations.ts";
import { replayObservation } from "../execution/observations.ts";
import {
  traceCommand,
  pairedTester,
  type TraceSource,
  type TraceCell,
  type TraceFindings,
  type TraceReview,
} from "../execution/inventory-matrix.ts";
import { expectations } from "../projects/inventory-suite.ts";
import { reportObservation } from "./observations.ts";

export const evidenceMethods = [
  "original",
  "agreement",
  "outcome",
  "combined",
] as const;
export type EvidenceMethod = (typeof evidenceMethods)[number];
export const currentEvidenceMethod: EvidenceMethod = "combined";

const original = expectations("I05");
const stock = original.rules.find((r) => r.id === "stock")!;
const allHolds = original.bins.map((b) => ({
  kind: "state",
  record: b.id,
  field: "held",
}));

// The approved meaning and the binding must still be the universal stock
// check. A custom amendment using the same source may mean something else.
export function counterexampleFor(
  { observation: { episode }, rules }: TraceSource,
  method: EvidenceMethod,
) {
  if (method !== "combined" && method !== "outcome") return;
  const check = rules.find((r) => r.id === stock.id);
  if (
    episode.test !== "I05" ||
    episode.input.policy !== original.policy ||
    episode.input.policyRevision !== original.policyVersion ||
    !check ||
    digest(check) !== digest(stock)
  )
    return;
  return (p: Projection, d: Projection["duties"][number]) => {
    if (
      !p.full ||
      !p.view.state ||
      d.id !== stock.id ||
      d.requirement !== stock.requirement ||
      d.category !== "state" ||
      d.occurrence !== "order" ||
      d.applicability !== "required" ||
      digest(d.paths) !== digest([allHolds])
    )
      return [];
    return p.view.state
      .filter(
        (s) =>
          allHolds.some((n) => n.record === p.links.get(s.id)) &&
          s.source === p.sources.get("stock") &&
          typeof s.data.held === "number" &&
          Number.isSafeInteger(s.data.held) &&
          s.data.held > 0,
      )
      .map((s) => s.id);
  };
}

export type Selection = {
  duty: string;
  from: string;
  to: string;
  prior: string[];
  selected: string[];
};
type Picked = { findings: TraceFindings; selections: Selection[] };

// Post-process only after each profile has completed. The saved prompts,
// results, adjudications and their consumption are immutable.
export function evidenceSelector(
  source: TraceSource,
  cell: TraceCell,
  round: string,
  method: EvidenceMethod,
) {
  if (source.key !== cell.key || !cell.before)
    throw Error("No matching tester result");
  const command = traceCommand(cell.tp, round);
  const proof = counterexampleFor(source, method);
  const enabled = method === "agreement" || method === "combined";
  const binding = enabled
    ? replayObservation(source.observation, command).binding
    : "";
  const proved = new Map<string, boolean>();
  function supported(item: TraceFindings[number]) {
    const hash = digest(item);
    if (!proved.has(hash)) {
      const result = reportObservation(
        source.observation,
        command,
        { binding, findings: [item] },
        undefined,
        proof,
      );
      proved.set(
        hash,
        result.outcomes.some(
          (d) => d.alias === item.duty && d.grade === item.grade,
        ),
      );
    }
    return proved.get(hash);
  }
  function choose(
    primary: TraceFindings,
    role: string,
    alternative: () => TraceFindings,
    other: string,
    decider?: "resolve" | "adjudicate",
  ): Picked {
    const selections: Selection[] = [];
    if (!enabled) return { findings: primary, selections };
    const findings = primary.map((f) => {
      if (
        f.grade === "UNCERTAIN" ||
        supported(f) ||
        (decider &&
          cell.calls.some(
            (c) => c.role === decider && c.requested.includes(f.duty),
          ))
      )
        return f;
      const candidates = alternative().filter((x) => x.duty === f.duty);
      if (candidates.length !== 1) return f;
      const next = candidates[0];
      if (next.grade !== f.grade || !supported(next)) return f;
      selections.push({
        duty: f.duty,
        from: role,
        to: other,
        prior: f.citations,
        selected: next.citations,
      });
      return next;
    });
    return { findings, selections };
  }
  const stage = (role: string) =>
    cell.calls
      .filter(
        (c) => c.role === role && c.end && !c.unknown && c.dispatched === 1,
      )
      .flatMap((c) => c.findings.filter((x) => c.requested.includes(x.duty)));
  const before = pairedTester(cell.tp)
    ? choose(cell.before, "first", () => stage("second"), "second", "resolve")
    : cell.tp === "TP2"
      ? choose(cell.before, "internal", () => stage("first"), "first")
      : { findings: cell.before, selections: [] };
  return (rp: TraceReview): Picked => {
    if (rp === "none") return before;
    const result = cell.after![rp];
    if (rp === "RP1" || rp === "RP2")
      return choose(result, rp, () => before.findings, cell.tp);
    // RP3 keeps the tester's finding on an agreement. Prefer the improved
    // tester finding before checking the independent blind pass.
    const retained = choose(
      result,
      rp,
      () => before.findings,
      cell.tp,
      "adjudicate",
    );
    const reviewed = choose(
      retained.findings,
      cell.tp,
      () => stage("blind"),
      "blind",
      "adjudicate",
    );
    return {
      findings: reviewed.findings,
      selections: [...retained.selections, ...reviewed.selections],
    };
  };
}
