import observations from "./observations.json" with { type: "json" };
import calendar from "./calendar-repeats.json" with { type: "json" };
import factsRun from "./facts-first-data.json" with { type: "json" };
import { returnsFactsFirst, factsVersion } from "./facts-first.ts";
import { sourceEvidence, digest } from "../oracle/evidence.ts";
import { samples } from "../oracle/pack.ts";
import { report, type Dataset } from "./comparison.ts";
import { reference } from "./reference.ts";
import { isDeepStrictEqual } from "node:util";
import { gradeArm, compare, revision } from "./independence.ts";
import { validate } from "../execution/index.ts";

export function attachFactsFirst(data: Dataset, run = factsRun) {
  if (
    run.version !== factsVersion ||
    run.snapshots.length !== 2 ||
    run.rows.length !== data.rows.length
  )
    throw Error("Invalid facts-first run");
  return ["T08", "T09"].map((id) => {
    const source = sourceEvidence(
      samples.find((s) => s.id === id)!,
      true,
    );
    const group = data.rows.filter((r) => r.id.startsWith(id));
    const { snapshot, jobs } = returnsFactsFirst.prepare(id, source, () =>
      group.map((r) => r.input.evidence.reply),
    );
    if (
      group.length !== 4 ||
      !isDeepStrictEqual(
        snapshot,
        run.snapshots.find((s) => s.id === id),
      )
    )
      throw Error("Fact snapshot mismatch");
    group.forEach((row, i) => {
      const saved = run.rows.find((r) => r.id === row.id);
      returnsFactsFirst.checkSnapshot(snapshot, id, row.input.evidence);
      if (
        !saved ||
        saved.snapshot !== snapshot.hash ||
        saved.hash !== row.hash ||
        saved.request !== digest(jobs[i].request)
      )
        throw Error("Facts-first evidence mismatch");
      row.factsFirst = {
        snapshot: snapshot.hash,
        grades: jobs[i].grade(saved.answer),
        answer: saved.answer,
        calls: [saved.metric],
      };
    });
    return snapshot;
  });
}
export function savedComparison() {
  const data = structuredClone(observations) as unknown as Dataset;
  if (data.revision !== revision)
    throw Error("Unsupported comparison revision");
  for (const r of data.rows) {
    const { expected, reason } = reference(r.input.evidence, r.audit);
    if (!isDeepStrictEqual(r.expected, expected) || reason !== r.reason)
      throw Error("Changed comparison reference");
  }
  const snapshots = attachFactsFirst(data);
  const main = report(data);
  const repeats = calendar.map((c) => {
    const r = data.rows.find((o) => o.id === c.id);
    if (!r || r.hash !== c.hash || c.attempts.length !== 2)
      throw Error("Changed repeat evidence");
    const attempts = [
      r.stages.TP1.answer,
      ...c.attempts.map((x) => x.answer),
    ].map((raw) => {
      const grades = gradeArm(r.input, "TP1", raw);
      return {
        decision: validate(r.input.evidence, raw).decision ?? "OPEN",
        grades,
        counts: compare(grades, r.expected),
      };
    });
    return { id: r.id, attempts };
  });
  return { ...main, repeats, snapshots };
}
export type SavedComparison = ReturnType<typeof savedComparison>;
