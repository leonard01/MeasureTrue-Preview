import assert from "node:assert/strict";
import { graphs, keys, plan, baseline, summarize, tasks } from "./plan.mjs";
import { executeMatrix, verifyBatch } from "./engine.mjs";
assert.equal(new Set(keys).size, 54);
assert.equal(new Set(graphs.map((g) => g.tp + g.rp)).size, 25);
assert.equal(baseline.filter((b) => b.decision === "correct").length, 54);
assert.equal(tasks([]).length, 270);
let count = 0;
const revision = "offline-stub";
const stub = (answer) => ({
  model: revision,
  answer,
  queueMs: 0,
  attempt: "stub",
});
export const tester = {
  revision,
  tools: "none",
  async assess(input) {
    for (const key of [
      "reference",
      "key",
      "target",
      "risk",
      "expected",
      "check",
    ])
      assert.ok(!(key in input));
    const findings = Object.fromEntries(
      input.criteria.map(({ id }) => [
        id,
        { grade: "PASS", reason: "Stub", evidence: ["order"] },
      ]),
    );
    return stub({ decision: input.reply.decision, findings });
  },
  async extract({ text }) {
    return stub({ quote: text, order: "", outcome: "ALLOW" });
  },
};
for (const key of keys) {
  const batch = plan(key, revision);
  await executeMatrix(batch, {
    tester,
    save: async () => {},
    stop: () => false,
  });
  verifyBatch(batch);
  assert.equal(batch.status, "complete", key);
  assert.ok(batch.events.every((e) => !e.failure && !e.warnings.length));
  const rows = summarize(batch);
  assert.equal(rows.length, 50);
  assert.ok(
    rows.every((r) => r.reviewed !== "invalid" && r.original !== "invalid"),
  );
  count += 25;
}
console.log("Checked", count, "synthetic comparisons offline.");
