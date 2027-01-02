import { it, expect } from "vitest";
import { analyse, compare } from "../../packages/reporting/consistency.ts";
import { day30Study } from "../../packages/reporting/studies.ts";
const sample = () => structuredClone(day30Study());
it("replays the five hosted Day 30 trials without counting the shared tester twice", () => {
  const a = analyse(sample());
  expect(a.calls).toBe(330);
  expect(a.tokens).toBe(653519);
  expect(a.pairs.filter((p) => p.qualified)).toHaveLength(5);
  expect(a.pairs[0].metrics).toEqual({
    tokens: 23875,
    elapsedMs: 111588,
    cost: null,
  });
  expect(a.pairs.reduce((n, p) => n + p.post.planned, 0)).toBe(300);
  const p = a.pairs[4],
    t = p.tests[0];
  expect(p.id).toBe("TP3 + RP1");
  expect(p.metrics).toBeNull();
  expect(p.clean).toBe(3);
  expect(p.pre.correct).toBe(50);
  expect(p.post).toMatchObject({
    correct: 48,
    uncertain: 2,
    falsePass: 0,
    falseFail: 0,
  });
  expect(t.gaps).toBe(2);
  expect(t.excluded).toBe(5);
  expect(t.rows[1].changes).toEqual([]);
  expect(t.rows[1].observations.map((v) => v.review)).toEqual([
    "PASS",
    "PASS",
    "UNCERTAIN",
    "UNCERTAIN",
    "PASS",
  ]);
  expect(t.rows.filter((r) => r.excluded)).toHaveLength(2);
});
it.each(["falsePass", "falseFail", "missing", "technical", "invalid"] as const)(
  "blocks a result with %s even when the archived pair claims success",
  (kind) => {
    const s = sample();
    const reply = s.trials[2].pairs[0].replies[kind === "falsePass" ? 1 : 0];
    const check = reply.checks[1];
    if (kind === "technical") reply.reviewFailure = true;
    else if (kind === "invalid") check.reference = "UNCERTAIN";
    else
      check.review =
        kind === "falsePass"
          ? "PASS"
          : kind === "falseFail"
            ? "FAIL"
            : undefined;
    const p = analyse(s).pairs[0];
    expect(p.post.correct).toBe(kind === "technical" ? 48 : 49);
    expect(p.post[kind]).toBe(kind === "technical" ? 2 : 1);
    expect(p.qualified).toBe(false);
    expect(p.metrics).toBeNull();
    if (kind.startsWith("false")) {
      const row = p.tests[0].rows[kind === "falsePass" ? 3 : 1];
      expect(row.changes).toHaveLength(2);
      expect(row.changes[0]).toContain(
        kind === "falsePass" ? "FAIL →" : "PASS →",
      );
      expect(p.tests[0].regressions).toBe(1);
    }
  },
);
it("separates a repair, a stable shared error and an error concealed by a correct whole-reply FAIL", () => {
  const s = sample();
  for (const t of s.trials) {
    const [decision, message] = t.pairs[0].replies[1].checks;
    decision.tester = decision.review = "FAIL"; // the existing message failure still makes the response a FAIL
    message.tester = "PASS";
  }
  const test = analyse(s).pairs[0].tests[0];
  expect(test.rows[2].status).toBe("Consistently wrong");
  expect(test.rows[3].status).toBe("Consistently correct");
  expect(test).toMatchObject({ repairs: 5, shared: 5, hidden: 5 });
  const repaired = sample();
  repaired.trials[2].pairs[0].replies[1].checks[1].tester = "PASS";
  expect(analyse(repaired).pairs[0]).toMatchObject({
    qualified: true,
    pre: { correct: 49 },
    post: { correct: 50 },
  });
});
it("retains a missing round, never treats one round as stability and separates modes", () => {
  const s = sample();
  s.trials.pop();
  s.status = "paused";
  const a = analyse(s);
  expect(a.pairs[0].post).toMatchObject({ missing: 10, planned: 50 });
  expect(a.pairs.every((p) => !p.qualified)).toBe(true);
  s.rounds = 1;
  s.trials.length = 1;
  s.mode = "simulation";
  const b = analyse(s);
  expect(b.pairs[0].tests[0].rows[0].status).toBe("Single observation");
  expect(compare(a, b).matches).toHaveLength(0);
});
it("shows matched changes in correctness while rejecting changed pins", () => {
  const old = analyse(sample()),
    next = structuredClone(old);
  next.pairs[0].tests[0].post.correct--;
  next.tests[0].profiles[next.pairs[1].id] = "other";
  const change = compare(old, next);
  expect(change.matches).toHaveLength(5);
  expect(change.matches[0].trend).toBe("Declined");
  expect(compare(next, old).matches[0].trend).toBe("Improved");
  for (const key of [
    "scope",
    "approval",
    "tools",
    "model",
    "prompts",
    "scoring",
    "evidence",
  ] as const) {
    const current = structuredClone(old);
    current.tests[0][key] = "changed";
    expect(compare(old, current).matches).toHaveLength(0);
  }
});

it("detects the observed decline after the first two live rounds without changing the recording", () => {
  const recording = sample();
  const early = analyse({
    ...recording,
    rounds: 2,
    trials: recording.trials.slice(0, 2),
  });
  const late = analyse({
    ...recording,
    rounds: 3,
    trials: recording.trials.slice(2),
  });
  const history = compare(early, late);
  expect(history.matches.filter((m) => m.trend === "Declined")).toMatchObject([
    {
      id: "TP3 + RP1",
      before: { correct: 20, planned: 20 },
      after: { correct: 28, planned: 30, uncertain: 2 },
    },
  ]);
  expect(history.matches.filter((m) => m.trend === "Same rate")).toHaveLength(
    5,
  );
  expect(recording.trials).toHaveLength(5);
});
it("counts complete rounds across tests and limits history to the unchanged subset", () => {
  const a = sample(),
    b = sample();
  const mixed = {
    ...a,
    tests: [...a.tests, { ...b.tests[0], test: "Other" }],
    trials: a.trials.flatMap((t, i) => [
      t,
      { ...b.trials[i], id: "other-" + i },
    ]),
  };
  mixed.trials[3].pairs[0].replies[0].checks[0].review = "FAIL";
  const r = analyse(mixed);
  expect(r.pairs[0].post).toMatchObject({ correct: 99, planned: 100 });
  expect(r.pairs[0].clean).toBe(4);
  expect(r.pairs[0].qualified).toBe(false);
  expect(compare(analyse(a), r).matches.every((m) => m.test === "Day 30")).toBe(
    true,
  );
});
