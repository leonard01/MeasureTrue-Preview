import type { MatrixReport } from "../../packages/reporting/matrix.ts";
import { elapsed } from "../../packages/reporting/elapsed.ts";

export type Pair = MatrixReport["pairs"][number];
type Reply = Pair["replies"][number];
type Duty = Reply["duties"][number];
export type Inspect = (id: string, reply?: string, before?: boolean) => void;
type Finding = { pair: Pair; reply: Reply; duty?: Duty };
type Group = {
  key: string;
  kind: string;
  label: string;
  findings: Finding[];
  fixes: Finding[];
};
const certain = (g?: string) => g === "PASS" || g === "FAIL";

export function comparison(pairs: Pair[]) {
  const testers = new Map<string, Pair>();
  const reviews = new Map<
    string,
    {
      corrected: Finding[];
      introduced: Finding[];
      retained: Finding[];
      unresolved: Finding[];
      comparable: number;
    }
  >();
  const groups = new Map<string, Group>();
  const fixes = new Map<string, Finding[]>();
  const issue = (kind: string, label: string, f: Finding) => {
    const key = JSON.stringify([f.reply.id, f.duty?.id ?? label, kind]);
    if (!groups.has(key))
      groups.set(key, { key, kind, label, findings: [], fixes: [] });
    groups.get(key)!.findings.push(f);
  };
  for (const pair of pairs) {
    const { tp, rp } = pair.graph;
    if (!testers.has(tp)) testers.set(tp, pair);
    if (!reviews.has(rp))
      reviews.set(rp, {
        corrected: [],
        introduced: [],
        retained: [],
        unresolved: [],
        comparable: 0,
      });
    const review = reviews.get(rp)!;
    for (const reply of pair.replies) {
      for (const message of new Set(reply.issues))
        issue("Stage issue", message, { pair, reply });
      if (reply.excluded) continue;
      for (const duty of reply.duties) {
        const f = { pair, reply, duty };
        const { reference, label } = duty,
          initial = duty.initial?.grade,
          final = duty.final?.grade;
        if (!certain(reference) || !certain(final)) {
          review.unresolved.push(f);
          issue("Unresolved", label, f);
          continue;
        }
        if (final !== reference)
          issue(final === "PASS" ? "False pass" : "False fail", label, f);
        if (!certain(initial)) continue;
        review.comparable++;
        if (initial !== reference && final === reference) {
          review.corrected.push(f);
          const key = JSON.stringify([tp, reply.id, duty.id]);
          if (!fixes.has(key)) fixes.set(key, []);
          fixes.get(key)!.push(f);
        } else if (initial === reference && final !== reference)
          review.introduced.push(f);
        else if (final !== reference) review.retained.push(f);
      }
    }
  }
  for (const group of groups.values()) {
    for (const f of group.findings) {
      if (!f.duty) continue;
      for (const fix of fixes.get(
        JSON.stringify([f.pair.graph.tp, f.reply.id, f.duty.id]),
      ) ?? []) {
        if (!group.fixes.includes(fix)) group.fixes.push(fix);
      }
    }
  }
  const issues = [...groups.values()].sort(
    (a, b) => b.findings.length - a.findings.length,
  );
  return { testers, reviews, issues };
}

// Only count the shared testing stages. The server has already validated the event IDs.
export function testingUsage(report: MatrixReport, pair: Pair) {
  const events = report.events.filter(
    (e) => e.tp === pair.graph.tp && pair.graph.testing.includes(e.role),
  );
  const sum = (key: "cost" | "tokens" | "elapsedMs") =>
    !events.length || events.some((e) => e.work[key] === null)
      ? null
      : events.reduce((n, e) => n + (e.work[key] ?? 0), 0);
  return {
    tokens: sum("tokens"),
    cost: sum("cost"),
    elapsedMs:
      report.cmd.mode === "simulation" ? sum("elapsedMs") : elapsed(events),
  };
}
export type Metric =
  "Verification" | "False passes" | "False fails" | "Tokens" | "Time" | "Cost";
export const performanceKeys = {
  Tokens: "tokens",
  Time: "elapsedMs",
  Cost: "cost",
} as const;
export function formatMetric(
  key: keyof typeof performanceKeys,
  n: number | null,
) {
  if (n === null) return "Unknown";
  if (key === "Time")
    return n > 0 && n < 1000
      ? Math.round(n) + " ms"
      : Number((n / 1000).toFixed(2)) + " s";
  if (key === "Cost")
    return n > 0 && n < 0.001 ? "<$0.001" : "$" + n.toFixed(3);
  return n.toLocaleString("en-US");
}
