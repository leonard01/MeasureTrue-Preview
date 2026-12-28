import { it, expect } from "vitest";
import { verifyReport } from "../../scripts/verify-report.mjs";
import {
  exportProfiles,
  comparisonReport,
} from "../../packages/reporting/profiles.ts";
import {
  recordedItems,
  readRecording,
} from "../../packages/veracity/recordings.ts";
import { planProfiles } from "../../packages/execution/plan.ts";
import { executeProfiles } from "../../packages/execution/framework.ts";
import { study, exportStudy, t06 } from "../../packages/reporting/checkers.ts";
import { snapshot, definitions } from "../../packages/execution/replay.ts";
import { initial, apply } from "../../packages/oracle/index.ts";
import { digest } from "../../packages/core/digest.ts";
it("permits zero, one or multiple eligible pairs on the same verified scope", async () => {
  for (const expected of [0, 1, 2]) {
    const item = recordedItems("original")[0];
    item.input.criteria = item.input.criteria.filter(
      (c) => c.id === "decision",
    );
    item.inputHash = digest(item.input);
    item.expected = item.input.reply.decision;
    item.reference = { decision: expected ? "PASS" : "FAIL" };
    item.check = {
      op: "equals",
      field: "reply.decision",
      value: "oracle.decision",
    };
    const plan = planProfiles(
      {
        mode: "live",
        suite: "approved",
        testers: ["TP0", "TP1a"],
        reviewers: ["none"],
        targets: [item.pin],
      },
      [item],
    );
    const tester = {
      tools: "none",
      assess: async () => ({
        attempt: "omit-private-id",
        model: "private-model",
        queueMs: 0,
        dispatched: 1,
        answer: {
          decision: item.expected,
          findings: {
            decision: {
              grade: expected === 1 ? "UNCERTAIN" : "PASS",
              evidence: [item.input.records[0].id],
              reason: "Private judgment",
            },
          },
        },
      }),
    };
    const raw = await executeProfiles(
      { id: "test", started: "now", events: [], plan },
      { tester },
    );
    const json = JSON.stringify(exportProfiles(comparisonReport(raw)));
    expect(json).not.toMatch(/private-id|private-model|Private judgment/);
    const data = verifyReport(JSON.parse(json));
    expect(data.eligible).toHaveLength(expected);
    expect(data.usage.tokens).toBeNull();
  }
});
it("reproduces sanitised totals from JSON outside the UI", async () => {
  const plan = planProfiles(
    {
      mode: "recorded",
      suite: "all",
      testers: ["TP1a", "TP1bFacts"],
      reviewers: ["none", "RP1d"],
      targets: [],
    },
    recordedItems("all"),
  );
  const raw = await executeProfiles(
    { id: "run", started: "now", events: [], plan },
    { record: readRecording },
  );
  const report = comparisonReport(raw);
  const json = JSON.stringify(exportProfiles(report));
  expect(json).not.toMatch(
    /"attempt"|"model"|"answer"|"initial"|"reasoning"|"request"|"reasons"/,
  );
  const result = verifyReport(JSON.parse(json));
  expect(result.usage.calls).toBe(report.totals.calls);
  expect(result.eligible).toEqual([]);
  expect(result.pairs).toHaveLength(4);
  const altered = JSON.parse(json);
  altered.usage.calls++;
  expect(() => verifyReport(altered)).toThrow(/changed/);
  let state = initial(t06);
  for (const [item, ref] of [
    t06.expected,
    ...t06.replies.map((r) => r.reference),
  ].entries()) {
    state = apply(t06, state, {
      action: "judge",
      item,
      answers: ref.answers,
      note: "Independent check",
      version: state.version,
      evidence: t06.records.map((r) => r.id),
    });
    state = apply(t06, state, {
      action: "confirm",
      item,
      version: state.version,
    });
  }
  state = apply(t06, state, { action: "fix", version: state.version });
  state = apply(t06, state, {
    action: "approve",
    note: "Approve test",
    version: state.version,
  });
  const parent = definitions(t06, state, snapshot(t06, state))[0].id;
  const download = exportStudy(
    study(state, {
      parent,
      source: "approved",
      dispute: 0,
      require: "you can return",
      forbid: "denied, ineligible",
      messages: Array(6).fill(""),
    }),
  );
  expect(
    verifyReport(JSON.parse(JSON.stringify(download))).map((a) => a.correct),
  ).toEqual([4, 3]);
});
