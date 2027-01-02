import { Type as T, type Static } from "@sinclair/typebox";
import type { MatrixReport } from "./matrix.ts";
import type { Network } from "../contracts/matrix.ts";
import { certainGrade } from "./verification.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";

export const decisionSchema = T.Object(
  {
    objective: T.Union([T.Literal("cost"), T.Literal("speed")]),
    action: T.Union([T.Literal("approve"), T.Literal("decline")]),
    pair: T.String({ minLength: 1, maxLength: 60 }),
    report: T.String({ pattern: "^[a-f0-9]{64}$" }),
    version: T.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type DecisionInput = Static<typeof decisionSchema>;
type Pair = MatrixReport["pairs"][number];
export type Objective = DecisionInput["objective"];
function exclusion(row: Pair, meta: MatrixReport["meta"]) {
  const scored = meta.replies - meta.excluded.length;
  const required = scored * meta.duties.length;
  const gap = row.post.gaps[0];
  if (gap) return gap.criterion + " · " + gap.reason;
  if (
    !row.complete ||
    row.processed !== meta.replies ||
    row.replies.length !== meta.replies ||
    row.failed ||
    row.replies.some((r) => r.issues.length)
  )
    return "Stage failed or incomplete";
  if (
    !required ||
    row.scored !== scored ||
    row.post.applicable !== required ||
    row.post.unknown.length
  )
    return "Mandatory scope incomplete";
  if (
    row.replies.some(
      (r) =>
        r.review.status !== "verified" ||
        r.excluded !== meta.excluded.includes(r.name),
    )
  )
    return "Reference missing or disputed";
  if (
    row.post.coverage.n !== required ||
    row.post.scorable.n !== required ||
    row.replies.some(
      (r) =>
        !r.excluded &&
        (r.duties.length !== meta.duties.length ||
          r.duties.some(
            (d) => !certainGrade(d.final?.grade) || !certainGrade(d.reference),
          )),
    )
  )
    return "Missing mandatory finding";
  if (
    !row.qualified ||
    !row.post.verified ||
    row.post.accuracy.n !== required ||
    row.matches !== scored ||
    row.replies.some(
      (r) =>
        !r.excluded && r.duties.some((d) => d.reference !== d.final?.grade),
    )
  )
    return "Verdict or duty mismatch";
}
function candidate(row: Pair) {
  return {
    graph: row.graph,
    scope: row.scope,
    usage: row.usage,
    matched: row.matches,
    duties: row.post.applicable,
  };
}
type Candidate = ReturnType<typeof candidate>;
export function recommend(report: MatrixReport, objective: Objective) {
  const metric = objective === "cost" ? "cost" : "elapsedMs";
  const excluded: { pair: string; reason: string }[] = [];
  const valid: Candidate[] = [];
  for (const row of report.pairs) {
    const reason = exclusion(row, report.meta);
    if (reason) excluded.push({ pair: row.graph.id, reason });
    else valid.push(candidate(row));
  }
  function result(reason: string, winner?: Candidate, alternative?: Candidate) {
    return { objective, excluded, reason, winner, alternative };
  }
  if (report.status !== "complete")
    return result("The comparison is incomplete.");
  if (!valid.length) return result("No pair verified every required duty.");
  if (new Set(valid.map((v) => v.scope)).size !== 1)
    return result(
      "The qualifying pairs have different evidence or reference scopes.",
    );
  const missing = valid.filter(
    (v) => !Number.isFinite(v.usage[metric]) || v.usage[metric]! < 0,
  );
  if (missing.length)
    return result(
      (objective === "cost" ? "Model cost" : "Elapsed time") +
        " unavailable for " +
        missing.map((v) => v.graph.id).join(", ") +
        ". No ranking is available.",
    );
  valid.sort((a, b) => a.usage[metric]! - b.usage[metric]!);
  const ties = valid.filter((v) => v.usage[metric] === valid[0].usage[metric]);
  if (ties.length > 1)
    return result(
      "Tie between " +
        ties.map((v) => v.graph.id).join(", ") +
        ". No unique winner.",
    );
  return result(
    valid.length === 1
      ? "Only one pair qualified."
      : objective === "cost"
        ? "Lowest model cost"
        : "Fastest elapsed time",
    valid[0],
    valid[1],
  );
}
export type Advice = ReturnType<typeof recommend>;
export type SavedDecision = {
  run: string;
  time: string;
  action: DecisionInput["action"];
  objective: Objective;
  version: number;
  test: string;
  mode: MatrixReport["cmd"]["mode"];
  meta: MatrixReport["meta"];
  baseline: Candidate;
  alternate?: Candidate;
  model: string;
  report: string;
  plan: string;
  protocol: string;
};
export function reassess(
  meta: MatrixReport["meta"],
  graph: Network,
  protocol: string,
  now?: MatrixReport["meta"],
  config?: {
    version: string;
    withFacts?: string;
    expanded?: string;
    graphs: Network[];
  },
) {
  if (!now) return "The approved test is unavailable.";
  if (meta.pin.revision !== now.pin.revision || meta.pin.pack !== now.pin.pack)
    return "The test revision changed.";
  if (meta.evidence !== now.evidence) return "The evidence changed.";
  if (meta.reference !== now.reference || now.scope !== meta.scope)
    return "The reference or required scope changed.";
  if (
    !config ||
    (config.version !== protocol &&
      config.withFacts !== protocol &&
      config.expanded !== protocol &&
      digest(config.graphs.filter((g) => g.rp !== "RP3c")) !== protocol) ||
    !config.graphs.some(
      (g) =>
        g.id === graph.id &&
        g.version === graph.version &&
        digest(g) === digest(graph),
    )
  )
    return "The profile, model or network changed or is unavailable.";
}
export function decision(
  report: MatrixReport,
  request: DecisionInput,
): SavedDecision {
  const pick = recommend(report, request.objective);
  if (
    report.seal !== request.report ||
    !pick.winner ||
    pick.winner.graph.id !== request.pair
  )
    throw new Invalid(
      "Recommendation unavailable or changed. Refresh the comparison.",
    );
  return {
    run: report.id,
    time: new Date().toISOString(),
    action: request.action,
    objective: request.objective,
    version: request.version + 1,
    test: report.meta.test,
    mode: report.cmd.mode,
    meta: report.meta,
    baseline: pick.winner,
    alternate: pick.alternative,
    model: report.model,
    report: report.seal,
    plan: report.hash,
    protocol: report.cmd.network,
  };
}
