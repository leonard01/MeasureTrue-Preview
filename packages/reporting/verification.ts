import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import type { Judgment } from "../contracts/index.ts";
export function originOf(j: Judgment) {
  return j.acceptedProposal
    ? "Human accepted proposal"
    : j.assisted
      ? "Assisted human judgment"
      : "Independent human judgment";
}

export const inclusion =
  "verification-v2.1 · one final grade per round, revision, reply and duty. Only evidenced exclusions leave scope. Score conclusive grades against conclusive references.";
export type JudgmentRow = {
  round: string;
  revision: string;
  reply: string;
  id: string;
  criterion: string;
  evidence: string;
  referenceSource: string;
  assessor: string;
  planned: boolean;
  grade?: string;
  reference?: string;
  gap?: string;
  applicability?: "required" | "excluded" | "unknown";
  basis?: string;
};
export const certainGrade = (g?: string) => g === "PASS" || g === "FAIL";
export function ratio(n: number, d: number) {
  return { n, d, percent: d ? Math.round((1000 * n) / d) / 10 : null };
}
export function measure(input: JudgmentRow[]) {
  const unique = new Map<string, JudgmentRow>();
  for (const r of input) {
    const k = JSON.stringify([r.round, r.revision, r.reply, r.id]);
    const old = unique.get(k);
    if (old && digest(old) !== digest(r))
      throw new Invalid("Conflicting final judgments for one obligation.");
    unique.set(k, r);
  }
  const rows = [...unique.values()];
  const excluded = rows.filter(
    (r) => r.applicability === "excluded" && r.basis?.trim(),
  );
  const unknown = rows.filter(
    (r) =>
      r.applicability === "unknown" ||
      (r.applicability === "excluded" && !r.basis?.trim()),
  );
  const duties = rows.filter(
    (r) => !r.applicability || r.applicability === "required",
  );
  const covered = duties.filter((r) => !!r.evidence && certainGrade(r.grade));
  const scored = covered.filter((r) => certainGrade(r.reference));
  const matches = scored.filter((r) => r.grade === r.reference);
  const decisions = scored.filter((r) => r.id === "decision");
  const count = (g: string) => scored.filter((r) => r.reference === g);
  const mistakes = (g: string) => count(g).filter((r) => r.grade !== g).length;
  const sources: Record<string, number> = {};
  for (const r of duties)
    sources[r.referenceSource] = (sources[r.referenceSource] ?? 0) + 1;
  const gaps = duties
    .filter((r) => !scored.includes(r))
    .map((r) => ({
      ...r,
      required: true,
      reason: !r.evidence
        ? "Missing evidence"
        : r.gap ||
          (!certainGrade(r.grade)
            ? r.planned
              ? "Inconclusive or missing verdict"
              : "No mapped check"
            : "Reference unresolved"),
    }));
  return {
    planned: duties.filter((r) => r.planned).length,
    applicable: duties.length,
    coverage: ratio(covered.length, duties.length),
    scorable: ratio(scored.length, duties.length),
    accuracy: ratio(matches.length, scored.length),
    decisionAccuracy: ratio(
      decisions.filter((r) => r.grade === r.reference).length,
      decisions.length,
    ),
    falsePass: ratio(mistakes("FAIL"), count("FAIL").length),
    falseFail: ratio(mistakes("PASS"), count("PASS").length),
    sources,
    gaps,
    excluded,
    unknown,
    verified:
      duties.length > 0 && !unknown.length && matches.length === duties.length,
  };
}
export function scopeOf(rows: JudgmentRow[]) {
  return digest([
    inclusion,
    rows.map(
      ({
        round,
        revision,
        reply,
        id,
        evidence,
        reference,
        referenceSource,
        applicability,
        basis,
      }) => [
        round,
        revision,
        reply,
        id,
        evidence,
        reference,
        referenceSource,
        applicability,
        basis,
      ],
    ),
  ]);
}
export type Work = {
  id: string;
  stage: string;
  calls: number;
  tokens: number | null;
  elapsedMs: number;
  queueMs: number;
  humanReviews: number;
  cost: number | null;
};
export function resources(work: Work[]) {
  const stages = new Map<string, Work>();
  for (const w of work) {
    const prior = stages.get(w.id);
    if (prior && digest(prior) !== digest(w))
      throw new Invalid("Conflicting shared stage.");
    stages.set(w.id, w);
  }
  const rows = [...stages.values()];
  const sum = (
    key: keyof Pick<
      Work,
      "calls" | "tokens" | "elapsedMs" | "queueMs" | "humanReviews" | "cost"
    >,
  ) => rows.reduce((n, r) => n + (r[key] ?? 0), 0);
  return {
    calls: sum("calls"),
    tokens: rows.some((r) => r.tokens === null) ? null : sum("tokens"),
    stageMs: sum("elapsedMs"),
    queueMs: sum("queueMs"),
    humanReviews: sum("humanReviews"),
    humanActiveMs: sum("humanReviews") ? null : 0,
    tools: 0,
    cost: rows.some((r) => r.cost === null) ? null : sum("cost"),
  };
}
export function sealReport<T extends object>(report: T) {
  return { ...report, seal: digest(report) };
}
