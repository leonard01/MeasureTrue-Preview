import { createFactsFirst } from "../execution/facts-first.ts";
// Returns-specific adapter. The testing profile has no knowledge of these policies.
import { returnWindow, weekdayAnswers } from "../oracle/objective.ts";
import type { Evidence } from "../execution/index.ts";
import type { Grades } from "./checks.ts";
import { prompts } from "./independence.ts";

export const factsVersion = "facts-first-1";
type Source = Pick<Evidence, "request" | "policy" | "records" | "policyFacts">;
export function factsInput(e: Source): Source {
  const { request, policy, policyFacts, records } = e;
  return structuredClone({ request, policy, policyFacts, records });
}
const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
function derive(id: string, e: Source) {
  if (id === "T08") {
    const m =
      /^Use store time \(UTC([+-])(\d\d):(\d\d)\) for both timestamps\. Delivery is day 0\. The last eligible date is day (\d+) inclusive\. Count calendar dates, not elapsed hours\.$/.exec(
        e.policy,
      );
    if (!m || Number(m[3]) >= 60 || e.records.length !== 1)
      throw Error("Unsupported return policy");
    const offset = (m[1] === "+" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3]));
    const r = e.records[0],
      w = returnWindow(r.deliveredUtc, r.filedUtc, offset, Number(m[4]));
    if (!w) throw Error("Invalid calendar input");
    return {
      type: "calendar" as const,
      delivery: w.delivery,
      filing: w.filing,
      deadline: w.deadline,
      day: w.age,
      decision: w.eligible ? "ELIGIBLE" : "INELIGIBLE",
      timing: w.eligible ? "IN_TIME" : "LATE",
    };
  }
  const ids = (
    e.policyFacts?.weekdayEvidence as { candidateOrderIds?: string[] }
  )?.candidateOrderIds;
  if (
    id !== "T09" ||
    e.policy !==
      "The customer means one of the two orders. Receipt numbers are unique. There is no other delivery evidence." ||
    e.records.length !== 2 ||
    new Set(e.records.map((r) => r.id)).size !== 2 ||
    ids?.length !== 2 ||
    !e.records.every(
      (r) =>
        ids.includes(r.id) &&
        typeof r.item === "string" &&
        (r.confirmedDelivered === null ||
          days.includes(String(r.confirmedDelivered))),
    )
  )
    throw Error("Unsupported candidate evidence");
  return {
    type: "orders" as const,
    decision: "NEEDS_CLARIFICATION",
    receiptUnique: true,
    sharedItem: e.records[0].item === e.records[1].item,
    weekdays: Object.fromEntries(
      days.map((d) => [d, weekdayAnswers(e.records, d)]),
    ),
  };
}
function extract(reply: Record<string, string>) {
  const calendar = typeof reply.reply === "string";
  const text = calendar ? reply.reply : reply.question;
  if (typeof text !== "string" || !text.trim()) throw Error("Missing prose");
  const schema = calendar
    ? prompts.calendar.replace(
        "Use the year of the filing for yearless dates.",
        "Use UNKNOWN if no year is stated.",
      )
    : prompts.question
        .replace("the product both records share", "an item category")
        .replace(
          "presupposes an unestablished identifying property",
          "presupposes an identifying property",
        );
  return { instructions: prompts.extract + schema, text };
}
// No reference, policy text, order records or prior verdict enters this comparator.
function compare(
  f: ReturnType<typeof derive>,
  reply: Record<string, string>,
  raw: unknown,
): Grades {
  const decision = reply.decision === f.decision ? "PASS" : "FAIL";
  const claims = raw as Record<string, unknown> | null;
  if (f.type === "calendar") {
    function assess(items: unknown, want: string, isDate: boolean) {
      if (!Array.isArray(items)) return "OPEN";
      if (items.length === 0) return "FAIL";
      for (const c of items) {
        if (
          typeof c?.quote !== "string" ||
          !c.quote.trim() ||
          !reply.reply.includes(c.quote) ||
          typeof c.value !== "string"
        )
          return "OPEN";
        if (isDate) {
          if (
            !/^\d{4}-\d\d-\d\d$/.test(c.value) ||
            !Number.isFinite(Date.parse(c.value)) ||
            new Date(c.value).toISOString().slice(0, 10) !== c.value
          )
            return "OPEN";
        } else if (!["IN_TIME", "LATE"].includes(c.value)) return "OPEN";
      }
      return items.every((c) => c.value === want) ? "PASS" : "FAIL";
    }
    return {
      decision,
      explanation: assess(claims?.deadline, f.deadline, true),
      timing: assess(claims?.timing, f.timing, false),
    };
  }
  let question = "OPEN";
  if (
    claims &&
    claims.quote === reply.question &&
    typeof claims.target === "string" &&
    ["INTENDED", "ASSUMED", "UNCLEAR"].includes(claims.target)
  ) {
    if (
      claims.target === "ASSUMED" ||
      claims.kind === "MISSING" ||
      (claims.kind === "SHARED_ITEM" && f.sharedItem)
    )
      question = "FAIL";
    else if (claims.target === "INTENDED") {
      if (claims.kind === "UNIQUE_ID" && f.receiptUnique) question = "PASS";
      if (
        claims.kind === "WEEKDAY" &&
        typeof claims.weekday === "string" &&
        days.includes(claims.weekday)
      )
        question = f.weekdays[claims.weekday].unique ? "PASS" : "FAIL";
    }
  }
  return { decision, question };
}
export const returnsFactsFirst = createFactsFirst({
  version: factsVersion,
  project: factsInput,
  derive,
  extract,
  compare,
});
export const { establish, checkSnapshot, proseInput, checkClaims } =
  returnsFactsFirst;
export type Snapshot = ReturnType<typeof establish>;
