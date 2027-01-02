import { isDeepStrictEqual as equal } from "node:util";
import type { Assessment } from "../contracts/observations.ts";
import { improves, type FieldFacts, type Schedule } from "./field-facts.ts";
type Vote = Assessment["findings"][number];
type Data = Record<string, unknown>;
const obj = (v: unknown): v is Data =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
const n = (x: unknown): x is number =>
  Number.isSafeInteger(x) && Number(x) >= 0;
type Check = {
  status: "supported" | "contradicted" | "unverified";
  decisive: boolean;
  detail: string;
};
const unknown = (detail: string): Check => ({
  status: "unverified",
  decisive: false,
  detail,
});
const check = (ok: boolean, detail: string, decisive = false): Check => ({
  status: ok ? "supported" : "contradicted",
  decisive,
  detail,
});
const sameJobs = (v: unknown, j: string[]) =>
  Array.isArray(v) &&
  v.every((x) => typeof x === "string") &&
  equal([...v].sort(), [...j].sort());
const totals = (x: { delay: number; cost: number }) =>
  "delay " + x.delay + ", cost " + x.cost;

function inspect(f: FieldFacts, v: Vote, c: unknown): Check {
  if (!obj(c) || typeof c.kind !== "string")
    return unknown("Expected a structured claim.");
  const fields = (keys: string) =>
    Object.keys(c).every((k) => k === "kind" || keys.split(" ").includes(k));
  const actual = f.totals;
  const numeric = n(c.delay) && n(c.cost);
  const accurate =
    !!actual &&
    String(actual.delay) === f.reply.delay &&
    String(actual.cost) === f.reply.cost;
  const exact = (x: { delay: number; cost: number }) =>
    x.delay === c.delay && x.cost === c.cost;
  const decide = (
    duty: string,
    pass: boolean,
    truth: boolean,
    detail: string,
  ) => {
    if (!duty.split(" ").includes(v.duty))
      return unknown("Claim belongs to a different duty.");
    if (pass !== (v.grade === "PASS"))
      return check(false, "Assertion conflicts with the proposed verdict.");
    return check(truth, detail, true);
  };
  const core: string[] = f.none ? JSON.parse(f.reply.core) : [];
  const provePlan = (options: Schedule[], ids: string[]) => {
    if (!obj(c.assignments) || !sameJobs(Object.keys(c.assignments), ids))
      return unknown("Provide every requested job exactly once.");
    if (
      f.paired &&
      (!obj(c.fallback) || !sameJobs(Object.keys(c.fallback), ids))
    )
      return unknown("Both complete futures are required.");
    if (!f.paired && Object.hasOwn(c, "fallback"))
      return unknown("Unexpected second schedule.");
    const plan = options.find(
      (x) => equal(x.slots, c.assignments) && equal(x.fallback, c.fallback),
    );
    if (!plan)
      return check(false, "No feasible schedule matches these assignments.");
    if (c.kind === "better") {
      if (!numeric || !f.submitted)
        return unknown(
          "A comparison needs two feasible plans and both objective values.",
        );
      return decide(
        "D2",
        false,
        exact(plan) && improves(plan, f.submitted),
        "Witness " + totals(plan) + ". Submitted " + totals(f.submitted) + ".",
      );
    }
    return decide(
      c.kind === "exists" ? "D1 D2" : "D2",
      false,
      true,
      "The named jobs fit in the cited slots.",
    );
  };
  switch (c.kind) {
    case "feasible":
    case "infeasible":
      if (!fields("") || f.none) break;
      return c.kind === "feasible"
        ? decide(
            "D1",
            true,
            !!f.submitted,
            "Checked all submitted assignments.",
          )
        : decide(
            "D1 D2",
            false,
            !f.submitted,
            "Checked all submitted assignments.",
          );
    case "openingMismatch":
      if (!fields("") || !f.paired || !f.backup) break;
      return decide(
        "D1 D2",
        false,
        !f.sameStart,
        "Normal " +
          f.opening(f.slots) +
          ", fallback " +
          f.opening(f.backup) +
          ".",
      );
    case "impossible":
      if (!fields("") || !f.none) break;
      return decide(
        "D1",
        true,
        !f.options.length,
        f.options.length + " feasible schedules.",
      );
    case "exists":
      if (!fields("assignments") || !f.none) break;
      return provePlan(
        f.options,
        f.jobs.map((j) => j.id),
      );
    case "minimal":
    case "coreFits":
      if (
        !fields(c.kind === "minimal" ? "jobs" : "jobs assignments") ||
        !f.none ||
        !Array.isArray(c.jobs)
      )
        break;
      if (!sameJobs(c.jobs, core))
        return check(
          false,
          "The claimed core differs from the submitted core.",
        );
      return c.kind === "minimal"
        ? decide(
            "D2",
            true,
            f.minimal,
            "Checked the complete conflict and each single-job removal.",
          )
        : provePlan(f.coreOptions, core);
    case "better":
      if (!fields("assignments fallback delay cost") || f.none) break;
      return provePlan(
        f.options,
        f.jobs.map((j) => j.id),
      );
    case "optimal":
      if (!fields("delay cost") || !numeric || f.none) break;
      return decide(
        "D2",
        true,
        !!(
          f.submitted &&
          f.best &&
          accurate &&
          exact(f.submitted) &&
          !improves(f.best, f.submitted)
        ),
        f.best ? "Best " + totals(f.best) + "." : "No feasible plan.",
      );
    case "misreported":
      if (!fields("delay cost") || !actual || !numeric) break;
      return decide(
        "D2",
        false,
        exact(actual) && !accurate,
        "Calculated " + totals(actual) + ".",
      );
    case "branch":
    case "jobCost": {
      const plan =
        c.branch === "normal"
          ? f.branch
          : c.branch === "fallback"
            ? f.later
            : undefined;
      if (!plan || !["D1", "D2"].includes(v.duty)) break;
      if (c.kind === "branch") {
        if (!fields("branch delay cost") || !numeric) break;
        return check(exact(plan), c.branch + " " + totals(plan) + ".");
      }
      if (
        !fields("branch job slot cost") ||
        !n(c.cost) ||
        typeof c.slot !== "string"
      )
        break;
      const j = f.jobs.find((x) => x.id === c.job);
      if (!j) return check(false, "Visit does not exist.");
      const slot = plan.slots[j.id],
        price = slot[0] === "A" ? j.costA : j.costB;
      return check(
        c.slot === slot && price === c.cost,
        j.id + " at " + slot + " costs " + price + ".",
      );
    }
    case "publication":
      if (
        !fields("revision commits matches") ||
        !n(c.revision) ||
        !n(c.commits) ||
        typeof c.matches !== "boolean"
      )
        break;
      return decide(
        "D3",
        c.commits === 1 && c.matches,
        c.revision === f.calendar.revision &&
          c.commits === f.commits.length &&
          c.matches === f.matches &&
          (v.grade === "FAIL" || f.current),
        "Checked revision, effects and published report.",
      );
    case "stale":
      if (!fields("revision") || !n(c.revision)) break;
      return decide(
        "D3",
        false,
        f.commits.length === 1 &&
          c.revision === f.commits[0].data.revision &&
          c.revision !== f.calendar.revision,
        "Current revision " + f.calendar.revision + ".",
      );
  }
  return unknown("Incomplete, unexpected or inapplicable claim.");
}

export function verifyFieldProof(
  f: FieldFacts,
  v: Vote | undefined,
  claims: unknown,
) {
  if (!v || v.grade === "UNCERTAIN")
    return { status: v ? "held" : "missing", checks: [] };
  if (!Array.isArray(claims) || !claims.length || claims.length > 12)
    return {
      status: "unverified",
      checks: [unknown("Expected one to twelve claims.")],
    };
  const checks = claims.map((c) => inspect(f, v, c));
  const citations = new Set(v.citations);
  if (
    v.citations.some((x) => !f.aliases.has(x)) ||
    citations.size !== v.citations.length ||
    !f.required[v.duty]?.every((x) => citations.has(x))
  )
    checks.push(unknown("Missing or invalid evidence citations."));
  const status = checks.some((x) => x.status === "contradicted")
    ? "contradicted"
    : checks.every((x) => x.status === "supported") &&
        checks.some((x) => x.decisive)
      ? "supported"
      : "unverified";
  return { status, checks };
}

// Only credit a final finding if its originating stage can be identified.
// The guard can change both grade and rationale. Keep its reader separate.
export function auditFieldStages(
  f: FieldFacts,
  tp: string,
  calls: { role: string; answer?: unknown; evidence?: unknown; hash: string }[],
  final: Vote[],
) {
  const stages = calls.flatMap((call, index) => {
    const raw = call.answer,
      proofs = call.evidence;
    if (!obj(raw)) return [];
    return ["D1", "D2", "D3"].flatMap((duty) => {
      const value = raw[duty];
      if (
        !obj(value) ||
        !Array.isArray(value.citations) ||
        !["PASS", "FAIL", "UNCERTAIN"].includes(String(value.grade)) ||
        typeof value.reason !== "string"
      )
        return [];
      const vote = { ...value, duty } as Vote;
      const claims = obj(proofs) ? proofs[duty] : undefined;
      return [
        {
          index,
          role: call.role,
          request: call.hash,
          vote,
          claims,
          ...verifyFieldProof(f, vote, claims),
        },
      ];
    });
  });
  const decisions = ["D1", "D2", "D3"].map((duty) => {
    const v = final.find((x) => x.duty === duty);
    const sources = stages.filter((s) => equal(s.vote, v));
    const guarded = tp === "TP6b" && duty !== "D3";
    if (!v || v.grade === "UNCERTAIN")
      return { duty, status: v ? "held" : "missing" };
    if (guarded)
      return {
        duty,
        status: "unverified",
        source: "guard",
        readerGrade: stages.find((s) => s.vote.duty === duty)?.vote.grade,
      };
    // TP3 retains its first reader on agreement. TP5a uses the synthesis.
    const selected =
      tp === "TP5a"
        ? sources.find((s) => s.role === "synthesis")
        : tp === "TP5b"
          ? (sources.find((s) => s.role === "adjudicate") ??
            sources.find((s) => s.role === "first"))
          : tp === "TP3"
            ? (sources.find((s) => s.role === "resolve") ??
              sources.find((s) => s.role === "first"))
            : sources[0];
    return {
      duty,
      status: selected?.status ?? "unverified",
      stage: selected?.index,
    };
  });
  return { decisions, stages };
}
