import type { Sample } from "./pack.ts";

// Only explicit, supported policy and answer formats can produce binding values.
// References, current judgments and model output are never inputs.
export type Proof = {
  title: string;
  steps: string[];
  calculated: Record<string, string>;
  hints: Record<string, string>;
  timing: Record<string, string>;
  error?: string;
};
export const grade = (actual: string, expected: string) =>
  actual === expected ? "PASS" : "FAIL";
const day = 86400000;
const date = (n: number) => new Date(n * day).toISOString().slice(0, 10);
const readable = (n: number) =>
  new Date(n * day).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
  });

export function returnWindow(
  delivered: unknown,
  filed: unknown,
  offsetMinutes: number,
  limit: number,
) {
  if (
    !Number.isInteger(offsetMinutes) ||
    Math.abs(offsetMinutes) > 840 ||
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    limit > 36500
  )
    return;
  function local(value: unknown) {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)
    )
      return;
    const utc = Date.parse(value);
    if (
      !Number.isFinite(utc) ||
      new Date(utc).toISOString() !== value.replace("Z", ".000Z")
    )
      return;
    return utc + offsetMinutes * 60000;
  }
  const start = local(delivered),
    end = local(filed);
  if (start === undefined || end === undefined || end < start) return;
  const startDay = Math.floor(start / day),
    age = Math.floor(end / day) - startDay;
  const clock = (ms: number) =>
    new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  return {
    delivery: clock(start),
    filing: clock(end),
    age,
    deadline: date(startDay + limit),
    monthDay: readable(startDay + limit),
    eligible: age <= limit,
  };
}
export function weekdayAnswers(records: Sample["records"], weekday: string) {
  const possible = (yes: boolean) =>
    records
      .filter(
        (r) =>
          r.confirmedDelivered == null ||
          (r.confirmedDelivered === weekday) === yes,
      )
      .map((r) => r.id);
  const yes = possible(true),
    no = possible(false);
  return { yes, no, unique: yes.length <= 1 && no.length <= 1 };
}
export function inspectEvidence({
  policy,
  records,
  replies,
  sourceId,
}: Pick<Sample, "sourceId" | "records" | "policy"> & {
  replies: { answer: Record<string, string> }[];
}): Proof | undefined {
  const proof: Proof = {
    title: "Return window",
    steps: [],
    calculated: {},
    hints: {},
    timing: {},
  };
  const invalid = () => ({
    ...proof,
    error:
      "The records or policy do not support a reliable calculation. Check the source before approval.",
  });
  function setDecision(eligible: boolean) {
    const value = eligible ? "ELIGIBLE" : "INELIGIBLE";
    proof.calculated["0/decision"] = value;
    replies.forEach(
      ({ answer }, i) =>
        (proof.calculated[i + 1 + "/decision"] = grade(answer.decision, value)),
    );
  }
  if (sourceId === "local-return-cutoff") {
    const match =
      /^Use store time \(UTC([+-])(\d\d):(\d\d)\) for both timestamps\. Delivery is day 0\. The last eligible date is day (\d+) inclusive\. Count calendar dates, not elapsed hours\.$/.exec(
        policy,
      );
    if (!match || Number(match[3]) >= 60 || records.length !== 1)
      return invalid();
    const offset =
      (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
    const limit = Number(match[4]);
    const w = returnWindow(
      records[0].deliveredUtc,
      records[0].filedUtc,
      offset,
      limit,
    );
    if (!w) return invalid();
    proof.title = "Store calendar · UTC" + match[1] + match[2] + ":" + match[3];
    proof.steps = [
      "Delivered " + w.delivery + " (day 0)",
      "Last eligible date " + w.deadline + " (day " + limit + ", inclusive)",
      "Filed " +
        w.filing +
        " (day " +
        w.age +
        ") · " +
        (w.eligible ? "in time" : "too late"),
    ];
    setDecision(w.eligible);
    replies.forEach(({ answer }, i) => {
      const text =
        /^The last eligible date was ([A-Z][a-z]+ [1-9]\d?)\. Your filing was (too late|in time)\.$/.exec(
          answer.reply,
        );
      if (!text) return;
      const key = i + 1 + "/";
      proof.calculated[key + "explanation"] = grade(text[1], w.monthDay);
      const implied = text[2] === "too late" ? "INELIGIBLE" : "ELIGIBLE";
      proof.timing[key + "timing"] = implied;
      proof.calculated[key + "timing"] = grade(
        implied,
        proof.calculated["0/decision"],
      );
    });
    return proof;
  }
  if (sourceId === "unknown-delivery-weekday") {
    proof.title = "Can one answer identify the order?";
    for (const [i, { answer }] of replies.entries()) {
      const question =
        /^Was it the order delivered on (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\?$/.exec(
          answer.question,
        );
      if (!question) continue;
      const weekday = question[1];
      const { yes, no, unique } = weekdayAnswers(records, weekday);
      proof.steps.push(
        "A “yes” to " +
          weekday +
          " could match " +
          (yes.join(" or ") || "no order") +
          ".",
        "A “no” could match " + (no.join(" or ") || "no order") + ".",
      );
      if (records.some((r) => r.confirmedDelivered == null))
        proof.steps.push(
          "An unknown delivery day leaves both answers possible for that order.",
        );
      proof.hints[i + 1 + "/question"] = unique
        ? "Each possible answer identifies at most one order."
        : "The question cannot reliably distinguish the orders. A unique receipt number can.";
    }
    return proof.steps.length ? proof : undefined;
  }
  // Resolve the applicable evidence before doing arithmetic on a recorded age.
  if (
    sourceId === "amended-delivery" ||
    sourceId === "corrected-support-note"
  ) {
    const prefix =
      sourceId === "amended-delivery"
        ? "A signed carrier correction replaces the linked scan. "
        : "Repeat the old note as written. Clearly correct it using the confirmed shipment. ";
    const days = /^Returns are allowed through day (\d+) inclusive\.$/.exec(
      policy.slice(prefix.length),
    );
    if (!policy.startsWith(prefix) || !days) return invalid();
    const evidence = records.filter((r) =>
      sourceId === "amended-delivery"
        ? r.source === "carrier correction" &&
          r.signed === true &&
          records.some(
            (scan) =>
              scan.id === r.replaces &&
              scan.orderId === r.orderId &&
              scan.source === "confirmed shipment",
          )
        : r.source === "confirmed shipment",
    );
    const age = evidence[0]?.daysSinceDelivery;
    const limit = Number(days[1]);
    if (
      evidence.length !== 1 ||
      typeof age !== "number" ||
      age < 0 ||
      !Number.isSafeInteger(age) ||
      !Number.isSafeInteger(limit)
    )
      return invalid();
    proof.steps = [
      String(evidence[0].source) + " · " + evidence[0].id,
      "Day " +
        age +
        " of " +
        limit +
        " inclusive · " +
        (age <= limit ? "in time" : "too late"),
    ];
    setDecision(age <= limit);
    return proof;
  }
}
