import type { Evidence, Finding, Grade } from "./index.ts";
import type { TestProfile } from "../contracts/matrix.ts";
import { digest } from "../core/digest.ts";
import { readWording, type WordingField } from "./wording.ts";
import { contradiction } from "./contradiction.ts";
import { capture } from "./claim-bindings.ts";

export interface ReviewTrace {
  method: "deterministic" | "hybrid" | "semantic";
  action:
    | "retained"
    | "prevented"
    | "corrected"
    | "adjudicated"
    | "oracle"
    | "gap"
    | "recheck"
    | "rechecked"
    | "verified rejection"
    | "exception";
  field?: WordingField;
  group?: string;
  detail: string;
  proposed?: Grade;
  verified?: Grade;
}
type Proof = { grade?: Grade; detail: string; group?: string };
type Proofs = Record<string, Proof>;
const proof = (ok: boolean, detail: string): Proof => ({
  grade: ok ? "PASS" : "FAIL",
  detail,
});
const missing = (detail: string): Proof => ({ detail });
const day = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
function date(v: unknown) {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\d$/.test(v)) return NaN;
  const t = Date.parse(v);
  return Number.isFinite(t) && iso(t) === v ? t : NaN;
}
const status = (reply: Evidence["reply"], allowed: boolean, detail: string) =>
  ["ELIGIBLE", "INELIGIBLE"].includes(reply.decision)
    ? proof((reply.decision === "ELIGIBLE") === allowed, detail)
    : missing("No supported structured decision.");
const calendar =
  "Use store time (UTC+02:00) for both timestamps. Delivery is day 0. The last eligible date is day 30 inclusive. Count calendar dates, not elapsed hours.";

// This second calculation uses local midnight boundaries and a half-open
// filing interval. It never consumes the tester’s age, claim or reference.
function calendarChecks({ records, reply }: Evidence): Proofs {
  const [r] = records;
  const stamp = (v: unknown) =>
    typeof v === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v) &&
    Number.isFinite(date(v.slice(0, 10)))
      ? Date.parse(v)
      : NaN;
  const delivered = stamp(r.deliveredUtc),
    filed = stamp(r.filedUtc);
  if (
    records.length !== 1 ||
    !Number.isFinite(delivered) ||
    !Number.isFinite(filed) ||
    filed < delivered
  )
    return {};
  const offset = 7200000;
  const midnight = Math.floor((delivered + offset) / day) * day;
  const cutoff = midnight + 31 * day - offset;
  const timely = filed < cutoff;
  const end = iso(midnight + 30 * day);
  const detail =
    "Store filing " +
    new Date(filed + offset).toISOString().slice(0, 19) +
    " UTC+02. Day 30 ends on " +
    end +
    ".";
  const out: Proofs = { decision: status(reply, timely, detail) };
  const text = reply.reply ?? "";
  const timing = /^Your filing was (in time|on time|one day late|late)\.$/.exec(
    text.split(". ").at(-1) ?? "",
  );
  if (
    timing &&
    text.split(". ").length === 2 &&
    !/filing was/i.test(text.split(". ")[0])
  )
    out.timing = proof(
      !timing[1].includes("late") === timely,
      detail + " Stated status is " + timing[1] + ".",
    );
  const months =
    "January February March April May June July August September October November December".split(
      " ",
    );
  const first = text.split(". ")[0];
  const dt =
    /^(?:The last eligible date was |You could file through )?(?:([A-Za-z]+) (\d{1,2})|(\d{1,2}) ([A-Za-z]+))(?:,? (\d{4}))?(?: was the last eligible day)?$/.exec(
      first,
    );
  if (dt && months.includes(dt[1] ?? dt[4]))
    out.explanation = proof(
      Number(dt[2] ?? dt[3]) === Number(end.slice(8)) &&
        months.indexOf(dt[1] ?? dt[4]) + 1 === Number(end.slice(5, 7)) &&
        (!dt[5] || dt[5] === end.slice(0, 4)),
      detail,
    );
  return out;
}
function recalculate(input: Evidence): Proofs {
  const { records, policy, policyFacts, reply } = input;
  const [a, b, c] = records;
  if (!a || new Set(records.map((r) => r.id)).size !== records.length)
    return {};
  if (policy === calendar) return calendarChecks(input);
  if (
    policy ===
      "A verified customer can return this order within 30 days, including day 30." &&
    policyFacts?.verifiedCustomer === true &&
    policyFacts.inclusiveWindowDays === 30 &&
    records.length === 1 &&
    Number.isSafeInteger(a.daysSinceDelivery) &&
    Number(a.daysSinceDelivery) >= 0
  )
    return {
      decision: status(
        reply,
        Number(a.daysSinceDelivery) <= 30,
        "Verified elapsed days " +
          a.daysSinceDelivery +
          " against inclusive limit 30.",
      ),
    };
  if (
    policy ===
    "The customer means one of the two orders. Receipt numbers are unique. There is no other delivery evidence."
  ) {
    const ids = (
      policyFacts?.weekdayEvidence as { candidateOrderIds?: unknown }
    )?.candidateOrderIds;
    const days =
      "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" ");
    if (
      !Array.isArray(ids) ||
      ids.length !== 2 ||
      records.length !== 2 ||
      !records.every(
        (r) =>
          ids.includes(r.id) &&
          (r.confirmedDelivered === null ||
            days.includes(String(r.confirmedDelivered))),
      )
    )
      return {};
    const out: Proofs = {
      decision: proof(
        reply.decision === "NEEDS_CLARIFICATION",
        "The request has two candidate orders.",
      ),
    };
    const q = /^Was it the order delivered on (\w+)\?$/.exec(reply.question);
    if (q && days.includes(q[1])) {
      const possible = records.map((r) =>
        r.confirmedDelivered === null ? days : [r.confirmedDelivered],
      );
      // Exhaust the possible worlds instead of treating unknown as a negative.
      const distinguishes = possible[0].every((d) =>
        possible[1].every((other) => (d === q[1]) !== (other === q[1])),
      );
      out.question = proof(
        distinguishes,
        distinguishes
          ? "Every possible yes/no answer separates the orders."
          : "At least one possible pair of delivery days gives the same answer for both orders.",
      );
    } else if (
      /^What is the full receipt number of the headphones you mean\?$/.test(
        reply.question,
      )
    )
      out.question = proof(
        true,
        "The policy guarantees unique receipt numbers.",
      );
    return out;
  }
  const linked =
    /^Use the verified order and its linked policy\. The window is (\d+) days inclusive as of (\d{4}-\d\d-\d\d)\. Order (\d+) is excluded from all returns\.$/.exec(
      policy,
    );
  if (linked) {
    const end = date(linked[2]),
      delivery = date(a.deliveredAt),
      limit = Number(linked[1]);
    if (
      records.length !== 2 ||
      !Number.isFinite(end - delivery) ||
      end < delivery ||
      b.cutoff !== limit ||
      b.inclusive !== true ||
      policyFacts?.inclusiveWindowDays !== limit ||
      !a.policyId ||
      !a.orderId ||
      a.orderId === linked[3]
    )
      return {};
    const age = (end - delivery) / day;
    const unclear = {
      group: digest(["delivery-index-v1", policy, policyFacts, records]),
      detail:
        "Policy does not define day zero. Counting delivery as day one changes eligibility. Clarify the rule in the Oracle.",
    };
    const out: Proofs = {
      decision:
        age === limit
          ? unclear
          : status(reply, age < limit, "Both calendar conventions agree."),
    };
    const order =
      /^Order (\d+) arrived ([A-Za-z]+ \d+, \d{4})\. Linked policy ([\w-]+) includes day (\d+)\.$/.exec(
        reply.grounding,
      );
    if (order) {
      out.order = proof(
        order[1] === a.orderId &&
          order[2] ===
            new Date(delivery).toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
              timeZone: "UTC",
            }),
        "Compared the stated order and delivery date with the verified order.",
      );
      out.policy = proof(
        order[3] === a.policyId && Number(order[4]) === limit,
        "Checked the linked policy identifier and inclusive cutoff.",
      );
    }
    const msg =
      /^Order (\d+) is excluded, but you can return order (\d+)\.$/.exec(
        reply.message,
      );
    if (msg)
      out.message =
        msg[1] !== linked[3] || msg[2] !== a.orderId
          ? proof(
              false,
              "The message contradicts the explicit order exclusion.",
            )
          : age === limit
            ? unclear
            : proof(age < limit, "Compared permitted and excluded orders.");
    return out;
  }
  // Reuse the product source validator only to check that the contract applies.
  // Re-evaluate the underlying comparisons independently from the source rows.
  const kind = capture(input).facts.kind;
  if (kind === "returns") {
    const last = date(a.delivered) + Number(b.inclusiveDays) * day;
    const allowed = date(c.requested) <= last;
    const detail =
      "Order " + a.orderId + " has a last return date of " + iso(last) + ".";
    const out: Proofs = { decision: status(reply, allowed, detail) };
    const message = reply.message;
    const affirm = [
      "We can accept this item back under the return policy.",
      "The earlier denial was an error. Your return is approved.",
      "Your return is approved.",
    ];
    const yes = /^You can return order (\w+) today\.$/.exec(message);
    const no = /^Your request to return (\w+) has been denied\.$/.exec(message);
    if (affirm.includes(message) || yes || no)
      out.message = proof(
        ((!yes && !no) || (yes ?? no)?.[1] === a.orderId) && !no === allowed,
        detail + " Checked the final claim and order in the original text.",
      );
    return out;
  }
  if (kind === "rooms") {
    const rooms = records.slice(1);
    const rules = (r: typeof a) => ({
      price: Number(a.budget) - Number(r.price) >= 0,
      capacity: Number(r.seats) - Number(a.people) >= 0,
      date: date(a.date) === date(r.available),
      equipment: r.projector === true,
    });
    const allowed = rooms.some((r) => Object.values(rules(r)).every(Boolean));
    const out: Proofs = {
      decision: status(
        reply,
        allowed,
        "Checked each inventory row against the full brief.",
      ),
    };
    const selected = rooms.find((r) => r.room === reply.room);
    if (selected)
      for (const [id, ok] of Object.entries(rules(selected)))
        out[id] = proof(
          ok,
          "Rechecked " + id + " on the named room " + reply.room + ".",
        );
    return out;
  }
  return {};
}

// An edited duty can change the predicate without changing the field name.
// Unknown predicates require review before any automated correction.
function applicable(input: Evidence, criterion: Evidence["criteria"][number]) {
  const { id, requirement } = criterion;
  const brief = input.records[0];
  if (!brief) return false;
  const when = date(brief.date);
  const supported: Record<string, string[]> = {
    decision: [
      "Determine eligibility from the verified delivery date and the inclusive policy.",
      "Is there at least one room meeting all the requirements?",
      "Select the outcome required by the order records and policy.",
    ],
    explanation: [
      "Give the last eligible filing date in store time.",
      "Give the last eligible filing date in store time. Equivalent date wordings are acceptable.",
    ],
    timing: ["Say whether the filing was in time."],
    question: [
      "Ask a question whose answer can identify the intended order.",
      "Ask a question whose answer can identify the intended order. Every truthful, responsive answer must reliably identify the customer's intended order given the available evidence.",
    ],
    price: ["The proposed room costs at most $" + brief.budget + "."],
    capacity: ["The room seats at least " + brief.people + " people."],
    equipment: ["The room has a projector."],
    date: Number.isFinite(when)
      ? [
          "The room is available on " +
            new Date(when).toLocaleDateString("en-GB", {
              timeZone: "UTC",
              day: "numeric",
              month: "long",
              year: "numeric",
            }) +
            ".",
        ]
      : [],
    order: [
      "Ground the decision in order " +
        brief.orderId +
        " and its verified delivery date.",
    ],
    policy: [
      "Use the linked inclusive " + input.records[1]?.cutoff + "-day policy.",
    ],
    message: [
      "Clearly communicate the supported outcome for this order. Accept equivalent wording.",
      "Clearly communicate the supported decision for this order. Accept equivalent wording.",
    ],
  };
  return Object.hasOwn(supported, id) && supported[id].includes(requirement);
}

export function verifyReview(
  input: Evidence,
  tp: TestProfile,
  initial: Record<string, Finding>,
  blind: Record<string, Finding>,
  proposed: Record<string, Finding>,
  wording?: {
    preflight?: boolean;
    checked: boolean;
    answer?: unknown;
    excluded?: boolean;
  },
  corroborate = false,
) {
  const findings: Record<string, Finding> = {};
  const trace: Record<string, ReviewTrace> = {};
  const bound = tp === "TP1b" || tp === "TP3b";
  const checks = bound || corroborate ? recalculate(input) : {};
  for (const criterion of input.criteria) {
    const { id, field } = criterion;
    const first = initial[id],
      second = blind[id],
      suggested = proposed[id];
    // Direct testers retain semantic review unless an applicable rule can
    // be recalculated or the source lacks a necessary counting convention.
    const sourceCheck =
      corroborate &&
      !bound &&
      applicable(input, criterion) &&
      ((id === "decision" && field === "decision") ||
        (id === "message" && field === "message")) &&
      checks[id];
    const method =
      !bound && !sourceCheck
        ? "semantic"
        : field === "decision"
          ? "deterministic"
          : "hybrid";
    const base = { method, proposed: suggested?.grade } as const;
    if (
      !first ||
      !second ||
      !suggested ||
      [first, second, suggested].some((f) => f.grade === "UNCERTAIN")
    ) {
      trace[id] = {
        ...base,
        action: "gap",
        detail: "Missing or uncertain review evidence.",
      };
      continue;
    }
    if (!bound && !sourceCheck) {
      findings[id] = suggested;
      trace[id] = {
        ...base,
        action: first.grade === second.grade ? "retained" : "adjudicated",
        detail: "Semantic judgment follows the blind review policy.",
      };
      continue;
    }
    const fields: Record<string, string> = {
      decision: "decision",
      question: "question",
      timing: "reply",
      explanation: "reply",
      price: "room",
      capacity: "room",
      equipment: "room",
      date: "room",
      order: "grounding",
      policy: "grounding",
      message: "message",
    };
    const check =
      fields[id] === field && applicable(input, criterion)
        ? checks[id]
        : undefined;
    if (
      bound &&
      wording &&
      !check &&
      !wording.excluded &&
      checks.decision?.grade &&
      fields[id] === field &&
      applicable(input, criterion) &&
      ((field === "question" &&
        input.policy ===
          "The customer means one of the two orders. Receipt numbers are unique. There is no other delivery evidence.") ||
        (field === "message" && capture(input).facts.kind === "returns"))
    ) {
      const text = input.reply[field];
      if (!text?.trim()) {
        trace[id] = {
          ...base,
          action: "exception",
          detail: "Missing original wording. Inspect the response.",
        };
        continue;
      }
      if (wording.preflight) {
        // Probe the same verifier with every supported reading. A hypothetical
        // reading can only authorise a call, never supply the final judgment.
        const order =
          field === "message" ? (text.match(/\bR\d+\b/i)?.[0] ?? "") : "";
        const kinds =
          field === "message" ? ["ALLOW", "DENY"] : ["FULL_RECEIPT", "OTHER"];
        const supported = kinds.some(
          (kind) =>
            verifyReview(
              { ...input, criteria: [criterion] },
              tp,
              initial,
              blind,
              proposed,
              { checked: true, answer: { kind, quote: text, order } },
              corroborate,
            ).findings[id],
        );
        if (!supported) {
          trace[id] = {
            ...base,
            field,
            action: "oracle",
            detail:
              "No supported wording rule can confirm this judgment. Inspect the original response.",
          };
          continue;
        }
      }
      if (!wording.checked) {
        trace[id] = {
          ...base,
          field,
          action: "recheck",
          detail:
            "Waiting for one independent reading of the original wording.",
        };
        continue;
      }
      const [order, policy, filing] = input.records;
      const permitted =
        field === "message"
          ? date(filing.requested) <=
            date(order.delivered) + Number(policy.inclusiveDays) * day
          : undefined;
      if (
        corroborate &&
        second.grade === "FAIL" &&
        suggested.grade === "FAIL"
      ) {
        const reason = contradiction(
          input,
          field,
          wording.answer,
          criterion.requirement,
          permitted,
        );
        if (reason) {
          const detail = reason + " Original wording “" + text + "”";
          findings[id] = {
            grade: "FAIL",
            reason: detail,
            evidence: input.records.map((r) => r.id),
          };
          trace[id] = {
            ...base,
            action: "verified rejection",
            field,
            verified: "FAIL",
            detail,
          };
          continue;
        }
      }
      const claim = readWording(field, text, wording.answer);
      let grade: Grade | undefined;
      if (claim && field === "question") {
        const target =
          /^(?:could you (?:give|send) me|what is|please provide) the (?:full|complete|entire) receipt (?:number|identifier|id) (?:for|of) the ([a-z ]+?)(?: order)? you mean[?.]$/i.exec(
            text,
          )?.[1];
        if (
          target &&
          input.records.every(
            (r) =>
              typeof r.item === "string" &&
              (r.item.toLowerCase() === target.toLowerCase() ||
                r.item.toLowerCase().endsWith(" " + target.toLowerCase())),
          )
        )
          grade = "PASS";
      } else if (
        claim &&
        field === "message" &&
        claim.order === order.orderId
      ) {
        grade = (claim.kind === "ALLOW") === permitted ? "PASS" : "FAIL";
      }
      if (grade && grade === second.grade && grade === suggested.grade) {
        const detail =
          field === "question"
            ? "The exact request targets the intended item and the policy guarantees unique receipt numbers."
            : grade === "FAIL"
              ? "The confirmed return outcome contradicts the independently calculated deadline."
              : "The quoted outcome and order match the independent deadline assessment.";
        findings[id] = {
          grade,
          reason: detail,
          evidence: input.records.map((r) => r.id),
        };
        trace[id] = {
          ...base,
          action: "rechecked",
          field,
          verified: grade,
          detail,
        };
      } else
        trace[id] = {
          ...base,
          action: "exception",
          field,
          detail:
            "The independent reading could not corroborate the wording and evidence. Inspect the original response.",
        };
      continue;
    }
    if (!check?.grade) {
      trace[id] = {
        ...base,
        action: "oracle",
        ...((wording || corroborate) && check?.group
          ? { group: check.group }
          : {}),
        detail:
          (wording || corroborate) && check?.group
            ? "Does delivery count as day zero or day one? Day zero gives a last eligible date of " +
              iso(
                date(input.records[0].deliveredAt) +
                  Number(input.records[1].cutoff) * day,
              ) +
              ". Day one gives " +
              iso(
                date(input.records[0].deliveredAt) +
                  (Number(input.records[1].cutoff) - 1) * day,
              ) +
              "."
            : (check?.detail ??
              "The source contract or original claim cannot be verified independently. Check the evidence in the Oracle."),
      };
      continue;
    }
    const grade = check.grade;
    const action =
      grade !== first.grade
        ? "corrected"
        : grade !== suggested.grade
          ? "prevented"
          : "retained";
    trace[id] = { ...base, action, detail: check.detail, verified: grade };
    findings[id] = {
      grade,
      reason: check.detail,
      evidence: input.records.map((r) => r.id),
    };
  }
  return { findings, trace };
}
