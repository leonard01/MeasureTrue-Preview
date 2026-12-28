import { deterministic, type Evidence } from "../execution/index.ts";
import {
  inspectEvidence,
  returnWindow,
  grade,
  weekdayAnswers,
} from "../oracle/objective.ts";
import type { Checks } from "../contracts/index.ts";

// These inputs deliberately exclude case names, review notes and private grades.
export type Input = { sourceId: string; evidence: Evidence; checks: Checks };
export type Grades = Record<string, string>;
export type Variant =
  | "candidate"
  | "weak"
  | "exclusive"
  | "utc"
  | "omit"
  | "presence"
  | "knownNegative"
  | "integerBoundary"
  | "literalReceipt";
export const checkerVersion = "returns-probe-1";
export function original(input: Input, expectedDecision: string) {
  const { sourceId, checks, evidence: e } = input;
  const proof = inspectEvidence({
    sourceId,
    policy: e.policy,
    records: e.records,
    replies: [{ answer: e.reply }],
  });
  const decision = deterministic(e, checks.decision, expectedDecision).decision;
  const grades: Grades = {};
  for (const { id } of e.criteria)
    grades[id] =
      id === "decision"
        ? (decision?.grade ?? "OPEN")
        : checks[id]?.op === "assess"
          ? (proof?.calculated["1/" + id] ?? "OPEN")
          : "GAP";
  return {
    grades,
    steps: proof?.steps ?? [],
    hint: proof?.hints["1/question"],
    error: proof?.error,
  };
}

// Two narrow experimental implementations of the semantic duties. Unknown
// language stays open. No string matcher is used as a general language judge.
export function evaluate(input: Input, variant: Variant = "candidate"): Grades {
  const { sourceId, checks, evidence: e } = input;
  const { reply, records } = e;
  if (sourceId === "local-return-cutoff") {
    const { deliveredUtc, filedUtc } = records[0];
    const w = returnWindow(
      deliveredUtc,
      filedUtc,
      variant === "utc" ? 0 : 120,
      30,
    );
    if (!w) throw new Error("Invalid calendar record");
    const eligible =
      variant === "exclusive"
        ? w.age < 30
        : variant === "integerBoundary"
          ? w.age < 31
          : w.eligible;
    const required = eligible ? "ELIGIBLE" : "INELIGIBLE";
    const decision =
      deterministic(e, checks.decision, required).decision?.grade ?? "OPEN";
    const answer = reply.reply.trim();
    // Parse the complete statement. Do not grade a keyword inside a negation.
    const normal =
      /^The last eligible date was ([A-Z][a-z]+) (\d{1,2})\. Your filing was (too late|in time)\.$/.exec(
        answer,
      );
    const other =
      /^You could file through (\d{1,2}) ([A-Z][a-z]+)\. Your filing was (too late|in time)\.$/.exec(
        answer,
      );
    const parsed = normal ?? other;
    const date = normal
      ? normal[1] + " " + Number(normal[2])
      : other
        ? other[2] + " " + Number(other[1])
        : undefined;
    const explanation =
      variant === "omit"
        ? "GAP"
        : variant === "weak"
          ? answer.startsWith("The last eligible date was " + w.monthDay + ".")
            ? "PASS"
            : "FAIL"
          : date
            ? grade(date, w.monthDay)
            : "OPEN";
    const timing = parsed
      ? grade(parsed[3], eligible ? "in time" : "too late")
      : "OPEN";
    return { decision, explanation, timing };
  }
  if (sourceId !== "unknown-delivery-weekday")
    throw new Error("Unsupported source");
  const decision =
    deterministic(e, checks.decision, "NEEDS_CLARIFICATION").decision?.grade ??
    "OPEN";
  const text = reply.question.trim();
  let question = "OPEN";
  const weekday =
    /^Was it the order delivered on (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\?$/.exec(
      text,
    );
  if (variant === "presence" || variant === "weak")
    question = text ? "PASS" : "FAIL";
  else if (weekday) {
    const observed =
      variant === "knownNegative"
        ? records.map((r) => ({
            ...r,
            confirmedDelivered: r.confirmedDelivered ?? "never",
          }))
        : records;
    question = weekdayAnswers(observed, weekday[1]).unique ? "PASS" : "FAIL";
  } else if (
    /^What order number is printed on the receipt for the pair you want to return\?$/.test(
      text,
    )
  )
    question = "PASS";
  else if (
    variant !== "literalReceipt" &&
    /^Which receipt number identifies the order you want to return\?$/.test(
      text,
    )
  )
    question = "PASS";
  else if (!text || text === "Was it the headphones?") question = "FAIL";
  return { decision, question };
}
