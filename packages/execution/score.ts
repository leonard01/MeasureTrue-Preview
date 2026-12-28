import type { Run, Profile, Observation, Grade } from "./index.ts";

function result(run: Run, profile: Profile) {
  const observations = run.observations.filter((o) => o.profile === profile);
  const sum = (f: (o: Observation) => number) =>
    observations.reduce((a, o) => a + f(o), 0);
  const missingUsage = observations.some((o) => o.calls > 0 && !o.usage);
  const items = run.examples.map((e, index) => {
    const o = observations.find((o) => o.index === index);
    const rows = e.input.criteria.map(({ id, label }) => {
      const f = o?.findings[id];
      const actual: Grade | undefined = f?.grade;
      const reference = e.reference[id];
      const covered = actual === "PASS" || actual === "FAIL";
      const outcome = !covered
        ? "Gap"
        : reference === actual
          ? actual === "PASS"
            ? "Verified pass"
            : "Verified fail"
          : actual === "PASS"
            ? "False pass"
            : "False fail";
      const detail =
        o?.failure ??
        f?.reason ??
        (profile === "TP0" && id !== "decision"
          ? "TP0 only checks the decision."
          : "No valid finding recorded.");
      return {
        id,
        label,
        actual: actual ?? "Missing",
        reference,
        covered,
        outcome,
        detail,
        evidence: f?.evidence ?? [],
      };
    });
    return {
      index,
      rows,
      decision: o?.decision,
      approvedDecision: e.expected,
      differentDecision: !!o?.decision && o.decision !== e.expected,
      warnings: o?.warnings ?? [],
      failure: o?.failure,
      elapsedMs: o?.elapsedMs,
      tokens: o?.usage?.total ?? (o?.calls === 0 ? 0 : null),
    };
  });
  const rows = items.flatMap((i) => i.rows);
  const assessed = rows.filter((r) => r.covered);
  const count = (label: string) =>
    assessed.filter((r) => r.outcome === label).length;
  const verifiedPass = count("Verified pass"),
    verifiedFail = count("Verified fail"),
    falsePass = count("False pass"),
    falseFail = count("False fail");
  const decisions = assessed.filter((r) => r.id === "decision");
  const gaps = rows.length - assessed.length;
  const qualified =
    !!run.finished &&
    !run.error &&
    !gaps &&
    !falsePass &&
    !falseFail &&
    items.every((i) => !i.failure && !i.warnings.length);
  return {
    profile,
    items,
    applicable: rows.length,
    assessed: assessed.length,
    gaps,
    correct: verifiedPass + verifiedFail,
    verifiedPass,
    verifiedFail,
    falsePass,
    falseFail,
    positive: verifiedPass + falseFail,
    negative: verifiedFail + falsePass,
    decisions: decisions.length,
    decisionCorrect: decisions.filter((r) => r.actual === r.reference).length,
    qualified,
    elapsedMs: sum((o) => o.elapsedMs),
    queueMs: sum((o) => o.queueMs),
    calls: sum((o) => o.calls),
    input: missingUsage ? null : sum((o) => o.usage?.input ?? 0),
    output: missingUsage ? null : sum((o) => o.usage?.output ?? 0),
    tokens: missingUsage ? null : sum((o) => o.usage?.total ?? 0),
  };
}
export function report(run: Run, active = false) {
  const status = run.finished
    ? run.error
      ? "Incomplete"
      : "Complete"
    : active
      ? "Running"
      : "Interrupted";
  const done = run.observations.length;
  const total = run.examples.length * run.profiles.length;
  const frozen = !!run.finished || !active;
  return {
    id: run.id,
    evidenceVersion: run.evidenceVersion,
    reviewId: run.reviewId,
    started: run.started,
    mode: run.mode,
    profiles: run.profiles,
    versions: run.versions,
    elapsedMs: run.elapsedMs,
    error: run.error,
    status,
    done,
    total,
    tests: [...new Set(run.examples.map((e) => e.pin.id))],
    examples: frozen
      ? run.examples.map(({ input, pin, name, title }) => ({
          input,
          pin,
          name,
          title,
        }))
      : [],
    results: frozen ? run.profiles.map((p) => result(run, p)) : [],
  };
}
export type Report = ReturnType<typeof report>;
