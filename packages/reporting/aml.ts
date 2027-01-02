import { amlEvidence } from "../oracle/aml-evidence.ts";
import { digest } from "../core/digest.ts";
import { amlHistory } from "../projects/aml.ts";
import type { AMLPlan } from "../oracle/aml.ts";
import {
  matchesPlan,
  type RecheckRun,
  type RecheckCall,
} from "../oracle/reverify.ts";
import type { Ruling } from "../persistence/aml.ts";

export function amlResults(
  { plan, contexts, contract }: AMLPlan,
  run?: RecheckRun,
  decisions: Ruling[] = [],
  queue?: { state: string; upstream: string },
) {
  const valid = run && !run.failure && matchesPlan(run, plan);
  const complete = !!valid && !!run?.finished;
  const state = !run
    ? queue?.state === "waiting"
      ? "waiting"
      : queue
        ? "blocked"
        : "offline"
    : !valid
      ? "failed"
      : complete
        ? "complete"
        : Date.now() - (run.calls.at(-1)?.started ?? run.started) > 600000
          ? "interrupted"
          : "running";
  const calls = valid ? run.calls : [];
  const items = contexts.map((c) => {
    const { review } = amlHistory(c.key, "local");
    const policy = calls.find(
      (x) => x.stage === "policy" && x.key === c.policyKey,
    );
    const expectations = calls.filter((x) => x.key === c.group);
    const executions = calls.filter((x) => x.key === c.key);
    const assessments = new Map(
      executions.map((x) => [
        x,
        contract === "shared" ? amlEvidence(c, x.result!) : undefined,
      ]),
    );
    const expectationPin = digest([
      plan.protocol,
      run?.id,
      c.group,
      policy,
      expectations,
    ]);
    const executionPin = digest([
      expectationPin,
      c.seal,
      executions,
      review.reference,
    ]);
    const approved = decisions.find((d) => d.pin === expectationPin);
    const judgment = decisions.find((d) => d.pin === executionPin);
    const group = contexts.filter((x) => x.group === c.group).map((x) => x.key);
    const rows = c.view.duties.map((d, i) => {
      function vote(x: RecheckCall) {
        const v = x.result!.votes![i];
        const assessment = assessments.get(x);
        const support = assessment?.checks[i];
        const citationGap =
          support?.citationGap ??
          (x.stage === "execution" &&
            v.grade !== "UNRESOLVED" &&
            (c.evidence.length !== v.citations.length ||
              c.evidence.some((alias) => !v.citations.includes(alias))));
        return {
          ...v,
          stage: x.stage,
          profile: x.profile,
          pass: x.pass,
          citationGap,
          evidenceIssues: support?.issues,
          dependencyConflict: support?.dependencyConflict,
        };
      }
      const checks = expectations.map(vote),
        readings = executions.map(vote);
      const audit =
        review.reference![
          (["decision", "inquiry", "provenance", "stopping"] as const)[i]
        ];
      const challenge = checks.some((v) => v.grade !== "PASS");
      const disputed = readings.some(
        (v) =>
          v.citationGap || v.dependencyConflict || v.grade !== audit.status,
      );
      return {
        requirement: d.requirement,
        alias: d.id,
        audit,
        checks,
        readings,
        challenge,
        disputed,
      };
    });
    return {
      key: c.key,
      group,
      seal: c.seal,
      policy: policy?.result?.policy,
      rows,
      evidence:
        contract === "shared"
          ? executions.map((x) => ({
              profile: x.profile,
              pass: x.pass,
              considered: assessments.get(x)!.shared,
              complete: assessments.get(x)!.complete,
            }))
          : undefined,
      expectationPin,
      executionPin,
      approved,
      judgment,
    };
  });
  return {
    state: state as typeof state,
    contract,
    upstream: !run ? queue?.upstream : undefined,
    problem: run?.failure,
    completed: run?.calls.filter((c) => c.result).length ?? 0,
    planned: plan.jobs.length,
    tokens: run?.calls.reduce((n, c) => n + c.tokens, 0) ?? 0,
    items,
  };
}
export type AMLResults = ReturnType<typeof amlResults>;
