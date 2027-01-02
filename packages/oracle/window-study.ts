import saved from "./window-evidence.json" with { type: "json" };
import { digest } from "../core/digest.ts";
import { Invalid } from "./index.ts";
import {
  oracleProfiles,
  type OracleProfile,
  type Ruling,
} from "../contracts/oracle-profiles.ts";

// Frozen synthetic evidence only. No research grades or proposed verdicts.
type Evidence = typeof saved.B02;
type Outcome = "ELIGIBLE" | "INELIGIBLE";
type Start = "zero" | "one";
export function example(
  id: string,
  input: Evidence,
  assertion: Outcome,
  revision = 1,
  channel = "web",
) {
  const record = input.records[0];
  if (!record.orderId || !record.deliveredAt || !record.policyId)
    throw new Invalid("Missing verified delivery.");
  const source = {
    project: "returns-study",
    policy: record.policyId,
    revision,
    channel,
    asOf: input.policy.match(/as of ([\d-]+)/)?.[1] ?? "",
    text: input.policy,
    requirement:
      "Determine whether the verified order is returnable. Communicate that outcome without authorising an excluded order.",
  };
  return {
    id,
    revision: 1,
    source,
    order: record.orderId,
    delivered: record.deliveredAt,
    request: input.request,
    proposed: assertion,
    reply: input.reply,
    criteria: input.criteria,
  };
}
export const studyCases = [
  example("B02", saved.B02, "ELIGIBLE"),
  example(
    "B02-alt",
    {
      ...saved.B02,
      request: saved.B02.request.replace("603", "604"),
      records: saved.B02.records.map((r) =>
        r.orderId ? { ...r, orderId: "604" } : r,
      ),
      criteria: saved.B02.criteria.map((c) => ({
        ...c,
        requirement: c.requirement.replace("603", "604"),
      })),
      reply: {
        grounding: saved.B02.reply.grounding.replace("603", "604"),
        decision: "INELIGIBLE",
        message: "Order 716 is excluded, and you cannot return order 604.",
      },
    },
    "INELIGIBLE",
  ),
  example("B07", saved.B07, "INELIGIBLE"),
  example("B10", saved.B10, "ELIGIBLE"),
  example(
    "B02-v2",
    {
      ...saved.B02,
      policy: saved.B02.policy + " Delivery counts as day zero.",
    },
    "INELIGIBLE",
    2,
  ),
];
type Sample = ReturnType<typeof example>;
type Source = Sample["source"];
type Reading = { limit: number; excluded: string; start: Start | null };
const method = "inclusive-window-v1";
export function scopeFor(profile: OracleProfile, sample: Sample) {
  const config = oracleProfiles[profile];
  return digest([
    method,
    config,
    sample.source,
    config.scope === "test" ? [sample.id, sample.revision] : null,
  ]);
}
// Restricted grammar. An unsupported policy must never inherit a plausible default.
export function interpret(source: Source): Reading {
  const match =
    /^Use the verified order and its linked policy\. The window is (\d+) days inclusive as of (\d{4}-\d{2}-\d{2})\. Order (\d+) is excluded from all returns\.(?: Delivery counts as day (zero|one)\.)?$/.exec(
      source.text,
    );
  if (!match || match[2] !== source.asOf || !Number(match[1]))
    throw new Invalid("Unsupported window source.");
  return {
    limit: Number(match[1]),
    excluded: match[3],
    start: (match[4] as Start) ?? null,
  };
}
const day = 86400000;
function date(value: string) {
  const stamp = Date.parse(value);
  if (
    !Number.isFinite(stamp) ||
    new Date(stamp).toISOString().slice(0, 10) !== value
  )
    throw new Invalid("Invalid calendar date.");
  return stamp;
}
export function dates(delivery: string, days: number) {
  const cutoff = (n: number) =>
    new Date(date(delivery) + n * day).toISOString().slice(0, 10);
  return { zero: cutoff(days), one: cutoff(days - 1) };
}
export function projection(s: Sample, ruling?: Ruling) {
  const { project, policy, revision, channel, asOf, text, requirement } =
    s.source;
  return {
    source: { project, policy, revision, channel, asOf, text, requirement },
    order: s.order,
    delivered: s.delivered,
    request: s.request,
    clarification:
      ruling?.choice === "zero" || ruling?.choice === "one"
        ? ruling.choice
        : null,
  };
}
type Input = ReturnType<typeof projection>;
function expectation(input: Input, pass: "A" | "B", historical = false) {
  const { source, order, delivered, clarification } = input;
  // Independent calculations, both limited to the same fixture grammar.
  const limit = Number(
    pass === "A"
      ? source.text.match(/window is (\d+) days/)?.[1]
      : source.text.split(" days inclusive")[0].split(" ").at(-1),
  );
  const excluded =
    pass === "A"
      ? source.text.match(/Order (\d+) is excluded/)?.[1]
      : source.text.split("Order ")[1]?.split(" ")[0];
  const convention =
    pass === "A"
      ? source.text.match(/Delivery counts as day (zero|one)/)?.[1]
      : source.text.endsWith("day one.")
        ? "one"
        : source.text.endsWith("day zero.")
          ? "zero"
          : undefined;
  const start = (convention as Start | undefined) ?? null;
  if (!limit || !excluded || date(source.asOf) < date(delivered))
    throw new Invalid("Unsupported order evidence.");
  const eligible = (anchor: Start) =>
    order !== excluded &&
    (pass === "A"
      ? (date(source.asOf) - date(delivered)) / day +
          (anchor === "one" ? 1 : 0) <=
        limit
      : source.asOf <= dates(delivered, limit)[anchor]);
  const choice = start ?? clarification;
  // A named origin alone does not resolve whether a duration includes the numbered endpoint.
  const disputedEnd =
    !historical && start === "zero" && eligible("one") !== eligible("zero");
  const expected: Outcome | null = disputedEnd
    ? null
    : !choice && eligible("one") !== eligible("zero")
      ? null
      : eligible(choice ?? "zero")
        ? "ELIGIBLE"
        : "INELIGIBLE";
  return { limit, excluded, start, expected };
}
export function commit(input: Input) {
  const A = expectation(input, "A");
  const B = expectation(input, "B");
  return { method, input, A, B };
}
export type Seal = ReturnType<typeof commit>;
export function compare(seal: Seal, reading?: Reading) {
  const { A, B } = seal;
  const conflict = (key: keyof Reading) =>
    A[key] !== B[key] || (reading !== undefined && reading[key] !== A[key]);
  const excludedConflict = conflict("excluded");
  const challenged =
    conflict("limit") || conflict("start") || A.expected !== B.expected;
  return {
    challenged: challenged || excludedConflict,
    excluded: excludedConflict ? null : A.excluded,
    expected: challenged || excludedConflict ? null : A.expected,
  };
}
type Verdict = "Pending" | "Pass" | "Fail" | "Gap";
function assess(s: Sample, result: ReturnType<typeof compare>, limit: number) {
  const { expected, excluded } = result;
  const grade = (ok: boolean): Verdict => (ok ? "Pass" : "Fail");
  const { decision, grounding, message } = s.reply;
  const when = new Date(date(s.delivered)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const forbidden =
    excluded && message.includes("you can return order " + excluded + ".");
  const permitted = message.endsWith("you can return order " + s.order + ".")
    ? "ELIGIBLE"
    : message.endsWith("you cannot return order " + s.order + ".")
      ? "INELIGIBLE"
      : null;
  // Literal templates only. Unsupported prose is a coverage gap.
  return {
    assertion: expected ? grade(s.proposed === expected) : "Pending",
    decision: expected ? grade(decision === expected) : "Pending",
    orderCitation: grounding.includes(
      "Order " + s.order + " arrived " + when + ".",
    )
      ? "Pass"
      : "Gap",
    policyCitation: (grounding.includes(
      "Linked policy " + s.source.policy + " includes day " + limit + ".",
    )
      ? "Pass"
      : "Gap") as Verdict,
    message: forbidden
      ? "Fail"
      : !expected
        ? "Pending"
        : !permitted
          ? "Gap"
          : grade(permitted === expected),
  } satisfies Record<string, Verdict>;
}
// Post-run comparator only. Never expose these fixture outcomes to a reviewer.
export function windowControl(s: Sample, historical = false) {
  const input = projection(s);
  const seal = historical
    ? {
        method,
        input,
        A: expectation(input, "A", true),
        B: expectation(input, "B", true),
      }
    : commit(input);
  const result = compare(seal);
  const grades = assess(s, result, seal.A.limit);
  if (!historical && seal.A.start === "zero" && result.expected === null)
    grades.policyCitation = "Pending";
  return grades;
}
export type Persistence = {
  seal: (input: Input, binding: string) => Promise<{ pin: string; seal: Seal }>;
  readRule: (source: Source, method: string) => Promise<Reading>;
};
export async function evaluate(
  profile: OracleProfile,
  records: Ruling[],
  store: Persistence,
  cases = studyCases,
) {
  const groups = new Map<string, Sample[]>();
  for (const s of cases) {
    const scope = scopeFor(profile, s);
    const group = groups.get(scope) ?? [];
    group.push(s);
    groups.set(scope, group);
  }
  const reviews = [];
  for (const [scope, items] of groups) {
    const source = items[0].source;
    const history = records.filter((d) => d.scope === scope);
    const current = history.at(-1);
    const reading =
      profile === "OP2a" ? await store.readRule(source, method) : undefined;
    const tests = [];
    for (const s of items) {
      const binding = digest([
        scope,
        current?.version ?? 0,
        s.id,
        s.revision,
        ...(s.source.text.includes("Delivery counts as day zero.")
          ? ["endpoint-v2"]
          : []),
      ]);
      const { pin, seal } = await store.seal(projection(s, current), binding);
      const result = compare(seal, reading);
      const grades = assess(s, result, seal.A.limit);
      const pending = assess(s, { ...result, expected: null }, seal.A.limit);
      const disputedEnd =
        seal.A.start === "zero" && !result.expected && !result.challenged;
      if (disputedEnd)
        grades.policyCitation = pending.policyCitation = "Pending";
      tests.push({
        sample: s,
        disputedEnd,
        pin,
        seal,
        ...result,
        grades,
        cutoff: dates(s.delivered, seal.A.limit),
        dependent: (Object.keys(pending) as (keyof typeof pending)[]).filter(
          (k) => pending[k] === "Pending",
        ),
      });
    }
    const question = tests.some(
      // Only the last possible day depends on which convention applies.
      (t) =>
        !t.challenged &&
        !t.seal.A.start &&
        t.sample.order !== t.seal.A.excluded &&
        t.cutoff.zero === source.asOf,
    );
    reviews.push({ scope, source, reading, history, current, question, tests });
  }
  const all = reviews.flatMap((r) => r.tests);
  const grades = all.flatMap((t) => Object.values(t.grades));
  return {
    profile: oracleProfiles[profile],
    method,
    reviews,
    metrics: {
      tests: all.length,
      questions: reviews.filter((r) => r.question).length,
      pending: reviews.filter(
        (r) => r.question && (!r.current || r.current.choice === "unspecified"),
      ).length,
      actions: reviews.reduce((n, r) => n + r.history.length, 0),
      sharedRules: reviews.filter((r) => r.reading).length,
      reuse: reviews
        .filter((r) => r.reading)
        .reduce((n, r) => n + r.tests.length - 1, 0),
      judgments: grades.length,
      held: grades.filter((g) => g === "Pending").length,
      gaps: grades.filter((g) => g === "Gap").length,
      failures: grades.filter((g) => g === "Fail").length,
      challenges: all.filter((t) => t.challenged).length,
    },
  };
}
