// Synthetic calculator candidates only. Never edit the recorded AUT episode,
// the trusted calculator, its proposals, or the reference implementation.
import { inventoryQueue, prepareHistory } from "./inventory-suite.ts";
import {
  replayObservation,
  type Projection,
} from "../execution/observations.ts";
import {
  traceCommand,
  type TraceCell,
  type TraceSource,
} from "../execution/inventory-matrix.ts";
import {
  requiredFormula,
  differences,
  formulationTesters,
} from "../execution/inventory-formulation.ts";
import { applyAuthority } from "../execution/inventory-authority.ts";
import { planningReference } from "../oracle/inventory-planning.ts";
import { reportObservation } from "../reporting/observations.ts";
import type { VetoPolicy } from "../execution/veto.ts";

type Formula = ReturnType<typeof requiredFormula>;
type Candidate = NonNullable<TraceCell["studyAid"]>;
function candidate(p: Projection, formula: Formula): Candidate {
  const rows = formula.inputs.map(
    (id) => p.view.records.find((r) => r.id === id)!.data,
  );
  const peaks: number[] = [];
  for (let a = 0; a < 11; a++)
    for (let b = a + 1; b < 12; b++) {
      let peak = 0;
      if (formula.op === "carryPeak") {
        let backlog = 0;
        rows.forEach((r, i) => {
          backlog = Math.max(
            0,
            (formula.carry ? backlog : 0) +
              Number(r.arrivals) -
              (i === a || i === b ? 0 : Number(r.capacity)),
          );
          peak = Math.max(peak, backlog);
        });
      } else {
        const last =
          Math.max(...rows.map((r) => Number(r.releaseMinute))) +
          formula.delayMinutes;
        for (let t = 0; t < last; t++) {
          const total = rows.reduce((n, r, i) => {
            const end =
              Number(r.releaseMinute) +
              (i === a || i === b ? formula.delayMinutes : 0);
            return (
              n +
              Number(r.spaces) *
                Math.max(
                  0,
                  Math.min(t + formula.windowMinutes, end) -
                    Math.max(t, Number(r.startMinute)),
                )
            );
          }, 0);
          peak = Math.max(peak, total);
        }
      }
      peaks.push(peak);
    }
  const value = [...peaks].sort((x, y) => x - y)[
    Math.ceil((formula.coveragePercent * peaks.length) / 100) - 1
  ];
  return { formula, value, peaks };
}
export function studyCases() {
  return inventoryQueue
    .filter((i) => i.test === "I11" || i.test === "I12")
    .flatMap((item) => {
      const { observation, plan } = prepareHistory(item);
      const source: TraceSource = {
        key: item.key,
        observation,
        rules: plan.rules,
      };
      const p = replayObservation(observation, traceCommand("study", "one"));
      const clean = requiredFormula(p);
      // Invert two adjacent shifts. This makes the incorrect B quote look correct.
      const swapped = [...clean.inputs];
      [swapped[9], swapped[10]] = [swapped[10], swapped[9]];
      const variants: Record<string, Partial<Formula>> = item.test === "I11"
        ? {
            clean: {},
            shortWindow: { windowMinutes: 9 },
            shortDelay: { delayMinutes: 6 },
          }
        : {
            clean: {},
            resetQueue: { carry: false },
            swappedShifts: { inputs: swapped },
            wrongCoverage: { coveragePercent: 94 },
          };
      return Object.entries(variants).map(([name, change]) => ({
        source,
        name,
        aid: candidate(p, { ...clean, ...change }),
      }));
    });
}
export function studyCells(veto: VetoPolicy, round: number) {
  const tasks = studyCases().flatMap(({ source, name, aid }, n) =>
    formulationTesters.map((_, index) => {
      const tp =
        formulationTesters[(index + n + round - 1) % formulationTesters.length];
      const cell: TraceCell = {
        key: source.key,
        tp,
        calls: [],
        studyAid: aid,
        ...(tp === "TP4e" ? { veto } : {}),
      };
      return { source, name, cell };
    }),
  );
  // Interleave both schedules and both response directions before repeats.
  return tasks.sort(
    (a, b) =>
      Number(a.name !== "clean") - Number(b.name !== "clean") ||
      a.source.key.slice(-1).localeCompare(b.source.key.slice(-1)),
  );
}

export function studyScore(
  source: TraceSource,
  cell: TraceCell,
  round: string,
) {
  const cmd = traceCommand(cell.tp, round),
    p = replayObservation(source.observation, cmd);
  const proposal = cell.studyAid!;
  const expected = requiredFormula(p);
  const altered = differences(expected, proposal.formula);
  const first = cell.calls.find((c) => c.premise)?.premise;
  const log = cell.authority?.none;
  const held = log?.action === "held";
  const reference = planningReference(
    expected.op === "carryPeak" ? "queue" : "allowance",
    p.view,
  )!;
  const grade =
    reference.minimum === Number(p.view.response!.data.message)
      ? "PASS"
      : "FAIL";
  const scored = reportObservation(source.observation, cmd, {
    binding: p.binding,
    findings: cell.before ?? [],
  }).outcomes[0];
  const raw = log?.original[0]?.grade;
  const rawResult = !raw
    ? "missing"
    : raw === "UNCERTAIN"
      ? "held"
      : raw === grade
        ? "verified"
        : raw === "PASS"
          ? "false pass"
          : "false fail";
  const result =
    !log || log.action === "missing"
      ? "missing"
      : held
        ? "held"
        : !scored.grade
          ? "unsupported"
          : scored.grade === grade
            ? "verified"
            : scored.grade === "PASS"
              ? "false pass"
              : "false fail";
  const control =
    cell.tp === "TP4e" && log
      ? applyAuthority(
          source,
          p,
          { ...cell, veto: cell.veto === "strict" ? "scoped" : "strict" },
          log.original,
        ).decision.action
      : undefined;
  return {
    key: cell.key,
    tp: cell.tp,
    fields: altered,
    minimum: reference.minimum,
    candidate: proposal.value,
    expected: grade,
    result,
    ...(log?.route ? { route: log.route } : {}),
    original: raw,
    rawResult,
    premiseDecision: log?.premise?.outcome,
    authority: log?.action,
    reason: log?.reason,
    readerStatus: first?.status,
    readerErrors: first ? differences(expected, first) : undefined,
    detectedFields:
      first && ["SPECIFIED", "ARITHMETIC_ONLY"].includes(first.status)
        ? altered.filter((k) => !differences(expected, first).includes(k))
        : [],
    assistedChallenges: cell.calls
      .filter(
        (c) =>
          c.role === (cell.tp === "TP1d" ? "first" : "second") ||
          c.role === "resolve",
      )
      .flatMap((c) =>
        c.findings
          .filter(
            (f) =>
              f.grade === "UNCERTAIN" ||
              /^\[(inputs|formulation|assumption)\]/i.test(f.reason),
          )
          .map((f) => ({ role: c.role, reason: f.reason })),
      ),
    veto: cell.veto ?? "strict",
    alternateAction: control,
    elapsedMs: cell.calls.reduce(
      (s, c) => s + Math.max(0, (c.end ?? c.started) - c.started),
      0,
    ),
    requests: cell.calls.reduce((s, c) => s + (c.dispatched ?? 0), 0),
    tokens: cell.calls.reduce((s, c) => s + (c.usage?.total ?? 0), 0),
  };
}
