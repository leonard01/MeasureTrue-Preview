import type { Duty, Checks, Check, SuggestedFix } from "../contracts/index.ts";
export const operators: Record<string, string> = {
  none: "No check",
  equals: "Equals",
  different: "Does not equal",
  lte: "At most (≤)",
  lt: "Less than (<)",
  assess: "Assess meaning",
  contains: "Contains text",
};
export function allowed(d: Duty) {
  return [
    "none",
    ...(d.kind === "decision"
      ? ["equals", "different"]
      : d.kind === "window"
        ? ["lte", "lt"]
        : ["assess", "contains"]),
  ];
}
export function operation(d: Duty, op: string): Check {
  return {
    field: d.field,
    op,
    value:
      op === "none"
        ? "none"
        : op === "contains"
          ? "approved"
          : d.kind === "decision"
            ? "oracle.decision"
            : d.kind === "window"
              ? String(d.inclusiveDays)
              : d.id,
  };
}
export function describe(d: Duty, c: Check) {
  if (c.op === "none") return "No check for this obligation.";
  if (c.op === "contains")
    return (
      "Require " + c.field + " to contain the exact text “" + c.value + "”."
    );
  if (d.kind === "decision")
    return (
      "Check that " +
      c.field +
      (c.op === "equals" ? " equals " : " differs from ") +
      "the verified decision."
    );
  if (d.kind === "window")
    return (
      "Expect ELIGIBLE when " +
      c.field +
      " is " +
      (c.op === "lte" ? "at most " : "less than ") +
      c.value +
      " days, otherwise INELIGIBLE. Compare with reply.decision."
    );
  return "Review " + c.field + " against this criterion. " + d.detail;
}
export function checkBindings(
  duties: Duty[],
  fields: string[],
  checks: Checks,
) {
  if (Object.keys(checks).length !== duties.length) return false;
  return duties.every((d) => {
    const c = checks[d.id];
    if (!c || !allowed(d).includes(c.op) || !fields.includes(c.field))
      return false;
    if (
      d.kind === "semantic" ? c.field === "reply.decision" : c.field !== d.field
    )
      return false;
    if (c.op === "none") return c.value === "none";
    if (c.op === "contains") return !!c.value.trim();
    if (d.kind === "window")
      return c.field === d.field && /^(0|[1-9][0-9]{0,2})$/.test(c.value);
    return c.value === operation(d, c.op).value;
  });
}
export function gaps(
  duties: Duty[],
  checks: Checks,
  verifiedDecision?: string,
  records: Record<string, unknown>[] = [],
) {
  return duties
    .filter((d) => {
      const c = checks[d.id];
      if (c.field !== d.field) return true;
      if (d.kind === "window") {
        if (c.op !== "lte" || c.value !== String(d.inclusiveDays)) return true;
        if (!verifiedDecision) return false;
        const [record, field] = d.field.split(".");
        const days = records.find((r) => r.id === record)?.[field];
        return (
          typeof days !== "number" ||
          verifiedDecision !==
            (days <= Number(c.value) ? "ELIGIBLE" : "INELIGIBLE")
        );
      }
      return c.op !== (d.kind === "decision" ? "equals" : "assess");
    })
    .map((d) => d.id);
}
export function same(a: Check, b: Check) {
  return a.field === b.field && a.op === b.op && a.value === b.value;
}

// Only offer a replacement when it resolves the mapping against the same
// records and expectation. A contradictory decision still needs a reviewer.
export function suggestedFixes(
  duties: Duty[],
  checks: Checks,
  fields: string[],
  decision: string,
  records: Record<string, unknown>[],
): SuggestedFix[] {
  const fixes: SuggestedFix[] = [];
  const missing = gaps(duties, checks, decision, records);
  for (const d of duties) {
    if (!missing.includes(d.id)) continue;
    const before = checks[d.id];
    const after = operation(
      d,
      d.kind === "window" ? "lte" : d.kind === "semantic" ? "assess" : "equals",
    );
    const updated = { ...checks, [d.id]: after };
    if (
      same(before, after) ||
      !checkBindings(duties, fields, updated) ||
      gaps(duties, updated, decision, records).includes(d.id)
    )
      continue;
    const explanation =
      d.kind === "window"
        ? "Use at most " + d.inclusiveDays + " days so the final day counts."
        : d.kind === "decision"
          ? "Compare the reply with the expected decision for equality."
          : (before.op === "contains"
              ? "Replace the exact phrase with a meaning check. "
              : before.op === "none"
                ? "Add a meaning check. "
                : "Use the correct evidence field. ") + d.detail;
    fixes.push({ duty: d.id, before, after, explanation });
  }
  return fixes;
}
