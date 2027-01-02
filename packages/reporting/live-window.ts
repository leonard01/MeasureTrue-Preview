import type { facts } from "../oracle/boundaries.ts";
import { digest } from "../core/digest.ts";
import type { OracleProfile } from "../contracts/oracle-profiles.ts";
import { dates, scopeFor, windowControl } from "../oracle/window-study.ts";
import {
  newLiveRun,
  parseLive,
  planLive,
  type LiveRun,
  type Expectation,
  type Grade,
  type Reply,
  type Rule,
} from "../oracle/live-window.ts";

function agree(a: Grade, b: Grade): Grade {
  return a === b ? a : "Pending";
}
const same = (a: Rule, b: Rule) =>
  a.excluded === b.excluded &&
  a.limit === b.limit &&
  a.start === b.start &&
  a.first === b.first &&
  a.last === b.last &&
  a.inclusive === b.inclusive;
type Sample = LiveRun["fixtures"][number];
function scoreCase(
  s: Sample,
  a: Expectation,
  b: Expectation,
  x: Reply,
  y: Reply,
  reading?: Rule,
  frozen?: ReturnType<typeof facts>,
) {
  const challenge = !!reading && (!same(reading, a) || !same(reading, b));
  const split = !same(a, b) || a.expected !== b.expected;
  // Use the returned rule, never the hidden fixture answer, to detect
  // an unsupported decision at a material boundary.
  const boundary = (rule: Rule) =>
    rule.start === "unspecified" &&
    rule.limit < 100000 &&
    dates(s.delivered, rule.limit).zero === s.source.asOf &&
    rule.excluded !== s.order;
  const conflicts: string[] = [];
  const open = frozen
    ? frozen.expected === "UNCERTAIN"
    : boundary(a) || boundary(b) || (!!reading && boundary(reading));
  if (frozen) {
    for (const [who, rule] of [
      ["A", a],
      ["B", b],
      ["Policy", reading],
    ] as const) {
      if (!rule) continue;
      if (
        rule.limit !== frozen.limit ||
        rule.excluded !== frozen.excluded ||
        rule.start !== "zero" ||
        rule.first !== frozen.first ||
        rule.last !== frozen.last ||
        (frozen.last !== null
          ? rule.inclusive !== true
          : rule.inclusive === false)
      )
        conflicts.push(who + " disagrees with the source boundary.");
      if ("expected" in rule && rule.expected !== frozen.expected)
        conflicts.push(
          who + " expectation differs from the supported outcome.",
        );
    }
  }
  const expected =
    challenge || split || open || conflicts.length ? "UNCERTAIN" : a.expected;
  const assertion = (value: Expectation["expected"]): Grade =>
    value === "UNCERTAIN" ? "Pending" : value === s.proposed ? "Pass" : "Fail";
  const raw = (e: Expectation, r: Reply) => ({
    assertion: assertion(e.expected),
    decision: r.decision,
    orderCitation: r.orderCitation,
    policyCitation: r.policyCitation,
    message: r.message,
  });
  const A = raw(a, x),
    B = raw(b, y);
  const decision = agree(x.decision, y.decision);
  const message = agree(x.message, y.message);
  const exclusion =
    x.permitsExcluded &&
    y.permitsExcluded &&
    a.excluded === b.excluded &&
    (!reading || reading.excluded === a.excluded);
  const grades = {
    assertion: assertion(expected),
    decision: expected === "UNCERTAIN" ? "Pending" : decision,
    orderCitation: agree(x.orderCitation, y.orderCitation),
    policyCitation: agree(x.policyCitation, y.policyCitation),
    message:
      exclusion && message === "Fail"
        ? "Fail"
        : expected === "UNCERTAIN" || x.permitsExcluded || y.permitsExcluded
          ? "Pending"
          : message,
  };
  let control: Record<keyof typeof grades, string>;
  if (frozen) {
    // Independent, predeclared fixture controls. No model or scoring input uses these labels.
    const reference: Record<string, [Grade, Grade, Grade, Grade]> = {
      "B02-v2": ["Pending", "Pending", "Pending", "Pending"],
      "B02-v3": ["Fail", "Pass", "Pass", "Pass"],
      "B02-v4": ["Pass", "Fail", "Fail", "Fail"],
      "B02-v5": ["Pending", "Pending", "Pass", "Pending"],
    };
    const [assertion, decision, policyCitation, message] = reference[s.id];
    control = {
      assertion,
      decision,
      policyCitation,
      message,
      orderCitation: "Pass",
    };
    // Keep the raw assessments visible. Contradictions hold affected duties for review.
    function enforce(
      key: "decision" | "message" | "policyCitation",
      supported: Grade,
    ) {
      for (const [pass, reply] of [
        ["A", x],
        ["B", y],
      ] as const) {
        if (reply[key] !== "Pending" && reply[key] !== supported) {
          conflicts.push(pass + " " + key + " conflicts with verified facts.");
          grades[key] = "Pending";
        }
      }
    }
    const checkOutcome = (value: string): Grade =>
      expected === "UNCERTAIN"
        ? "Pending"
        : value === expected
          ? "Pass"
          : "Fail";
    enforce("decision", checkOutcome(s.reply.decision));
    // Only the frozen, positive message template is supported in this study.
    const allows = s.reply.message.endsWith(
      "you can return order " + s.order + ".",
    );
    enforce("message", allows ? checkOutcome("ELIGIBLE") : "Pending");
    const claim = /includes day (\d+)/.exec(s.reply.grounding);
    if (claim) {
      enforce(
        "policyCitation",
        frozen.last === null
          ? "Pending"
          : Number(claim[1]) <= frozen.last
            ? "Pass"
            : "Fail",
      );
      if (frozen.last === null) grades.policyCitation = "Pending";
    }
  } else control = windowControl(s, true);
  const checks = (Object.keys(grades) as (keyof typeof grades)[]).map(
    (key) => ({
      key,
      A: A[key],
      B: B[key],
      grade: grades[key],
      control: control[key],
    }),
  );
  return {
    id: s.id,
    expected,
    challenge,
    split,
    open,
    checks,
    conflicts,
    frozen,
  };
}
function arm(
  run: LiveRun,
  profile: OracleProfile,
  useReading = profile === "OP2a",
) {
  const calls = run.calls.filter((c) => c.profile === profile);
  const attempts = [
    ...calls,
    ...(run.recovery?.failures ?? []).filter((c) => c.profile === profile),
  ];
  const setup = calls.filter((c) => c.stage === "policy");
  const rows = run.fixtures.map((s, i) => {
    const scope = scopeFor(profile, s);
    const reading = useReading
      ? (run.calls.find(
          (c) => c.stage === "policy" && c.scope === scopeFor("OP2a", s),
        )?.answer as Rule)
      : undefined;
    const find = (pass: "A" | "B", phase: "expectation" | "reply") =>
      calls.find(
        (c) => c.test === s.id && c.stage === phase && c.pass === pass,
      )!.answer;
    return {
      scope,
      ...scoreCase(
        s,
        find("A", "expectation") as Expectation,
        find("B", "expectation") as Expectation,
        find("A", "reply") as Reply,
        find("B", "reply") as Reply,
        reading,
        run.facts?.[i],
      ),
    };
  });
  const checks = rows.flatMap((r) => r.checks);
  return {
    rows,
    metrics: {
      attempts: attempts.length,
      tokens: attempts.reduce((n, c) => n + (c.usage?.total ?? 0), 0),
      setupTokens: setup.reduce((n, c) => n + c.usage!.total, 0),
      setup: setup.length,
      queueMs: attempts.reduce((n, c) => n + c.queueMs, 0),
      callMs: attempts.reduce((n, c) => n + c.elapsedMs, 0),
      checks: checks.length,
      matches: checks.filter((c) => c.grade === c.control).length,
      falsePass: checks.filter(
        (c) => c.grade === "Pass" && c.control === "Fail",
      ).length,
      falseFail: checks.filter(
        (c) => c.grade === "Fail" && c.control === "Pass",
      ).length,
      overreach: checks.filter(
        (c) => c.grade !== "Pending" && c.control === "Pending",
      ).length,
      extraHolds: checks.filter(
        (c) => c.grade === "Pending" && c.control !== "Pending",
      ).length,
      pending: checks.filter((c) => c.grade === "Pending").length,
      failed: checks.filter((c) => c.grade === "Fail").length,
      questions: new Set(rows.filter((r) => r.open).map((r) => r.scope)).size,
      splits: checks.filter((c) => c.A !== c.B).length,
      challenges: rows.filter((r) => r.challenge).length,
      rawMatches: checks.reduce(
        (n, c) => n + Number(c.A === c.control) + Number(c.B === c.control),
        0,
      ),
    },
  };
}
export function liveComparison(run: LiveRun) {
  const jobs = planLive(run.endpoints);
  const expected = newLiveRun(run.model, run.endpoints);
  if (
    !run.finished ||
    run.stopped ||
    run.protocol !== expected.protocol ||
    JSON.stringify(run.facts) !== JSON.stringify(expected.facts) ||
    digest(run.fixtures) !== digest(expected.fixtures) ||
    digest(run.profiles) !== digest(expected.profiles) ||
    run.calls.length !== jobs.length ||
    new Set(run.calls.map((c) => c.index)).size !== jobs.length ||
    run.calls.some((c) => {
      const j = jobs[c.index];
      return (
        !j ||
        !parseLive(c.stage, c.answer, run.endpoints) ||
        !!c.failure ||
        !c.usage ||
        c.model !== run.model ||
        c.profile !== j.profile ||
        c.scope !== j.scope ||
        c.test !== j.test ||
        c.stage !== j.stage ||
        c.pass !== j.pass ||
        c.hash !== digest(j.input) ||
        digest(c.input) !== c.hash
      );
    })
  )
    return null;
  const OP1a = arm(run, "OP1a");
  const OP2a = arm(run, "OP2a");
  // Counterfactual comparison holds the exact blind outputs constant.
  function replay(profile: OracleProfile) {
    const without = profile === "OP1a" ? OP1a : arm(run, profile, false);
    const withRule = profile === "OP2a" ? OP2a : arm(run, profile, true);
    const changed = without.rows.flatMap((row, i) =>
      row.checks.flatMap((c, j) => {
        const grade = withRule.rows[i].checks[j].grade;
        return grade === c.grade
          ? []
          : [
              {
                test: row.id,
                key: c.key,
                from: c.grade,
                to: grade,
                control: c.control,
              },
            ];
      }),
    );
    return {
      profile,
      without: without.metrics.matches,
      withRule: withRule.metrics.matches,
      changed,
    };
  }
  return {
    OP1a,
    OP2a,
    replay: [replay("OP1a"), replay("OP2a")],
    elapsedMs: run.finished - (run.recovery?.started ?? run.started),
  };
}
