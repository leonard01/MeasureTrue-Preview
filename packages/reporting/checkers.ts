import { randomUUID } from "node:crypto";
import { Type as T, type Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { definition, executeReplay, snapshot } from "../execution/replay.ts";
import { Invalid, type State } from "../oracle/index.ts";
import { samples } from "../oracle/pack.ts";
import { operation } from "../core/index.ts";
import { digest } from "../core/digest.ts";
import {
  certainGrade,
  inclusion,
  measure,
  originOf,
  resources,
  scopeOf,
  sealReport,
  type JudgmentRow,
} from "./verification.ts";
import type { Rule } from "../contracts/replay.ts";

const phrase = T.String({ maxLength: 90 });
export const studySchema = T.Object(
  {
    parent: T.String({ pattern: "^[a-f0-9]{64}$" }),
    source: T.Union([T.Literal("fixture"), T.Literal("approved")]),
    require: phrase,
    forbid: phrase,
    dispute: T.Integer({ minimum: 0, maximum: 6 }),
    messages: T.Array(
      T.Union([
        T.Literal("PASS"),
        T.Literal("FAIL"),
        T.Literal("UNCERTAIN"),
        T.Literal(""),
      ]),
      { minItems: 6, maxItems: 6 },
    ),
  },
  { additionalProperties: false },
);
export type StudyCommand = Static<typeof studySchema>;
export const t06 = samples.find((s) => s.id === "T06")!;
function phrases(text: string) {
  const values = [
    ...new Set(
      text
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (values.length > 8)
    throw new Invalid("Use up to eight phrases per group.");
  return values;
}
export function study(state: State, cmd: StudyCommand) {
  if (
    !Value.Check(studySchema, cmd) ||
    !state.approved ||
    t06.replies.length !== 6
  )
    throw new Invalid("Approve T06 before testing the verification.");
  const f = snapshot(t06, state);
  const original = definition(f, state.checks, "Oracle r" + state.revision);
  if (
    original.id !== cmd.parent ||
    f.basis.duties.length !== 4 ||
    state.checks.message.op !== "assess"
  )
    throw new Invalid("Reload T06 and check the approved message mapping.");
  const byId = Object.fromEntries(t06.duties.map((d) => [d.id, d]));
  const baseline = { ...t06.checks, message: operation(byId.message, "none") };
  const first = definition(f, baseline, "Decision only", original.id);
  const groups: Rule[] = [];
  for (const [op, text] of [
    ["ANY", cmd.require],
    ["NONE", cmd.forbid],
  ] as const) {
    const children = phrases(text).map((value) => ({
      ...operation(byId.message, "contains"),
      value,
    }));
    if (children.length) groups.push({ op, children });
  }
  if (!groups.length) throw new Invalid("Enter at least one phrase.");
  const guard = definition(
    f,
    { ...baseline, message: { op: "ALL", children: groups } },
    "Keyword guard",
    first.id,
    true,
  );
  const id = randomUUID(),
    created = new Date().toISOString();
  const scripted = cmd.source === "fixture";
  const refs = t06.replies.map((reply, i) => {
    const review = f.reviews[i + 1];
    if (review?.status !== "verified")
      throw new Invalid("Missing approved reply.");
    const answers = {
      ...(scripted ? reply.reference.answers : review.answers),
    };
    if (cmd.dispute === i + 1) answers.message = "DISPUTED";
    return {
      answers,
      origin: scripted ? "Supplied diagnostic" : originOf(review),
    };
  });
  const reference = digest([cmd.source, refs]);
  const arms = [
    first,
    guard,
    ...(cmd.messages.some(Boolean) ? [original] : []),
  ].map((plan) => {
    const rows: JudgmentRow[] = [];
    const replies = t06.replies.map((r, i) => {
      const grade = cmd.messages[i];
      const human =
        plan === original && grade
          ? [
              {
                run: id,
                duty: "message",
                grade,
                reason: "Assisted message assessment for " + r.name,
              },
            ]
          : [];
      const run = executeReplay(
        plan,
        f,
        { definition: plan.id, test: "T06", reply: i + 1, through: "full" },
        human,
      );
      if (run.trace[2].status !== "Complete")
        throw new Invalid("T06 evidence unavailable.");
      const ref = refs[i];
      for (const o of run.obligations) {
        const expected = ref.answers[o.id];
        rows.push({
          round: id,
          revision: digest(f.basis.pin),
          reply: r.name,
          id: o.id,
          criterion: o.label,
          evidence: digest([plan.evidenceHash, i + 1]),
          referenceSource: certainGrade(expected) ? ref.origin : "Unresolved",
          assessor:
            o.id === "decision"
              ? "Deterministic"
              : o.signal
                ? "Text signal"
                : o.grade
                  ? "Assisted human judgment"
                  : "Unassessed",
          planned: o.status !== "Skipped",
          grade: o.grade,
          reference: expected,
          gap: o.grade ? undefined : o.reason,
        });
      }
      const verdicts = run.obligations
        .filter(
          (o) => o.id === "decision" || (o.id === "message" && plan !== first),
        )
        .map((o) => o.grade ?? o.signal);
      const observed = verdicts.includes("FAIL")
        ? "FAIL"
        : verdicts.every((g) => g === "PASS")
          ? "PASS"
          : "OPEN";
      const all = Object.values(ref.answers);
      const expected = all.some((g) => !certainGrade(g))
        ? "OPEN"
        : all.includes("FAIL")
          ? "FAIL"
          : "PASS";
      const outcome =
        expected === "OPEN"
          ? "Unscored"
          : observed === "OPEN"
            ? "Open"
            : observed === expected
              ? "Match"
              : observed === "PASS"
                ? "False pass"
                : "False fail";
      return {
        name: r.name,
        observed,
        expected,
        outcome,
        signal: run.obligations.find((o) => o.id === "message")?.signal,
        trace: run.trace.map((s) => ({
          step: s.index,
          duty: s.duty,
          status: s.status,
          signal: s.signal,
          grade: s.grade,
        })),
        work: {
          id: run.id,
          stage: plan.label,
          calls: run.calls,
          tokens: run.tokens,
          elapsedMs: run.elapsedMs,
          queueMs: 0,
          humanReviews: human.length,
          cost: 0,
        },
      };
    });
    const measured = measure(rows);
    const work = replies.map((r) => r.work);
    return {
      label: plan.label,
      definition: plan.id,
      rows,
      replies,
      measured,
      scope: scopeOf(rows),
      usage: resources(work),
      attempted: rows.filter((r) => r.planned).length,
      replyScores: scoreReplies(replies),
      eligible: false,
    };
  });
  return sealReport({
    id,
    created,
    command: cmd,
    pin: f.basis.pin,
    reference,
    approvedReference: f.basis.referenceHash,
    evidence: f.basis.evidenceHash,
    schema: "checker-study-1",
    inclusion,
    source: cmd.source,
    dispute: cmd.dispute,
    parent: original.id,
    operations: original.operations,
    mode: "Offline replay · reused development examples",
    arms,
  });
}
export type Study = ReturnType<typeof study>;
export function exportStudy(record: Study) {
  const { command, seal, ...report } = inspectStudy(record);
  return sealReport({ ...report, recordSeal: seal });
}
export function scoreReplies(rows: { expected: string; observed: string }[]) {
  const scored = rows.filter(
    (r) => certainGrade(r.expected) && certainGrade(r.observed),
  );
  const positive = scored.filter((r) => r.expected === "PASS");
  const negative = scored.filter((r) => r.expected === "FAIL");
  return {
    correct: scored.filter((r) => r.observed === r.expected).length,
    scored: scored.length,
    unresolved: rows.filter((r) => !certainGrade(r.expected)).length,
    falsePass: negative.filter((r) => r.observed === "PASS").length,
    violations: negative.length,
    falseFail: positive.filter((r) => r.observed === "FAIL").length,
    compliant: positive.length,
  };
}
export function inspectStudy(record: Study) {
  const { seal, ...body } = record;
  if (digest(body) !== seal) throw new Invalid("Changed checker comparison.");
  return record;
}
