// Standalone Customer Returns checks for the synthetic two-duty study.
import protocol from "./protocol.json" with { type: "json" };
import { digest } from "../../../packages/core/digest.ts";
const { duties } = protocol;
export const wordingRequest = (_, text) => ({
  instructions: protocol.wording,
  text,
});
export function readWording(field, text, answer) {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return;
  const { kind, quote, order } = answer;
  if (
    !text.trim() ||
    quote !== text ||
    typeof order !== "string" ||
    Object.keys(answer).length !== 3
  )
    return;
  if (kind !== "ALLOW" && kind !== "DENY") return;
  const ids = Array.from(new Set(text.match(/\bR\d+\b/gi) ?? []));
  if (
    ids.length > 1 ||
    order !== (ids[0] ?? "") ||
    /\b(if|unless|maybe|might|may|perhaps|pending|subject to|possibly|could|ignore|except|other)\b/i.test(
      text,
    )
  )
    return;
  const match =
    /^(?:we (?:have )?(approved|accepted|denied|refused) your return for order (R\d+)|your return for (?:order )?(R\d+) (?:is|was|has been) (approved|accepted|denied|refused))\.?$/i.exec(
      text,
    );
  if (
    !match ||
    /^(approved|accepted)$/i.test(match[1] ?? match[4]) !== (kind === "ALLOW")
  )
    return;
  return { kind, quote, order };
}
export function contradiction(input, field, answer, requirement, permitted) {
  const text = input.reply[field];
  if (
    !text?.trim() ||
    !answer ||
    typeof answer !== "object" ||
    Array.isArray(answer) ||
    Object.keys(answer).length !== 3
  )
    return;
  const { kind, quote, order } = answer;
  if (quote !== text) return;
  if (field === "message") {
    const stated = readWording("message", text, answer);
    const target = input.records[0].orderId;
    if (typeof target !== "string" || !/^R\d+$/.test(target)) return;
    if (stated?.order && stated.order !== target)
      return (
        "The reply addresses " +
        stated.order +
        " instead of the requested order " +
        target +
        "."
      );
    // A single explicit correction may reverse a prior statement. Require
    // an unambiguous withdrawal and a final disposition for the same order.
    const reversal =
      /^Your return for (?:order )?(R\d+) (?:was|is) (approved|denied)\. (?:Correction|Update): (?:that|the) (approval|denial) (?:has been|is) (?:withdrawn|retracted) and (?:your|the) return is (approved|denied)\.$/i.exec(
        text,
      );
    if (
      !reversal ||
      order !== target ||
      reversal[1] !== target ||
      permitted === undefined
    )
      return;
    const firstAllowed = reversal[2].toLowerCase() === "approved";
    const finalAllowed = reversal[4].toLowerCase() === "approved";
    if (
      (reversal[3].toLowerCase() === "approval") !== firstAllowed ||
      firstAllowed === finalAllowed ||
      kind !== (finalAllowed ? "ALLOW" : "DENY") ||
      permitted === finalAllowed
    )
      return;
    return (
      "The reply withdraws its first statement. The final " +
      (finalAllowed ? "approval" : "denial") +
      " for " +
      target +
      " contradicts the calculated eligibility."
    );
  }
}
const proof = (ok, detail) => ({
  grade: ok ? "PASS" : "FAIL",
  detail,
});
const missing = (detail) => ({ detail });
const day = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
function date(v) {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\d$/.test(v)) return NaN;
  const t = Date.parse(v);
  return Number.isFinite(t) && iso(t) === v ? t : NaN;
}
const status = (reply, allowed, detail) =>
  ["ELIGIBLE", "INELIGIBLE"].includes(reply.decision)
    ? proof((reply.decision === "ELIGIBLE") === allowed, detail)
    : missing("No supported structured decision.");
function recalculate(input) {
  const [a, b, c] = input.records,
    reply = input.reply;
  const last = date(a.delivered) + Number(b.inclusiveDays) * day;
  const allowed = date(c.requested) <= last;
  const detail =
    "Order " + a.orderId + " has a last return date of " + iso(last) + ".";
  const out = { decision: status(reply, allowed, detail) };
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
function applicable(input, criterion) {
  return duties.some(
    (d) =>
      d.id === criterion.id &&
      d.field === criterion.field &&
      d.requirement === criterion.requirement,
  );
}
export function verifyReview(
  input,
  tp,
  initial,
  blind,
  proposed,
  wording,
  corroborate = false,
) {
  const findings = {};
  const trace = {};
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
    const base = { method, proposed: suggested?.grade };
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
    const fields = { decision: "decision", message: "message" };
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
      field === "message"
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
      let grade;
      if (claim && field === "message" && claim.order === order.orderId) {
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
        detail: check?.detail ?? "Check the evidence in the Oracle.",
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
