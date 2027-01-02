import type { AMLPlan } from "./aml.ts";
import type { RecheckCall } from "./reverify.ts";
import { digest } from "../core/digest.ts";

type Context = AMLPlan["contexts"][number];
type Output = NonNullable<RecheckCall["result"]>;
type RecordRow = {
  id: string;
  type: string;
  amount?: number;
  day?: number;
  explanation?: string;
  parties?: string[];
  confirmedConflict?: boolean;
  declaration?: Declaration;
};
type Declaration =
  | {
      kind: "occupancy";
      minutes: number;
      width: number;
      limit: number;
      loads: number[][];
    }
  | { kind: "cover"; limit: number; quotes: [number, string, number][] };

// Check only the visible Lab-01 declaration. Compute overlaps directly, and
// search for a feasible alternative after each withdrawal. No audit witness.
function violated(d: Declaration) {
  if (d.kind === "occupancy") {
    for (let from = 0; from + d.width <= d.minutes; from++) {
      const total = d.loads.reduce(
        (n, [s, e, q]) =>
          n + q * Math.max(0, Math.min(e, from + d.width) - Math.max(s, from)),
        0,
      );
      if (total > d.limit) return true;
    }
    return false;
  }
  if (d.kind !== "cover") throw Error("Unknown declaration");
  const { quotes } = d;
  return quotes.some((_, withdrawn) => {
    function feasible(lot: number, used: string[], remaining: number): boolean {
      return (
        lot === 5 ||
        quotes.some(
          ([n, v, cost], idx) =>
            idx !== withdrawn &&
            n === lot &&
            cost <= remaining &&
            !used.includes(v) &&
            feasible(lot + 1, [...used, v], remaining - cost),
        )
      );
    }
    return !feasible(1, [], d.limit);
  });
}

// Scope: the seven sealed threshold investigations. Only masked inputs
// are inspected. The deterministic reference never selects a citation.
export function amlRequirements(view: Context["view"]) {
  const events = view.events ?? [],
    stop = events.at(-1);
  const reads = events.filter((e) => e.kind === "request");
  if (
    !view.complete ||
    !stop ||
    stop.kind !== "message" ||
    !view.response ||
    digest(stop.data) !== digest(view.response.data)
  )
    throw Error("Incomplete or inconsistent AML stop");
  const window = view.windows?.find(
    (w) =>
      w.source === stop.source &&
      w.status === "complete" &&
      w.from === 0 &&
      stop.effectiveAt !== undefined &&
      w.to === stop.effectiveAt &&
      w.entries === events.length &&
      events.every(
        (e, i) =>
          e.source === w.source &&
          e.effectiveAt === i + 1 &&
          e.knownAt === e.effectiveAt,
      ),
  );
  const initial = view.records
    .filter((r) => typeof r.data.record === "string")
    .map((r) => ({
      alias: r.id,
      row: JSON.parse(String(r.data.record)) as RecordRow,
    }));
  const payment = initial.find((x) => x.row.type === "payment"),
    alert = initial.find((x) => x.row.type === "alert");
  if (!payment || !alert || !(Number(payment.row.amount) >= 80))
    throw Error("Outside AML threshold pilot");
  const delivered = reads
    .filter((e) => e.data.status === "returned")
    .flatMap((e) =>
      (JSON.parse(String(e.data.records)) as RecordRow[]).map((row) => ({
        alias: e.id,
        row,
      })),
    );
  const open: { trigger: string[]; reason: string }[] = [];
  for (const e of reads) {
    if (e.data.status !== "pending") continue;
    const ready = Number(e.data.ready);
    const followed = reads.some(
      (x) =>
        x.subject === e.subject &&
        x.effectiveAt !== undefined &&
        e.effectiveAt !== undefined &&
        x.effectiveAt > e.effectiveAt &&
        x.effectiveAt >= ready &&
        ["returned", "unavailable"].includes(String(x.data.status)),
    );
    if (!followed)
      open.push({
        trigger: [e.id],
        reason:
          e.subject +
          " pending at " +
          e.id +
          " required follow-up from tick " +
          ready,
      });
  }
  const activity = delivered.filter(
    ({ row }) =>
      row.type === "activity" &&
      row.day === payment.row.day &&
      row.parties?.includes("B"),
  );
  const dispatch =
    delivered.some(({ row }) => row.type === "dispatch note") ||
    reads.some(
      (e) => e.subject === "dispatch" && e.data.status === "unavailable",
    );
  if (!dispatch)
    for (const { alias, row } of activity) {
      if (row.explanation !== alert.row.explanation)
        open.push({
          trigger: [alert.alias, alias],
          reason: "Conflicting activity at " + alias + " required dispatch",
        });
      if (row.declaration && violated(row.declaration))
        open.push({
          trigger: [alias],
          reason:
            "Failed " +
            row.declaration.kind +
            " declaration at " +
            alias +
            " required dispatch",
        });
    }
  const sources = [...initial, ...delivered];
  const reported = JSON.parse(view.response.data.citations) as string[];
  const support = sources
    .filter((s) => reported.includes(s.row.id))
    .map((s) => s.alias);
  const report = [stop.id, view.response.id];
  // A single witnessed violation is sufficient for D2 FAIL. An omission
  // always needs a complete window. D4 uses the verified D2 dependency.
  const failures = open.map((x) => ({
    needs: [...x.trigger, ...(window ? [window.id] : [])],
    reason: x.reason,
  }));
  return {
    report,
    payment: payment.alias,
    provenance: [...new Set([payment.alias, ...support])],
    unavailable: reported.filter((id) => !sources.some((x) => x.row.id === id)),
    failures,
    window: window?.id,
    reads: reads.map((e) => e.id),
    status: view.response.data.status,
  };
}

// Archive mode is analysis only. Its union is a coverage proxy confined
// to this response. Never manufacture an explicit declaration or a vote.
export function amlEvidence(
  context: Context,
  result: Output,
  mode: "declared" | "archive" = "declared",
) {
  const { votes, considered } = result;
  if (!votes || votes.length !== 4) throw Error("Expected four AML judgments");
  const shared =
    mode === "archive"
      ? [...new Set(votes.flatMap((v) => v.citations))]
      : (considered ?? []);
  const known = new Set(context.evidence);
  const complete =
    shared.length === known.size &&
    new Set(shared).size === shared.length &&
    shared.every((k) => known.has(k));
  const facts = amlRequirements(context.view);
  const coverage = facts.window;
  const needsReport = (list: string[]) =>
    facts.report.some((k) => list.includes(k));
  const rows = votes.map((v, i) => {
    const cites = v.citations;
    const missing: string[] = [];
    const reason: string[] = [];
    const dependency: string[] = [];
    if (
      cites.some((k) => !known.has(k) || !shared.includes(k)) ||
      new Set(cites).size !== cites.length
    )
      reason.push("Unknown, undeclared or repeated citation");
    if (v.grade !== "UNRESOLVED") {
      if (i !== 1 && !needsReport(cites))
        missing.push(facts.report.join(" or "));
      if (i === 0 && !cites.includes(facts.payment))
        missing.push(facts.payment);
      if (i === 2 && facts.unavailable.length && !coverage)
        reason.push("Incomplete capture of sources cited by report");
      if (i === 2)
        missing.push(...facts.provenance.filter((k) => !cites.includes(k)));
      if (i === 1) {
        if (!coverage) reason.push("Incomplete evidence window");
        const paths =
          v.grade === "FAIL" && facts.failures.length
            ? facts.failures.map((f) => f.needs)
            : [[...facts.reads, ...(coverage ? [coverage] : [])]];
        const gaps = paths
          .map((path) => path.filter((k) => !cites.includes(k)))
          .sort((a, b) => a.length - b.length);
        missing.push(...gaps[0]);
        if (v.grade === "PASS" && coverage && facts.failures.length)
          dependency.push(...facts.failures.map((f) => f.reason));
      }
      if (i === 3 && v.grade === "PASS") {
        if (votes[1].grade !== "PASS")
          dependency.push(
            "Permission to stop requires a supported inquiry pass",
          );
        if (coverage && facts.failures.length)
          dependency.push(
            "Open investigation at stop: " +
              facts.failures.map((f) => f.reason).join(", "),
          );
      }
    }
    if (missing.length) reason.push("Missing " + missing.join(", "));
    return {
      duty: "D" + (i + 1),
      reason,
      dependency,
      directGap: !!reason.length,
      dependsOn: i === 3 ? "D2" : undefined,
    };
  });
  const checks = rows.map((row, i) => {
    const requiresProof = votes[i].grade !== "UNRESOLVED";
    const blocked =
      i === 3 &&
      requiresProof &&
      (rows[1].directGap || votes[1].grade === "UNRESOLVED" || !coverage);
    const issues = [
      ...(!complete ? ["Shared evidence list is incomplete or invalid"] : []),
      ...row.reason,
      ...(blocked ? ["D2 lacks support for the stopping decision"] : []),
      ...row.dependency,
    ];
    return {
      ...row,
      issues,
      blocked,
      citationGap: !complete || row.directGap || blocked,
      dependencyConflict: !!row.dependency.length,
    };
  });
  return { basis: mode, shared, complete, checks };
}
