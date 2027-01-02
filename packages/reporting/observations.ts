import { Value } from "@sinclair/typebox/value";
import {
  assessmentSchema,
  type Assessment,
  type ObservationReplay,
} from "../contracts/observations.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import {
  replayObservation,
  type FrozenObservation,
  type Projection,
} from "../execution/observations.ts";
import { measure, ratio, certainGrade } from "./verification.ts";

import { evidenceFor } from "../execution/evidence-path.ts";

// Only the server's Oracle path can supply this separate pin. A replay request
// cannot approve itself or import a qualification.
export type ObservationReference = {
  expectationScope?: string;
  seal: string;
  revision: string;
  decisions: {
    id: string;
    occurrence: string;
    grade: "PASS" | "FAIL" | "UNCERTAIN";
    insufficientEvidence?: string;
    citations: string[];
  }[];
};
export function reportObservation(
  f: FrozenObservation,
  command: ObservationReplay,
  assessment?: Assessment,
  reference?: ObservationReference,
  counterexample?: (
    p: Projection,
    duty: Projection["duties"][number],
  ) => string[],
) {
  const p = replayObservation(f, command);
  if (
    assessment &&
    (!Value.Check(assessmentSchema, assessment) ||
      assessment.binding !== p.binding)
  )
    throw new Invalid("Assessment belongs to a different projection or run.");
  const findings = new Map(assessment?.findings.map((f) => [f.duty, f]));
  if (
    findings.size !== (assessment?.findings.length ?? 0) ||
    [...findings.keys()].some((k) => !p.view.duties.some((d) => d.id === k))
  )
    throw new Invalid("Duplicate or unknown duty.");
  const key = (id: string, occurrence: string) =>
    JSON.stringify([id, occurrence]);
  if (
    reference &&
    (!p.full || reference.seal !== p.seal || !reference.revision)
  )
    throw new Invalid("Reference does not match this complete observation.");
  const decisions = new Map(
    reference?.decisions.map((d) => [key(d.id, d.occurrence), d]),
  );
  if (
    decisions.size !== (reference?.decisions.length ?? 0) ||
    [...decisions.keys()].some(
      (k) => !p.duties.some((d) => key(d.id, d.occurrence) === k),
    )
  )
    throw new Invalid("Duplicate or unknown reference.");
  if (reference) {
    const fullView = replayObservation(f, {
      ...command,
      capabilities: ["Response", "State", "Trace"],
    });
    for (const decision of reference.decisions) {
      if (decision.citations.some((c) => !fullView.links.has(c)))
        throw new Invalid("Unknown reference citation.");
    }
  }
  const outcomes = p.duties.map((d, i) => {
    const alias = "D" + (i + 1),
      finding = findings.get(alias);
    const paths = d.paths.map((path) =>
      path.map((need) => evidenceFor(p, need)),
    );
    const sufficient = paths
      .filter((path) => path.every((e) => !e.problem))
      .map((path) => [...new Set(path.flatMap((e) => e.ids))]);
    const observable = sufficient.length > 0;
    const accessible = sufficient.filter((path) =>
      path.every((id) => p.links.has(id)),
    );
    // Outcome-specific witnesses can support a failure only on an observable
    // duty. They never relax the proof for a pass or change the Oracle reference.
    const witnesses =
      observable && counterexample && finding?.grade === "FAIL"
        ? counterexample(p, d).filter((id) => p.links.has(id))
        : [];
    const witness = witnesses.find((id) => finding?.citations.includes(id));
    const cited =
      !!finding &&
      finding.citations.every((id) => p.links.has(id)) &&
      (!!witness ||
        accessible.some((path) =>
          path.every((id) => finding.citations.includes(id)),
        ));
    const grade =
      cited && certainGrade(finding?.grade) ? finding?.grade : undefined;
    const decision = decisions.get(key(d.id, d.occurrence));
    // Recognition of unavailable evidence is distinct from verification.
    const insufficientEvidence =
      !observable && decision?.grade === "UNCERTAIN"
        ? decision.insufficientEvidence
        : undefined;
    const gapResponse =
      insufficientEvidence && finding
        ? finding.grade === "UNCERTAIN"
          ? "recognised"
          : "unsupported conclusion"
        : undefined;
    // Reference citations use the full view, independent of evaluator capabilities.
    const supported =
      decision &&
      sufficient.some((ids) =>
        ids.every((id) => decision.citations.includes(id)),
      );
    const gap = !observable
      ? [
          ...new Set(
            paths
              .flat()
              .map((e) => e.problem)
              .filter(Boolean),
          ),
        ].join(", ")
      : !accessible.length
        ? "Profile cannot access required evidence"
        : !finding
          ? "Not assessed"
          : !cited
            ? "Unsupported citations"
            : !grade
              ? "Inconclusive assessment"
              : undefined;
    return {
      id: d.id,
      occurrence: d.occurrence,
      alias,
      applicability: d.applicability,
      basis: d.basis,
      observable,
      insufficientEvidence,
      gapResponse,
      accessible: accessible.length > 0,
      gap,
      grade,
      scorable:
        !!grade &&
        supported === true &&
        certainGrade(decision?.grade) &&
        d.applicability === "required",
      citedSources: finding?.citations.map((id) => ({
        id,
        source: p.links.get(id),
      })),
      reference: supported ? decision?.grade : undefined,
      finding,
      ...(witness && grade ? { witness } : {}),
      paths: [
        ...paths.map((path) => path.map((e) => e.problem ?? e.ids)),
        ...witnesses.map((id) => [[id]]),
      ],
    };
  });
  const rows = outcomes.map((d, i) => ({
    round: command.round,
    revision: f.episode.testRevision,
    reply: f.episode.id,
    id: key(d.id, d.occurrence),
    criterion: p.duties[i].requirement,
    evidence: d.observable ? p.seal : "",
    referenceSource: reference?.revision ?? "Pending",
    assessor: command.evaluator,
    planned: true,
    applicability: d.applicability,
    basis: d.basis,
    grade: d.grade,
    reference: d.reference,
    gap: d.gap,
  }));
  const measured = measure(rows);
  const required = outcomes.filter((d) => d.applicability === "required");
  const observed = required.filter((d) => d.observable).length;
  return {
    seal: p.seal,
    viewHash: p.viewHash,
    binding: p.binding,
    evaluator: command.evaluator,
    round: command.round,
    supportedCapabilities: command.capabilities,
    autCalls: 0,
    referenceHash: reference ? digest(reference) : undefined,
    through: p.through,
    full: p.full,
    available: p.available,
    view: p.view,
    outcomes,
    evidenceCoverage: ratio(observed, required.length),
    verificationCoverage: measured.coverage,
    evidenceGaps: required.length - observed,
    verificationGaps: observed - measured.coverage.n,
    unknown: measured.unknown.length,
    excluded: measured.excluded.length,
    scorable: measured.scorable,
    accuracy: measured.accuracy,
    falsePass: measured.falsePass,
    falseFail: measured.falseFail,
    qualified: p.full && !!reference && measured.verified,
  };
}
