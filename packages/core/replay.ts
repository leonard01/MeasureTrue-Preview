import type { Duty, Facts } from "../contracts/index.ts";
import type { Finding, Rule, Rules, Step } from "../contracts/replay.ts";
import { allowed, checkBindings, describe } from "./index.ts";
import { groups, type Assessment } from "../contracts/replay.ts";

export function hasHuman(rule: Rule): boolean {
  return "children" in rule
    ? rule.children.some(hasHuman)
    : rule.op === "assess";
}
export function explain(d: Duty, rule: Rule): string {
  if (!("children" in rule)) return describe(d, rule);
  const label = {
    ALL: "All must hold",
    ANY: "At least one must hold",
    NONE: "None may hold",
  }[rule.op];
  return (
    label + " (" + rule.children.map((r) => explain(d, r)).join(" · ") + ")"
  );
}
export function validRules(duties: Duty[], fields: string[], rules: Rules) {
  if (Object.keys(rules).length !== duties.length) return false;
  return duties.every((d) => {
    let nodes = 0;
    function valid(r: Rule, depth: number): boolean {
      if (!r || ++nodes > 40 || depth > 3) return false;
      if ("children" in r)
        return (
          groups.includes(r.op) &&
          r.children.length > 0 &&
          r.children.length <= 8 &&
          r.children.every((c) => valid(c, depth + 1))
        );
      return (
        (!depth || r.op !== "none") &&
        r.field === d.field &&
        r.value.length <= 100 &&
        checkBindings([d], fields, { [d.id]: r })
      );
    }
    return valid(rules[d.id], 0);
  });
}
export function mapping(d: Duty, r: Rule) {
  if (r.op === "none") return "Unmapped";
  if (d.kind === "semantic" && !hasHuman(r)) return "Text only";
  return "Mapped";
}

export function steps(duties: Duty[], rules: Rules): Step[] {
  return [
    { label: "Load order records", actor: "Evidence store" },
    { label: "Read the request", actor: "Runner" },
    { label: "Load saved reply", actor: "Evidence store" },
    ...duties
      .filter((d) => rules[d.id].op !== "none")
      .map((d) => ({
        label: "Check · " + d.label,
        actor: hasHuman(rules[d.id]) ? "Human reviewer" : "Local checker",
        duty: d.id,
      })),
  ];
}
export type Context = {
  foldCase?: boolean;
  records: Facts[];
  reply: Record<string, string>;
  decision?: string;
  assessment?: Assessment;
};
export function check(d: Duty, c: Rule, ctx: Context): Finding {
  const result = evaluate(d, c, ctx);
  if (
    d.kind === "semantic" &&
    result.grade &&
    (!hasHuman(c) ||
      ctx.assessment?.duty !== d.id ||
      ctx.assessment.grade === "UNCERTAIN")
  ) {
    return {
      status: "Inconclusive",
      signal: result.grade,
      reason: "Text alone cannot verify meaning. See the Oracle assessment.",
      children: [result],
    };
  }
  return result;
}
function evaluate(d: Duty, c: Rule, ctx: Context): Finding {
  if ("children" in c) {
    const children = c.children.map((r) => evaluate(d, r, ctx));
    if (!children.length) return { status: "Blocked", reason: "Empty group." };
    const pass = children.some((r) => r.grade === "PASS"),
      fail = children.some((r) => r.grade === "FAIL");
    const open = children.some((r) => !r.grade);
    const grade =
      c.op === "ALL"
        ? fail
          ? "FAIL"
          : open
            ? undefined
            : "PASS"
        : pass
          ? c.op === "ANY"
            ? "PASS"
            : "FAIL"
          : open
            ? undefined
            : c.op === "ANY"
              ? "FAIL"
              : "PASS";
    const status = grade
      ? "Complete"
      : children.some((x) => x.status === "Blocked")
        ? "Blocked"
        : children.some((x) => x.status === "Missing")
          ? "Missing"
          : "Inconclusive";
    return {
      grade,
      status,
      children,
      reason: c.op + " · " + (grade ?? status),
    };
  }
  const missing = (reason: string): Finding => ({ status: "Missing", reason });
  const result = (ok: boolean, reason: string): Finding => ({
    status: "Complete",
    grade: ok ? "PASS" : "FAIL",
    reason,
  });
  if (!allowed(d).includes(c.op))
    return { status: "Blocked", reason: "Unsupported operation." };
  if (c.op === "none")
    return { status: "Skipped", reason: "No assertion mapped." };
  const [source, key] = c.field.split(".");
  const value =
    source === "reply"
      ? ctx.reply[key]
      : ctx.records.find((r) => r.id === source)?.[key];
  if (value === undefined || value === null || value === "")
    return missing("Missing " + c.field + ".");
  if (c.op === "assess" && ctx.assessment?.duty === d.id) {
    const { grade, reason } = ctx.assessment;
    return grade === "UNCERTAIN"
      ? { status: "Inconclusive", reason }
      : { status: "Complete", grade, reason };
  }
  if (c.op === "assess")
    return {
      status: "Inconclusive",
      reason:
        "The Oracle assesses meaning. This step has no independent grade.",
    };
  if (c.op === "contains")
    return typeof value === "string"
      ? result(
          ctx.foldCase
            ? value.toLowerCase().includes(c.value.toLowerCase())
            : value.includes(c.value),
          ctx.foldCase
            ? "Case-insensitive text comparison."
            : "Exact, case-sensitive text comparison.",
        )
      : missing("Expected text.");
  const actual = ctx.reply.decision;
  if (!actual) return missing("Missing reply.decision.");
  if (c.op === "equals" || c.op === "different") {
    if (!ctx.decision || ctx.decision === "UNCERTAIN")
      return missing("No verified Oracle decision.");
    return result(
      (actual === ctx.decision) === (c.op === "equals"),
      "Reply " + actual + " compared with " + ctx.decision + ".",
    );
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    return missing("Missing valid delivery age.");
  const inside =
    c.op === "lte" ? value <= Number(c.value) : value < Number(c.value);
  const expected = inside ? "ELIGIBLE" : "INELIGIBLE";
  return result(
    actual === expected,
    "Day " + value + " gives " + expected + ". Reply " + actual + ".",
  );
}
