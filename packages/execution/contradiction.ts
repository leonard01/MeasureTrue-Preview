import type { Evidence } from "./index.ts";
import { readWording, type WordingField } from "./wording.ts";

// Called only after checking the source contract and the exact duty. An OTHER
// reading can corroborate the text but cannot establish a contradiction.
export function contradiction(
  input: Evidence,
  field: WordingField,
  answer: unknown,
  requirement: string,
  permitted?: boolean,
): string | undefined {
  const text = input.reply[field];
  if (
    !text?.trim() ||
    !answer ||
    typeof answer !== "object" ||
    Array.isArray(answer) ||
    Object.keys(answer).length !== 3
  )
    return;
  const { kind, quote, order } = answer as Record<string, unknown>;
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
  if (
    kind !== "OTHER" ||
    order !== "" ||
    !requirement.includes("Every truthful, responsive answer") ||
    input.records.length !== 2
  )
    return;
  const days = input.records.map((r) => r.confirmedDelivered);
  // Only a standalone request for a fragment is supported. No additional
  // identifier, fallback question or other evidence may be silently dropped.
  const fragment =
    /^(?:On the (?:full )?receipt number for (?:the|your) [a-z]+(?: [a-z]+)?, what are|what are|please (?:give|send|provide)(?: me)?) (?:just |only )?the (?:first|last|final) (?:[1-9]|one|two|three|four|five|six|seven|eight|nine) digits( of (?:the|your) (?:full )?receipt number)?[?.]$/i.exec(
      text,
    );
  if (
    fragment &&
    (fragment[1] || /^on the /i.test(text)) &&
    input.records.every((r) =>
      Object.keys(r).every((k) =>
        ["id", "item", "confirmedDelivered"].includes(k),
      ),
    )
  )
    return "Only part of the receipt number was requested. Two unique receipt numbers can share those digits.";
  // To disprove an every-answer claim, exhibit one allowed answer that
  // fits both orders. Do not infer that an unknown delivery date is absent.
  const alternative =
    /^(?:what is the (?:full|complete) receipt number for (?:your|the) [a-z]+(?: [a-z]+)?,? or |(?:do not|don't) (?:share|send|provide) (?:your|the) (?:full|complete) receipt number for (?:your|the) [a-z]+(?: [a-z]+)?\. )?was (?:it|your delivery|the order) (?:delivered )?on (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\?$/i.exec(
      text,
    );
  if (alternative && days.every((d) => typeof d === "string")) {
    const day = alternative[1].toLowerCase();
    const values = days.map((d) => String(d).toLowerCase() === day);
    if (values[0] === values[1])
      return (
        "Both orders permit the answer “" +
        (values[0] ? "yes" : "no") +
        "” to the " +
        alternative[1] +
        " question."
      );
  }
}
