// Keep the planned denominator even when an entire trial never started.
export type Grade = string | undefined;
export type Check = {
  id: string;
  reference: Grade;
  branches?: Grade[];
  resolved?: boolean;
  tester?: Grade;
  review?: Grade;
};
export type Reply = {
  name: string;
  excluded: boolean;
  checks: Check[];
  issues: number;
  result: string;
  testerFailure?: boolean;
  reviewFailure?: boolean;
};
export type Observation = {
  reviewWork?: { calls: number; tokens: number | null };
  testerWork?: {
    calls: number;
    tokens: number | null;
    elapsedMs: number | null;
  };
  id: string;
  qualified: boolean;
  tokens: number | null;
  elapsedMs: number | null;
  cost?: number | null;
  replies: Reply[];
};
export type Trial = {
  id: string;
  status: string;
  calls: number;
  tokens: number | null;
  pairs: Observation[];
};
export type Scope = {
  test: string;
  title: string;
  revision: number;
  scope: string;
  evidence: string;
  approval: string;
  model: string;
  tools: string;
  scoring: string;
  prompts: string;
  network: string;
  profiles: Record<string, string>;
  replies: Reply[];
};
export type Study = {
  id: string;
  mode: string;
  status: string;
  rounds: number;
  tests: Scope[];
  trials: Trial[];
};

const certain = (g: Grade) => g === "PASS" || g === "FAIL";
function outcome(ref: Grade, g: Grade, failed?: boolean) {
  if (failed) return "technical";
  if (!certain(ref)) return "invalid";
  if (g === "UNCERTAIN") return "uncertain";
  if (!certain(g)) return "missing";
  if (g === ref) return g === "PASS" ? "verifiedPass" : "verifiedFail";
  return g === "PASS" ? "falsePass" : "falseFail";
}
type Outcome = ReturnType<typeof outcome>;
const correct = (x: Outcome) => x === "verifiedPass" || x === "verifiedFail";
const wrong = (x: Outcome) => x === "falsePass" || x === "falseFail";
function count(values: Outcome[]) {
  const c = {
    verifiedPass: 0,
    verifiedFail: 0,
    falsePass: 0,
    falseFail: 0,
    technical: 0,
    missing: 0,
    uncertain: 0,
    invalid: 0,
  };
  for (const x of values) c[x]++;
  return {
    ...c,
    correct: c.verifiedPass + c.verifiedFail,
    planned: values.length,
  };
}
function stability(values: Outcome[], grades: Grade[]) {
  if (values.length === 1) return "Single observation";
  if (values.every(correct)) return "Consistently correct";
  if (values.every(wrong)) return "Consistently wrong";
  if (new Set(grades.filter(certain)).size > 1) return "Verdict changed";
  return "Incomplete evidence";
}
function changes(grades: Grade[]) {
  let last: Grade,
    previous = 0;
  const flips: string[] = [];
  grades.forEach((grade, i) => {
    if (!certain(grade)) return;
    if (last && last !== grade)
      flips.push("R" + previous + " " + last + " → R" + (i + 1) + " " + grade);
    previous = i + 1;
    last = grade;
  });
  return flips;
}
function sumKnown(values: (number | null | undefined)[]) {
  return values.length &&
    values.every(
      (n): n is number => typeof n === "number" && Number.isFinite(n),
    )
    ? values.reduce((n, v) => n + v, 0)
    : null;
}
function median(values: (number | null)[]) {
  if (values.some((n) => n === null) || !values.length) return null;
  const sorted = (values as number[]).toSorted((a, b) => a - b);
  return (
    (sorted[Math.floor((sorted.length - 1) / 2)] +
      sorted[Math.floor(sorted.length / 2)]) /
    2
  );
}
function inspect(s: Study, test: Scope, index: number, id: string) {
  const rounds = Array.from({ length: s.rounds }, (_, r) => {
    const trial = s.trials[r * s.tests.length + index] as Trial | undefined;
    const pair = trial?.pairs.find((p) => p.id === id);
    return { trial, pair };
  });
  const rows = test.replies.flatMap((reply, k) =>
    reply.checks.map((check) => {
      const observations = rounds.map(({ pair, trial }, i) => {
        const actual = pair?.replies[k];
        const d = actual?.checks.find((c) => c.id === check.id);
        const invalid =
          !!actual &&
          (actual.name !== reply.name ||
            actual.excluded !== reply.excluded ||
            (!!d && d.reference !== check.reference));
        const before = invalid
          ? "invalid"
          : outcome(check.reference, d?.tester, actual?.testerFailure);
        const after = invalid
          ? "invalid"
          : outcome(
              check.reference,
              d?.review,
              actual?.reviewFailure || actual?.result === "Failed",
            );
        const effect =
          wrong(before) && correct(after)
            ? "Repair"
            : correct(before) && wrong(after)
              ? "Regression"
              : wrong(before) && wrong(after)
                ? "Shared error"
                : correct(before) &&
                    !correct(after) &&
                    !!actual &&
                    actual.result !== "Pending"
                  ? "Coverage lost"
                  : !correct(before) && correct(after)
                    ? "Coverage restored"
                    : "";
        return {
          round: i + 1,
          trial: trial?.id,
          reference: check.reference,
          branches: d?.branches,
          resolved: d?.resolved,
          tester: d?.tester,
          review: d?.review,
          before,
          after,
          effect,
          hidden: actual?.result === "Match" && wrong(after),
          issues: actual?.issues ?? 0,
        } as const;
      });
      const pre = observations.map((o) => o.before),
        post = observations.map((o) => o.after);
      const tp = observations.map((o) => o.tester),
        rp = observations.map((o) => o.review);
      return {
        reply: reply.name,
        duty: check.id,
        reference: check.reference,
        excluded: reply.excluded,
        observations,
        pre: count(pre),
        post: count(post),
        testerChanges: changes(tp),
        changes: changes(rp),
        testerStatus: stability(pre, tp),
        status: stability(post, rp),
      };
    }),
  );
  const required = rows.filter((r) => !r.excluded);
  const checks = required.flatMap((r) => r.observations);
  const clean = rounds.map(
    ({ trial, pair }, r) =>
      trial?.status === "complete" &&
      !!pair?.qualified &&
      required.length > 0 &&
      required.every((row) => correct(row.observations[r].after)) &&
      pair.replies.every((v) => !v.issues),
  );
  return {
    test: test.test,
    id,
    rows,
    pre: count(checks.map((o) => o.before)),
    post: count(checks.map((o) => o.after)),
    clean,
    excluded: rounds.reduce(
      (n, { pair }) =>
        n +
        (pair?.replies.filter((r) => r.excluded && r.result !== "Pending")
          .length ?? 0),
      0,
    ),
    excludedPlanned: test.replies.filter((r) => r.excluded).length * s.rounds,
    repairs: checks.filter((o) => o.effect === "Repair").length,
    regressions: checks.filter((o) => o.effect === "Regression").length,
    shared: checks.filter((o) => o.effect === "Shared error").length,
    gaps: checks.filter((o) => o.effect === "Coverage lost").length,
    hidden: checks.filter((o) => o.hidden).length,
    flags: rounds.reduce(
      (n, { pair }) => n + (pair?.replies.filter((r) => r.issues).length ?? 0),
      0,
    ),
  };
}
function branchCounts(
  rows: {
    reference: Grade;
    branches?: Grade[];
    resolved?: boolean;
    before: Outcome;
  }[],
) {
  let sharedPass = 0,
    sharedFail = 0,
    disagreements = 0,
    judgeErrors = 0,
    unresolved = 0;
  for (const o of rows) {
    const [a, b] = o.branches ?? [];
    if (
      !["PASS", "FAIL"].includes(a ?? "") ||
      !["PASS", "FAIL"].includes(b ?? "")
    ) {
      unresolved++;
      continue;
    }
    if (a !== b) {
      disagreements++;
      if (o.resolved && wrong(o.before)) judgeErrors++;
    } else if (certain(o.reference) && a !== o.reference) {
      if (a === "PASS") sharedPass++;
      else sharedFail++;
    }
  }
  return {
    branches: {
      sharedPass,
      sharedFail,
      disagreements,
      judgeErrors,
      unresolved,
    },
  };
}
export function analyse(s: Study) {
  const pairs = Object.keys(s.tests[0].profiles).map((id) => {
    const tests = s.tests.map((t, i) => inspect(s, t, i, id));
    const clean = Array.from({ length: s.rounds }, (_, i) =>
      tests.every((t) => t.clean[i]),
    ).filter(Boolean).length;
    const qualified =
      s.status === "complete" && s.rounds > 0 && clean === s.rounds;
    const resources = Array.from({ length: s.rounds }, (_, r) =>
      s.tests.map((_, i) =>
        s.trials[r * s.tests.length + i]?.pairs.find((p) => p.id === id),
      ),
    );
    const metric = (key: "tokens" | "elapsedMs" | "cost") =>
      median(resources.map((ps) => sumKnown(ps.map((p) => p?.[key]))));
    const scored = tests.flatMap((t) =>
      t.rows.filter((row) => !row.excluded).flatMap((row) => row.observations),
    );
    return {
      id,
      tests,
      clean,
      qualified,
      reviewWork: {
        calls: sumKnown(resources.flat().map((p) => p?.reviewWork?.calls)),
        tokens: sumKnown(resources.flat().map((p) => p?.reviewWork?.tokens)),
      },
      ...branchCounts(id.startsWith("TP3") ? scored : []),
      testerWork: {
        calls: sumKnown(resources.flat().map((p) => p?.testerWork?.calls)),
        tokens: sumKnown(resources.flat().map((p) => p?.testerWork?.tokens)),
        elapsedMs: sumKnown(
          resources.flat().map((p) => p?.testerWork?.elapsedMs),
        ),
      },
      pre: count(scored.map((o) => o.before)),
      post: count(scored.map((o) => o.after)),
      metrics: qualified
        ? {
            tokens: metric("tokens"),
            elapsedMs: metric("elapsedMs"),
            cost: metric("cost"),
          }
        : null,
    };
  });
  return {
    id: s.id,
    mode: s.mode,
    status: s.status,
    rounds: s.rounds,
    tests: s.tests.map(({ replies, ...pin }) => pin),
    pairs,
    calls: s.trials.reduce((n, r) => n + r.calls, 0),
    tokens: sumKnown(s.trials.map((r) => r.tokens)),
  };
}
export type Analysis = ReturnType<typeof analyse>;

export function compare(previous: Analysis, current: Analysis) {
  const differentMode = previous.mode !== current.mode;
  const changes = new Set<string>();
  if (differentMode) changes.add("Execution mode");
  if (previous.rounds !== current.rounds) changes.add("Round count");
  if (previous.status !== "complete" || current.status !== "complete")
    changes.add("Incomplete execution");
  const matches = [];
  for (const test of current.tests) {
    const old = previous.tests.find((t) => t.test === test.test);
    if (!old) {
      changes.add("Added test · " + test.test);
      continue;
    }
    const fields = {
      evidence: "Evidence",
      approval: "Approval",
      revision: "Revision",
      model: "Model",
      tools: "Tools",
      prompts: "Prompts",
      scoring: "Scoring",
      network: "Network",
      scope: "Test scope",
    } as const;
    for (const key of Object.keys(fields) as (keyof typeof fields)[])
      if (test[key] !== old[key]) changes.add(test.test + " · " + fields[key]);
    for (const pair of current.pairs) {
      const before = previous.pairs
        .find((p) => p.id === pair.id)
        ?.tests.find((t) => t.test === test.test);
      if (!before) {
        changes.add("Added profile · " + pair.id);
        continue;
      }
      const after = pair.tests.find((t) => t.test === test.test)!;
      if (old.profiles[pair.id] !== test.profiles[pair.id])
        changes.add(test.test + " · Profile version · " + pair.id);
      if (
        differentMode ||
        test.scope !== old.scope ||
        test.evidence !== old.evidence ||
        test.approval !== old.approval ||
        test.revision !== old.revision ||
        test.scoring !== old.scoring ||
        test.tools !== old.tools ||
        test.model !== old.model ||
        test.prompts !== old.prompts ||
        test.profiles[pair.id] !== old.profiles[pair.id]
      )
        continue;
      const delta =
        after.post.correct * before.post.planned -
        before.post.correct * after.post.planned;
      const complete =
        previous.status === "complete" && current.status === "complete";
      matches.push({
        test: test.test,
        id: pair.id,
        before: before.post,
        after: after.post,
        trend: !complete
          ? "Incomplete"
          : delta > 0
            ? "Improved"
            : delta < 0
              ? "Declined"
              : "Same rate",
      });
    }
  }
  for (const t of previous.tests)
    if (!current.tests.some((p) => p.test === t.test))
      changes.add("Removed test · " + t.test);
  for (const p of previous.pairs)
    if (!current.pairs.some((q) => q.id === p.id))
      changes.add("Removed profile · " + p.id);
  return { changes: Array.from(changes), matches };
}

// Only align observations within a single study, using the same test, reply,
// duty, round and reviewer. Both reviewers share one pre-review measurement.
export function matchedTesters(a: Analysis) {
  const stages = [];
  let includedTester = false;
  for (const left of a.pairs.filter((p) => p.id.startsWith("TP1 + "))) {
    const reviewer = left.id.slice(6);
    const right = a.pairs.find((p) => p.id === "TP1b + " + reviewer);
    if (!right) continue;
    for (const stage of (includedTester ? ["after"] : ["before", "after"]) as (
      "before" | "after"
    )[]) {
      includedTester = true;
      const differences = [];
      let matched = 0;
      for (const [i, t] of left.tests.entries()) {
        for (const [j, row] of t.rows.entries()) {
          if (row.excluded) continue;
          const other = right.tests[i].rows[j];
          for (const [k, o] of row.observations.entries()) {
            const next = other.observations[k];
            const from = o[stage],
              to = next[stage];
            if ((correct(from) || wrong(from)) && (correct(to) || wrong(to)))
              matched++;
            if (from === to) continue;
            const effect =
              wrong(from) && correct(to)
                ? "Gain"
                : correct(from) && wrong(to)
                  ? "Regression"
                  : correct(to) || wrong(to)
                    ? "Coverage gained"
                    : correct(from) || wrong(from)
                      ? "Coverage lost"
                      : "Gap changed";
            differences.push({
              test: t.test,
              reply: row.reply,
              duty: row.duty,
              reference: row.reference,
              round: o.round,
              from,
              to,
              effect,
            });
          }
        }
      }
      const key = stage === "before" ? "pre" : "post";
      stages.push({
        label: stage === "before" ? "Before review" : "After " + reviewer,
        matched,
        left: left[key],
        right: right[key],
        gains: differences.filter((d) => d.effect === "Gain").length,
        regressions: differences.filter((d) => d.effect === "Regression")
          .length,
        differences,
      });
    }
  }
  return stages;
}
