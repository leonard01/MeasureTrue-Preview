import { it, expect, vi } from "vitest";
import {
  reviewers,
  recorded,
  incompatible,
  estimate,
  type Suite,
  type Selection,
} from "../../packages/contracts/profiles.ts";
import { planProfiles, type Snapshot } from "../../packages/execution/plan.ts";
import { executeProfiles } from "../../packages/execution/framework.ts";
import { comparisonReport } from "../../packages/reporting/profiles.ts";
import {
  readRecording,
  recordedItems,
} from "../../packages/veracity/recordings.ts";
import {
  savedRP1d,
  strategies,
} from "../../packages/veracity/rp1d-comparison.ts";
import type { Tester } from "../../packages/execution/index.ts";
function archive(suite: Suite): Snapshot {
  const plan = planProfiles(
    {
      mode: "recorded",
      suite,
      testers: recorded[suite].testers,
      reviewers,
      targets: [],
    },
    recordedItems(suite),
  );
  return { id: "archive", started: "now", plan, events: [] };
}
it("replays every archived pairing, conserving shared calls and all historical scores", async () => {
  const tester: Tester = { tools: "none", assess: vi.fn() };
  const original = comparisonReport(
    await executeProfiles(archive("original"), {
      record: readRecording,
      tester,
    }),
  );
  expect(original.pairs).toHaveLength(25);
  expect(
    original.pairs
      .filter((p) => p.rp === "none")
      .map((p) => [p.correct, p.scored]),
  ).toEqual([
    [8, 8],
    [15, 19],
    [19, 19],
    [19, 19],
    [19, 19],
  ]);
  expect(original.totals.calls).toBe(114);
  const full = await executeProfiles(archive("all"), {
    record: readRecording,
    tester,
  });
  const r = comparisonReport(JSON.parse(JSON.stringify(full)));
  expect(r.dispatched).toBe(0);
  expect(tester.assess).not.toHaveBeenCalled();
  expect(r.totals.calls).toBe(122);
  expect(r.pairs[0]).toMatchObject({
    scoredViolations: 14,
    scoredCompliant: 25,
  });
  expect(r.pairs.find((p) => p.rp === "RP1d")!.disagreements).toBeGreaterThan(
    0,
  );
  expect(r.observations.filter((o) => o.stage === "full")).toHaveLength(40);
  const benchmark = savedRP1d();
  for (const [i, arm] of benchmark.arms.entries()) {
    const matched = arm.method === "TP1" || arm.method === "FactsFirst";
    const tp = recorded.original.testers[i];
    const pairs = (matched ? r : original).pairs.filter((p) => p.tp === tp);
    expect(pairs.map((p) => p.counts)).toEqual(
      strategies.map((k) => arm.counts[k]),
    );
  }
  expect(r.pairs.every((p) => !p.qualified && p.counts.disputed === 1)).toBe(
    true,
  );
  expect(r.pairs.every((p) => !p.missing)).toBe(true);
  expect(r.observations.every((o) => !("answer" in o))).toBe(true);
  full.events[0].grades.decision = "changed";
  expect(() => comparisonReport(full)).toThrow(/observation/);
  full.plan.items[0].input.policy = "changed";
  expect(() => comparisonReport(full)).toThrow(/plan/);
}, 30000);
it("rejects invalid matrices and keeps incomplete or broken recordings unqualified", async () => {
  const run = archive("fresh"),
    s = run.plan.selection;
  if (s.suite === "candidates") throw Error("Expected archive");
  expect(incompatible({ ...s, testers: ["TP2"] })).toBeTruthy();
  expect(incompatible({ ...s, mode: "live" })).toBeTruthy();
  expect(incompatible({ ...s, reviewers: ["RP1a", "RP1a"] })).toBeTruthy();
  expect(comparisonReport(run, true).pairs).toEqual([]);
  expect(comparisonReport(run).status).toBe("Interrupted");
  await executeProfiles(run, {
    record: () => {
      throw Error("Missing");
    },
  });
  const report = comparisonReport(run);
  expect(report.status).toBe("Partial");
  expect(report.pairs.every((p) => p.correct === 0 && !p.qualified)).toBe(true);
});
it("uses the same isolated requests in live mode, reuses extraction and exposes no answer key", async () => {
  const items = recordedItems("original").slice(0, 1);
  const cmd: Selection = {
    ...archive("original").plan.selection,
    mode: "live",
    suite: "approved",
    targets: [items[0].pin],
  };
  const requests: object[] = [];
  const send = async (input: object) => {
    requests.push(input);
    return { answer: {}, attempt: "one", model: "mock", queueMs: 0 };
  };
  const run = await executeProfiles(
    { plan: planProfiles(cmd, items), id: "mock", started: "now", events: [] },
    { tester: { tools: "none", extract: send, assess: send } },
  );
  expect(estimate(cmd, 1, 3)).toEqual({ min: 12, max: 42 });
  expect(
    requests.every(
      (x) =>
        !["pin", "reference", "expected", "check", "inputHash"].some(
          (k) => k in x,
        ),
    ),
  ).toBe(true);
  expect(Object.keys(requests.find((x) => "text" in x)!)).toEqual([
    "instructions",
    "text",
  ]);
  expect(requests.filter((x) => "extraction" in x)).toHaveLength(1);
  expect(
    requests.filter((x) => "establishedFacts" in x && !("verdict" in x)),
  ).toHaveLength(3);
  expect(run.events.filter((e) => e.stage === "extract")).toHaveLength(1);
  expect(comparisonReport(run).pairs.every((p) => !p.qualified)).toBe(true);
});
