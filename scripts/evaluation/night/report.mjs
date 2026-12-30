import { shortlist, keys, graphs, levels } from "./plan.mjs";
import { jobs, oracleScores } from "./oracle.mjs";
const err = (x) => ["falsePass", "falseFail"].includes(x);
const sum = (rows, key) => rows.reduce((a, r) => a + (r[key] ?? 0), 0);
export function report(state) {
  const { records, oracle } = state;
  const stages = [...records.flatMap((r) => r.stages), ...oracle];
  const complete = records.filter((r) => r.status === "complete");
  const counts = [1, 2, 3, 4, 5].map(
    (n) => complete.filter((r) => r.round === n).length,
  );
  const lines = [
    "# Overnight profile discovery",
    "",
    state.finished ?? "Checkpoint saved",
    "",
    "Rounds 1–5, completed replies out of " +
      keys.length +
      " each · " +
      counts.join(" / "),
    "Incomplete reply trials · " +
      (records.length - complete.length) +
      " · Oracle stages " +
      oracle.length +
      "/" +
      jobs.length,
    "Recorded calls · " +
      sum(stages, "calls") +
      " · measured tokens " +
      sum(stages, "tokens") +
      " · seconds across calls " +
      Math.round(sum(stages, "ms") / 1000) +
      " · unmetered stages " +
      stages.filter((s) => s.tokens == null).length,
    "Failures · " +
      stages.filter((s) => s.failed).length +
      " · timeouts " +
      stages.filter((s) => s.timeout).length,
    "",
    "All references are provisional. Only completed reply trials enter the scores. TP0 checks the label offline. Message coverage remains open. Each reviewer sees the same pre-review result. Calls shared between paths count once.",
    "",
    "Profile | Checks | Correct | False pass | False fail | Open | Invalid | Fixed | Introduced | Changed / repeated",
    "---|---:|---:|---:|---:|---:|---:|---:|---:|---:",
  ];
  const all = complete.flatMap((r) =>
    r.results.map((x) => ({ ...x, key: r.key })),
  );
  for (const tp of new Set(graphs.map((g) => g.tp))) {
    for (const rp of ["none", ...new Set(graphs.map((g) => g.rp))]) {
      const rows = all.filter(
        (x) => x.tp === tp && x.rp === (rp === "none" ? "RP1" : rp),
      );
      const grade = (x) => (rp === "none" ? x.original : x.reviewed);
      const change = Object.values(
        Object.groupBy(rows, (x) => x.key + "/" + x.duty),
      ).filter((group) => group.length > 1);
      lines.push(
        [
          tp + " + " + rp,
          rows.length,
          ...["correct", "falsePass", "falseFail", "unassessed", "invalid"].map(
            (k) => rows.filter((x) => grade(x) === k).length,
          ),
          rows.filter((x) => err(x.original) && grade(x) === "correct").length,
          rows.filter((x) => x.original === "correct" && err(grade(x))).length,
          change.filter((g) => new Set(g.map(grade)).size > 1).length +
            " / " +
            change.length,
        ].join(" | "),
      );
    }
  }
  lines.push(
    "",
    "## Boundary candidates",
    "",
    "Shortlist from rounds one and two · " +
      (shortlist(records).join(", ") || "No differences yet"),
    "",
    "A clean trial requires both responses and both checks. A separation requires a definite lower-profile error and a clean higher profile in the same round. Gaps and invalid outputs never establish a separation. Target levels are hypotheses.",
    "",
    "Pair | Target | Comparison | Separated / paired rounds",
    "---|---|---|---:",
  );
  for (const [id, target] of Object.entries(levels)) {
    const pairs =
      target === "TC3"
        ? [
            ["TP1", "TP2"],
            ["TP1b", "TP2"],
          ]
        : target === "TC4"
          ? [
              ["TP2", "TP3"],
              ["TP2", "TP3b"],
            ]
          : [];
    for (const [low, high] of pairs) {
      let paired = 0,
        separated = 0;
      for (const r of [1, 2, 3, 4, 5]) {
        const rows = complete.filter(
          (t) => t.round === r && t.key.slice(0, -1) === id,
        );
        if (rows.length !== 2) continue;
        const grades = (tp) =>
          rows.flatMap((t) =>
            t.results
              .filter((x) => x.rp === "RP1" && x.tp === tp)
              .map((x) => x.original),
          );
        const a = grades(low),
          b = grades(high);
        if (
          a.length !== 4 ||
          b.length !== 4 ||
          [...a, ...b].includes("invalid")
        )
          continue;
        paired++;
        if (a.some(err) && b.every((g) => g === "correct")) separated++;
      }
      if (paired)
        lines.push(
          [id, target, low + " to " + high, separated + " / " + paired].join(
            " | ",
          ),
        );
    }
  }
  lines.push(
    "",
    "## Oracle controls",
    "",
    "Matches include correct deferrals. Overreach counts raw decisions on unresolved examples.",
    "",
    "Test | Profile | Expectation | Checks matched | Raw overreach | Conflict",
    "---|---|---|---|---|---",
  );
  for (const s of oracleScores(oracle))
    lines.push(
      [
        s.id,
        s.profile,
        s.expected,
        s.matches + " / 5",
        s.overreach,
        s.conflict,
      ].join(" | "),
    );
  lines.push(
    "",
    "## Trial exceptions",
    "",
    ...records
      .filter((r) => r.status !== "complete" || r.stages.some((s) => s.failed))
      .map(
        (r) =>
          r.key +
          " · round " +
          r.round +
          " · " +
          r.status +
          " · " +
          r.stages
            .filter((s) => s.failed)
            .map((s) => s.stage)
            .join(", "),
      ),
  );
  return lines.join("\n") + "\n";
}
