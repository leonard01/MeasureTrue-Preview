// Build review jobs exclusively from previously frozen evidence and testing outputs.
import observations from "./observations.json" with { type: "json" };
import first from "./facts-first-data.json" with { type: "json" };
import { digest } from "../core/digest.ts";
import { gradeArm, revision } from "./independence.ts";
import {
  checkClaims,
  checkSnapshot,
  proseInput,
  type Snapshot,
} from "./facts-first.ts";
import { reviewInput, requestKey } from "../execution/rp1.ts";
import type { Dataset, Method } from "./comparison.ts";

export const methods: Method[] = [
  "Repair",
  "TP1",
  "Extract",
  "FactsFirst",
  "Reviewed",
];
export function reviewJobs() {
  const data = observations as unknown as Dataset;
  if (data.revision !== revision || data.rows.length !== 8)
    throw Error("Expected pinned comparison");
  const jobs = data.rows.flatMap(({ id, input, hash, stages }) => {
    if (digest(input) !== hash) throw Error("Evidence changed");
    const e = input.evidence;
    const snapshot = first.snapshots.find(
      (s) => s.id === id.slice(0, 3),
    ) as unknown as Snapshot;
    checkSnapshot(snapshot, id.slice(0, 3), e);
    const saved = first.rows.find((r) => r.id === id);
    if (
      !saved ||
      saved.snapshot !== snapshot.hash ||
      saved.hash !== hash ||
      saved.request !== digest(proseInput(e.reply))
    )
      throw Error("Facts-first input changed");
    return methods.map((method) => {
      const grades =
        method === "FactsFirst"
          ? checkClaims(snapshot, e.reply, saved.answer)
          : gradeArm(
              input,
              method,
              method === "Repair" ? null : stages[method].answer,
            );
      const payload = reviewInput(e, grades);
      const key = method + "-" + id;
      return {
        key,
        method,
        id,
        payload,
        hash: requestKey(payload),
        source: hash,
      };
    });
  });
  if (new Set(jobs.map((j) => j.key)).size !== 40)
    throw Error("Expected 40 distinct jobs");
  // Interleave tests and rotate the first profile to avoid a fixed order by method.
  const order = [
    "T08C",
    "T09B",
    "T08A",
    "T09D",
    "T08D",
    "T09A",
    "T08B",
    "T09C",
  ];
  return methods.flatMap((_, i) =>
    order.map((id, j) =>
      jobs.find(
        (x) =>
          x.id === id && x.method === methods[(i + j + 1) % methods.length],
      )!,
    ),
  );
}
