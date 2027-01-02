import { digest } from "../core/digest.ts";
import type { Inspection } from "../oracle/inventory-review.ts";
import type {
  RecheckRun,
  RecheckPlan,
  RecheckCall,
} from "../oracle/reverify.ts";

export type CheckState =
  "running" | "failed" | "ready" | "offline" | "complete" | "interrupted";
export function reviewResults(
  i: Inspection,
  key: string,
  plan: RecheckPlan,
  run: RecheckRun | undefined,
  state: CheckState,
  problem?: string,
) {
  const calls = run?.calls ?? [];
  const readings = calls.filter((c) => c.result && c.stage !== "execution");
  const policy = readings.find((c) => c.stage === "policy")?.result?.policy;
  const ready = !!policy && readings.length === 6;
  const expectationPin = ready
    ? digest([plan.protocol, run?.model, readings])
    : undefined;
  const view = i.view;
  const links = new Set(
    [
      ...(view.events ?? []),
      ...(view.windows ?? []),
      ...(view.state ?? []),
      ...view.records,
      ...(view.response ? [view.response] : []),
    ].map((r) => r.id),
  );
  const trace = calls.filter(
    (c) => c.key === key && c.stage === "execution" && c.result,
  );
  const done = state === "complete" && trace.length === 4;
  const rows = plan.ids.map((id, index) => {
    const row = i.rows.find((r) => r.id === id)!;
    function vote(c: RecheckCall) {
      const result = c.result!.votes![index];
      const citationGap =
        c.stage === "execution" &&
        result.grade !== "UNRESOLVED" &&
        (!!row.gap ||
          !row.citations.length ||
          row.citations.some((x) => !result.citations.includes(x)) ||
          result.citations.some((x) => !links.has(x)));
      return {
        ...result,
        profile: c.profile,
        pass: c.pass,
        stage: c.stage,
        citationGap,
      };
    }
    const expectations = readings.filter((c) => c.stage !== "policy").map(vote);
    const challenge = ready && expectations.some((v) => v.grade !== "PASS");
    const judgments = trace.map(vote);
    const agreement =
      done && judgments.every((j) => j.grade === judgments[0].grade);
    const unanimousOpen = agreement && judgments[0].grade === "UNRESOLVED";
    const original = !i.draft!.manual.includes(id);
    const citationGap = judgments.some((j) => j.citationGap);
    const suggestion =
      agreement &&
      !citationGap &&
      !challenge &&
      (!original || row.suggestion === judgments[0].grade)
        ? judgments[0].grade
        : "UNRESOLVED";
    return {
      id,
      expectations,
      challenge,
      judgments,
      agreement,
      unanimousOpen,
      citationGap,
      suggestion,
    };
  });
  const pin = done ? digest([expectationPin, i.seal, trace]) : undefined;
  return {
    state,
    problem,
    policy,
    expectationPin,
    pin,
    rows,
    completed: calls.filter((c) => c.result).length,
    planned: plan.jobs.length,
    histories: Object.keys(plan.seals).length,
    tokens: calls.reduce((n, c) => n + c.tokens, 0),
    milliseconds: run?.finished ? run.finished - run.started : undefined,
  };
}
export type Reverification = ReturnType<typeof reviewResults>;
