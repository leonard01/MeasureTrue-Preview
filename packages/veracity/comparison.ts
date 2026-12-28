import type { Input, Grades } from "./checks.ts";
import {
  gradeArm,
  profiles,
  compare,
  conclusive,
  type Arm,
} from "./independence.ts";
import { digest } from "../oracle/evidence.ts";

export type LiveArm = Exclude<Arm, "Repair">;
export type Method = Arm | "FactsFirst";
export type Metric = {
  elapsedMs: number;
  queueMs: number;
  tokens: number | null;
  failed: boolean;
};
export type Reading = { answer: unknown; calls: Metric[] };
export type ReferenceClaims =
  | { deadline: string[]; timing: string[] }
  | { kind: string; target: string; weekday: string };
export type Observation = {
  id: string;
  input: Input;
  hash: string;
  expected: Grades;
  reason: string;
  blind: Grades;
  blindReason: string;
  audit: ReferenceClaims;
  repairMs: number;
  stages: Record<LiveArm, Reading>;
  factsFirst?: Reading & { grades: Grades; snapshot: string };
};
export type Dataset = {
  revision: string;
  plan: string;
  pins: { id: string; revision: number; version: number }[];
  setup: Metric[];
  wallMs: number;
  rows: Observation[];
};
function whole(g: Grades, ids: string[]) {
  if (!ids.every((id) => conclusive(g[id]))) return "OPEN";
  return ids.some((id) => g[id] === "FAIL") ? "FAIL" : "PASS";
}
function audit(expected: ReferenceClaims, raw: unknown, grades: Grades) {
  const result: Record<string, string> = {};
  for (const [k, truth] of Object.entries(expected)) {
    const prediction = (raw as Record<string, unknown> | null)?.[k];
    if (Array.isArray(truth)) {
      const values = Array.isArray(prediction)
        ? prediction.map((c) => c?.value).sort()
        : null;
      result[k] = !values
        ? "Missing"
        : JSON.stringify(values) !== JSON.stringify([...truth].sort())
          ? "Incorrect"
          : grades[k === "deadline" ? "explanation" : "timing"] === "OPEN"
            ? "Ungrounded"
            : "Matched";
    } else
      result[k] =
        prediction == null
          ? "Missing"
          : prediction !== truth
            ? "Incorrect"
            : "Matched";
  }
  return result;
}
export function measure(row: Observation, arm: Method) {
  const { id, input, expected, stages } = row;
  if (digest(input) !== row.hash) throw Error("Evidence mismatch " + id);
  if (arm === "FactsFirst" && !row.factsFirst)
    throw Error("Missing facts-first run");
  const reading =
    arm === "Repair"
      ? undefined
      : arm === "FactsFirst"
        ? row.factsFirst
        : stages[arm];
  const grades =
    arm === "FactsFirst"
      ? row.factsFirst!.grades
      : gradeArm(input, arm, reading?.answer);
  const ids = input.evidence.criteria.map((c) => c.id);
  if (
    ids.some((k) => !Object.hasOwn(expected, k)) ||
    Object.keys(expected).length !== ids.length
  )
    throw Error("Incomplete reference " + id);
  const counts = compare(grades, expected);
  const semantic = compare(
    grades,
    Object.fromEntries(
      Object.entries(expected).filter(([k]) => k !== "decision"),
    ),
  );
  const full = compare(
    { reply: whole(grades, ids) },
    { reply: whole(expected, ids) },
  );
  const calls =
    arm === "Reviewed"
      ? [...stages.Extract.calls, ...stages.Reviewed.calls]
      : (reading?.calls ?? []);
  const loss =
    arm === "Extract" || arm === "Reviewed" || arm === "FactsFirst"
      ? audit(row.audit, reading?.answer, grades)
      : {};
  return {
    id,
    arm,
    grades,
    counts,
    semantic,
    full,
    loss,
    auditMismatch: Object.values(loss).some((v) => v === "Incorrect"),
    missing: Object.values(loss).some((v) => v === "Missing"),
    ungrounded: Object.values(loss).some((v) => v === "Ungrounded"),
    calls: calls.length,
    failures: calls.filter((c) => c.failed).length,
    tokens: calls.reduce((n, c) => n + (c.tokens ?? 0), 0),
    unmetered: calls.filter((c) => c.tokens === null).length,
    elapsedMs:
      arm === "Repair"
        ? row.repairMs
        : calls.reduce((n, c) => n + c.elapsedMs, 0),
    queueMs: calls.reduce((n, c) => n + c.queueMs, 0),
  };
}
export function summarise(rows: Observation[], arm: Method) {
  const details = rows.map((r) => measure(r, arm));
  const sum = (f: (d: (typeof details)[number]) => number) =>
    details.reduce((n, d) => n + f(d), 0);
  function total(key: "counts" | "semantic" | "full") {
    const out = compare({}, {});
    for (const k of Object.keys(out) as (keyof typeof out)[])
      out[k] = sum((d) => d[key][k]);
    return out;
  }
  return {
    arm,
    counts: total("counts"),
    semantic: total("semantic"),
    full: total("full"),
    auditMismatch: sum((d) => Number(d.auditMismatch)),
    missing: sum((d) => Number(d.missing)),
    ungrounded: sum((d) => Number(d.ungrounded)),
    calls: sum((d) => d.calls),
    failures: sum((d) => d.failures),
    tokens: sum((d) => d.tokens),
    unmetered: sum((d) => d.unmetered),
    elapsedMs: sum((d) => d.elapsedMs),
    queueMs: sum((d) => d.queueMs),
    details,
  };
}
export function report(data: Dataset) {
  if (
    data.rows.length !== 8 ||
    new Set(data.rows.map((r) => r.hash)).size !== 8 ||
    new Set(data.rows.map((r) => r.id)).size !== 8
  )
    throw Error("Expected eight unique subjects");
  // The indirect request in T09 A has two defensible readings. Keep it visible
  // in the primary denominator, and expose both conditional scores.
  const rows = data.rows.map((r) =>
    r.id === "T09A"
      ? {
          ...r,
          expected: { ...r.expected, question: "UNCERTAIN" },
          reason:
            "A polite request for the receipt number identifies the order. A literal answer of yes does not. This one judgment remains disputed.",
        }
      : r,
  );
  const methods: Method[] = [...profiles];
  if (rows.some((r) => r.factsFirst)) methods.push("FactsFirst");
  const aggregate = methods.map((arm) => summarise(rows, arm));
  const sensitivity = methods.map((arm) => ({
    arm,
    pragmatic: summarise(data.rows, arm).counts,
    literal: summarise(
      data.rows.map((r) =>
        r.id === "T09A"
          ? { ...r, expected: { ...r.expected, question: "FAIL" } }
          : r,
      ),
      arm,
    ).counts,
    blind: summarise(
      data.rows.map((r) => ({ ...r, expected: r.blind })),
      arm,
    ).counts,
  }));
  return {
    revision: data.revision,
    pins: data.pins,
    wallMs: data.wallMs,
    aggregate,
    rows,
    sensitivity,
  };
}
export type Report = ReturnType<typeof report>;
