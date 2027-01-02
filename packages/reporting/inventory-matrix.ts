import {
  counterexampleFor,
  evidenceSelector,
  evidenceMethods,
  type EvidenceMethod,
} from "./inventory-proof.ts";
import { applyAuthority, guarded } from "../execution/inventory-authority.ts";
import { digest } from "../core/digest.ts";
import {
  reportObservation,
  type ObservationReference,
} from "./observations.ts";
import { replayObservation } from "../execution/observations.ts";
import {
  traceCommand,
  inventoryPlan,
  traceInput,
  unsupported,
  type TraceSource,
  type TraceCell,
  type TraceFindings,
  type TraceReview,
  type TraceCall,
} from "../execution/inventory-matrix.ts";

export type Baseline = {
  evidenceMethod?: EvidenceMethod;
  scope: string;
  test: string;
  version: string;
  mode: "live" | "simulation";
  round: string;
  started: number;
  finished?: number;
  model: string;
  sources: (TraceSource & { reference: ObservationReference })[];
  cells: TraceCell[];
};
const reviewRoles = ["audit", "coverage", "blind", "adjudicate"];
function included(c: TraceCall, rp: TraceReview) {
  if (!reviewRoles.includes(c.role)) return true;
  return rp === "RP1"
    ? c.role === "audit"
    : rp === "RP2"
      ? c.role === "coverage"
      : rp !== "none" && ["blind", "adjudicate"].includes(c.role);
}
const attempts = (c: TraceCell) => [...(c.superseded ?? []), ...c.calls];
function consumption(calls: TraceCall[]) {
  const sum = (f: (c: TraceCall) => number) =>
    calls.reduce((s, c) => s + f(c), 0);
  let end = 0,
    activeMs = 0;
  for (const c of [...calls]
    .filter((x) => x.end)
    .sort((a, b) => a.started - b.started)) {
    activeMs += Math.max(0, c.end! - Math.max(c.started, end));
    end = Math.max(end, c.end!);
  }
  return {
    attempts: calls.length,
    completedAttempts: calls.filter((c) => c.end).length,
    notDispatched: calls.filter((c) => c.dispatched === 0).length,
    requests: sum((c) => c.dispatched ?? 0),
    retries: calls.filter((c) => c.retryOf).length,
    errors: calls.filter((c) => c.error).length,
    unmetered: calls.filter((c) => c.end && c.dispatched !== 0 && !c.usage)
      .length,
    input: sum((c) => c.usage?.input ?? 0),
    output: sum((c) => c.usage?.output ?? 0),
    tokens: sum((c) => c.usage?.total ?? 0),
    queueMs: sum((c) => c.queueMs ?? 0),
    workMs: sum((c) => (c.end ? c.end - c.started : 0)),
    activeMs,
  };
}
function score(
  s: Baseline["sources"][number],
  findings: TraceFindings,
  tp: string,
  round: string,
  method: EvidenceMethod,
) {
  const command = traceCommand(tp, round);
  const { binding } = replayObservation(s.observation, command);
  const report = reportObservation(
    s.observation,
    command,
    { binding, findings },
    s.reference,
    counterexampleFor(s, method),
  );
  return report.outcomes.map((d) => {
    const label =
      d.applicability !== "required"
        ? d.applicability
        : !d.finding
          ? "omitted"
          : (d.gapResponse ??
            (!d.observable
              ? "source gap"
              : d.finding.grade === "UNCERTAIN"
                ? "referred"
                : !d.scorable
                  ? "unsupported evidence"
                  : d.grade === d.reference
                    ? d.grade === "PASS"
                      ? "verified pass"
                      : "verified fail"
                    : d.grade === "PASS"
                      ? "false pass"
                      : "false fail"));
    return {
      id: d.id,
      alias: d.alias,
      occurrence: d.occurrence,
      reference:
        d.reference ?? (d.insufficientEvidence ? "UNCERTAIN" : undefined),
      label,
      grade: d.finding?.grade,
      reason: d.finding?.reason,
      citations: d.finding?.citations ?? [],
      gap: d.insufficientEvidence ?? d.gap,
      observable: d.observable,
      ...(d.witness ? { witness: d.witness } : {}),
      requiredProof: d.paths,
      verified: label === "verified pass" || label === "verified fail",
      error:
        label === "false pass" ||
        label === "false fail" ||
        label === "unsupported conclusion",
    };
  });
}
function compare(
  run: Baseline,
  cell: TraceCell,
  rp: TraceReview,
  source: Baseline["sources"][number],
  original: ReturnType<typeof score>,
  method: EvidenceMethod,
  selected: ReturnType<ReturnType<typeof evidenceSelector>>,
) {
  const outcomes =
    rp === "none"
      ? original
      : score(source, selected.findings, cell.tp + "-" + rp, run.round, method);
  const calls = attempts(cell).filter((c) => included(c, rp));
  const rows = outcomes.map((d, i) => {
    const b = original[i],
      good = d.verified || d.label === "recognised",
      wasGood = b.verified || b.label === "recognised";
    const change =
      b.error && good
        ? "repaired"
        : !b.error && d.error
          ? "introduced"
          : !wasGood && good
            ? "recovered"
            : wasGood && !good
              ? "lost"
              : d.label !== b.label
                ? "changed"
                : "unchanged";
    return {
      ...d,
      ...(selected.selections.some((s) => s.duty === d.alias)
        ? { selection: selected.selections.find((s) => s.duty === d.alias) }
        : {}),
      before: b.label,
      previousGrade: b.grade,
      priorCitations: b.citations,
      change,
    };
  });
  const reasons = [
    ...new Set(rows.filter((r) => !r.verified).map((r) => r.gap ?? r.label)),
  ];
  if (calls.some((c) => c.error))
    reasons.push("Stage error on first or subsequent attempt");
  return {
    key: cell.key,
    ...(cell.aid ? { aid: cell.aid } : {}),
    ...(cell.authority
      ? { authority: cell.authority[rp] ?? cell.authority.none }
      : {}),
    tp: cell.tp,
    rp,
    rows,
    work: consumption(calls),
    reasons,
    eligible:
      !inventoryPlan(run.version)?.screen &&
      run.mode === "live" &&
      !!run.finished &&
      !reasons.length,
  };
}
export function inventoryMatrix(
  run: Baseline,
  method: EvidenceMethod = run.evidenceMethod ?? "original",
) {
  if (!evidenceMethods.includes(method)) throw Error("Unknown evidence method");
  const plan = inventoryPlan(run.version);
  if (!plan || digest([run.version, run.sources, run.round]) !== run.scope)
    throw Error("Invalid baseline scope");
  const { testers: traceTesters, reviews: traceReviews } = plan;
  const cases = run.sources.map((s) => s.key);
  if (
    !cases.length ||
    new Set(cases).size !== cases.length ||
    new Set(run.sources.map((s) => s.observation.seal)).size !== cases.length ||
    new Set(run.sources.map((s) => s.reference.expectationScope)).size !== 1 ||
    run.sources.some(
      (s) =>
        s.observation.episode.test !== run.test ||
        s.observation.seal !== s.reference.seal ||
        !s.reference.expectationScope,
    )
  )
    throw Error("Mixed baseline");
  const plans = run.sources.map((s) => {
    const p = traceInput(s, "TP1", run.round);
    return {
      key: s.key,
      seal: s.observation.seal,
      revision: s.reference.revision,
      scope: s.reference.expectationScope,
      capabilities: replayObservation(
        s.observation,
        traceCommand("TP1", run.round),
      ).available,
      view: p.view,
    };
  });
  const results: ReturnType<typeof compare>[] = [];
  for (const source of run.sources)
    for (const tp of traceTesters) {
      const matches = run.cells.filter(
        (c) => c.key === source.key && c.tp === tp,
      );
      if (matches.length !== 1) throw Error("Missing or duplicate tester");
      const c = matches[0];
      if (plan.screen && c.after) throw Error("Unexpected review in screen");
      if (c.studyAid)
        throw Error("Diagnostic formulation cannot enter a baseline");
      if (c.veto !== (tp === "TP4e" ? plan.veto : undefined))
        throw Error("Veto policy does not match plan");
      if (c.routing !== (tp === "TP4e" ? plan.routing : undefined))
        throw Error("Routing policy does not match plan");
      if (!c.before) continue;
      if (guarded(tp)) {
        const p = replayObservation(
          source.observation,
          traceCommand(tp, run.round),
        );
        for (const rp of traceReviews) {
          const saved = rp === "none" ? c.before : c.after?.[rp];
          if (!saved) continue;
          const log =
            c.authority?.[rp] ??
            (c.before.length === 0 ? c.authority?.none : undefined);
          if (!log) throw Error("Missing calculator decision");
          const { findings, decision } = applyAuthority(
            source,
            p,
            c,
            log.original,
            rp,
          );
          if (
            digest(decision) !== digest(log) ||
            digest(saved) !== digest(findings)
          )
            throw Error("Changed calculator decision");
        }
      }
      if (tp.startsWith("TP4") || tp === "TP1c" || tp === "TP1d") {
        if (c.before.length && !c.aid)
          throw Error("Missing specialist computation");
      }
      const select = evidenceSelector(
        {
          key: source.key,
          observation: source.observation,
          rules: source.rules,
        },
        c,
        run.round,
        method,
      );
      const original = score(
        source,
        select("none").findings,
        tp,
        run.round,
        method,
      );
      for (const rp of traceReviews)
        if (rp === "none" || c.after)
          results.push(
            compare(run, c, rp, source, original, method, select(rp)),
          );
    }
  if (
    run.cells.length !== cases.length * traceTesters.length ||
    (run.finished &&
      results.length !==
        cases.length * traceTesters.length * traceReviews.length)
  )
    throw Error("Invalid matrix");
  const matrix = traceTesters.flatMap((tp) =>
    traceReviews.map((rp) => {
      const group = results.filter((c) => c.tp === tp && c.rp === rp);
      const rows = group.flatMap((c) => c.rows);
      const count = (name: string) =>
        rows.filter((r) => r.label === name).length;
      const delta = (name: string) =>
        rows.filter((r) => r.change === name).length;
      const work = consumption(
        run.cells
          .filter((c) => c.tp === tp && group.some((g) => g.key === c.key))
          .flatMap((c) => attempts(c).filter((x) => included(x, rp))),
      );
      const reasons = [...new Set(group.flatMap((c) => c.reasons))];
      if (group.length !== cases.length || !run.finished)
        reasons.push("Incomplete round");
      if (work.unmetered) reasons.push("Unmetered call");
      if (run.mode !== "live") reasons.push("Simulation");
      if (plan.screen) reasons.push("Discovery screen");
      if (
        group.some(
          (g) => g.aid && "status" in g.aid && g.aid.status === "unsupported",
        )
      )
        reasons.push("Unsupported calculation");
      const eligible = !reasons.length;
      const applicable = rows.length - count("excluded") - count("unknown");
      return {
        tp,
        rp,
        histories: group.length,
        applicable,
        evidence: rows.filter(
          (r) => r.observable && !["excluded", "unknown"].includes(r.label),
        ).length,
        verification: rows.filter(
          (r) =>
            r.verified || r.label === "false pass" || r.label === "false fail",
        ).length,
        verifiedPass: count("verified pass"),
        verifiedFail: count("verified fail"),
        falsePass: count("false pass"),
        falseFail: count("false fail"),
        recognised: count("recognised"),
        unsupportedConclusion: count("unsupported conclusion"),
        referrals: count("referred"),
        omitted: count("omitted"),
        unsupported: count("unsupported evidence"),
        excluded: count("excluded"),
        unknown: count("unknown"),
        repaired: delta("repaired"),
        introduced: delta("introduced"),
        lost: delta("lost"),
        recovered: delta("recovered"),
        eligible,
        reasons,
        work,
      };
    }),
  );
  const calls = run.cells.flatMap((c) =>
    attempts(c).map((call) => ({
      ...call,
      superseded: !!c.superseded?.includes(call),
      tp: c.tp,
      key: c.key,
    })),
  );
  return {
    ...(method !== "original" ? { evidenceMethod: method } : {}),
    test: run.test,
    scope: run.scope,
    mode: run.mode,
    model: run.model,
    version: run.version,
    round: run.round,
    started: run.started,
    finished: run.finished,
    elapsedMs: run.finished ? run.finished - run.started : undefined,
    work: consumption(calls),
    unsupported,
    plans,
    matrix,
    results,
    calls,
    ...(plan.screen ? { screen: true } : {}),
    complete: run.cells.filter((c) => (plan.screen ? c.before : c.after))
      .length,
    planned: run.cells.length,
  };
}
export type InventoryMatrix = ReturnType<typeof inventoryMatrix>;
export function matrixCsv(report: InventoryMatrix) {
  const rows = report.matrix.map(({ work, ...item }) => ({
    scope: report.scope,
    ...(report.evidenceMethod ? { evidenceMethod: report.evidenceMethod } : {}),
    round: report.round,
    mode: report.mode,
    capabilities: report.plans[0].capabilities,
    ...item,
    ...work,
  }));
  const quote = (value: unknown) => {
    const text = Array.isArray(value) ? value.join(" | ") : String(value);
    return (
      '"' + (/^[=+@-]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"'
    );
  };
  const lines = [
    Object.keys(rows[0]),
    ...rows.map((row) => Object.values(row)),
  ];
  return lines.map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
