import assert from "node:assert/strict";
import { digest } from "../../packages/core/digest.ts";
import { planMatrix, executeMatrix } from "./engine.mjs";
import { matrixReport } from "./report.mjs";
import { networks } from "./network.mjs";
import source from "./approved.json" with { type: "json" };

export const liveNetwork =
  "0e58be8489fa5320a97412e83ad174bca75ecca7e2d4998905420d1f88630d16";
export const rounds = 5;
const { scope, ...meta } = source.meta;
assert.equal(
  scope,
  "144d79064960c3d61bf4833f5d39d8fdb371e46683e24d67ee3bf2c0f9e8cd92",
);
assert.equal(
  digest([meta, source.references, source.checks, source.items]),
  scope,
);
assert.deepEqual(meta.excluded, ["Reply F"]);
const selection = {
  test: meta.test,
  scope,
  testers: ["TP1", "TP2", "TP3"],
  reviewers: ["RP1", "RP2"],
  seconds: 1800,
};
export function plan(tester) {
  const mode = tester ? "live" : "simulation";
  return planMatrix(
    source,
    {
      ...selection,
      mode,
      maxCalls: tester ? 72 : 0,
      acknowledgeFree: !!tester,
      network: tester
        ? liveNetwork
        : networks(mode, "day30-illustration-1").version,
    },
    tester,
  );
}
export async function simulate() {
  const batch = plan();
  await executeMatrix(batch, { stop: () => false, save: async () => {} });
  const r = matrixReport(batch);
  assert.equal(r.reviews, 36);
  assert.deepEqual(
    r.pairs.map((p) => [p.graph.id, p.matches, p.post.accuracy.n]),
    [
      ["TP1 + RP1", 3, 8],
      ["TP1 + RP2", 4, 9],
      ["TP2 + RP1", 4, 9],
      ["TP2 + RP2", 5, 10],
      ["TP3 + RP1", 5, 10],
      ["TP3 + RP2", 4, 9],
    ],
  );
  return batch;
}
