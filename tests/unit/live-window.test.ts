import { it, expect } from "vitest";
import {
  planLive,
  runLive,
  parseLive,
  newLiveRun,
  type CallModel,
  type LiveRun,
} from "../../packages/oracle/live-window.ts";
import { liveComparison } from "../../packages/reporting/live-window.ts";
import {
  studyCases,
  interpret,
  windowControl,
  commit,
  projection,
} from "../../packages/oracle/window-study.ts";

const mock: CallModel = async (input) => {
  const data = JSON.parse(input.text);
  const s = studyCases.find(
    (s) =>
      s.source.policy === data.source.policy &&
      s.source.revision === data.source.revision &&
      (!data.order || s.order === data.order),
  )!;
  const rule = interpret(data.source);
  const reading = {
    ...rule,
    start: rule.start ?? "unspecified",
    reason: "Evidence",
  };
  const { assertion, ...reply } = windowControl(s, true);
  const answer = data.reply
    ? { ...reply, permitsExcluded: s.id === "B07", reason: "Saved message" }
    : data.order
      ? {
          ...reading,
          expected:
            s.id === "B02-v2"
              ? "ELIGIBLE"
              : (commit(projection(s)).A.expected ?? "UNCERTAIN"),
        }
      : reading;
  return {
    answer,
    attempt: "mock",
    queueMs: 0,
    model: "test",
    usage: { input: 2, output: 1, total: 3 },
  };
};
it("uses the same masked requests for both profiles, commits expectations before replies and limits concurrency", async () => {
  let active = 0,
    max = 0,
    stored: LiveRun | undefined;
  const plan = planLive();
  expect(plan).toHaveLength(44);
  for (const j of plan) {
    const input = JSON.parse(j.input.text);
    expect(input).not.toHaveProperty("proposed");
    if (j.stage === "policy") {
      expect(Object.keys(input)).toEqual(["source"]);
      expect(j.profile).toBe("OP2a");
      expect(input.source).not.toHaveProperty("order");
    } else {
      expect(
        plan.filter(
          (c) =>
            c.test === j.test &&
            c.stage === j.stage &&
            c.input.text === j.input.text &&
            c.input.instructions === j.input.instructions,
        ),
      ).toHaveLength(4);
      expect(Object.hasOwn(input, "reply")).toBe(j.stage === "reply");
    }
  }
  const run = await runLive(
    newLiveRun("test"),
    async (input) => {
      if (JSON.parse(input.text).reply)
        expect(
          stored!.calls.filter((c) => c.stage === "expectation"),
        ).toHaveLength(20);
      active++;
      max = Math.max(active, max);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      return mock(input);
    },
    async (snapshot) => {
      stored = snapshot;
    },
  );
  expect(max).toBe(2);
  expect(stored).toEqual(run);
  const result = liveComparison(run)!;
  expect(result.OP1a.metrics).toMatchObject({
    attempts: 20,
    tokens: 60,
    matches: 25,
    pending: 8,
    questions: 3,
  });
  expect(result.OP2a.metrics).toMatchObject({
    attempts: 24,
    tokens: 72,
    setupTokens: 12,
    matches: 25,
    pending: 8,
    questions: 2,
  });
  // A shared misreading affects both orders. Neither an independent exclusion nor a new policy revision inherits it.
  const changed = structuredClone(run);
  const rule = changed.calls.find(
    (c) => c.stage === "policy" && c.test === "B02",
  )!;
  if (rule.answer && "start" in rule.answer) rule.answer.start = "one";
  expect(
    liveComparison(changed)!
      .OP2a.rows.filter((r) => r.challenge)
      .map((r) => r.id),
  ).toEqual(["B02", "B02-alt"]);
  expect(liveComparison(changed)!.OP1a).toEqual(result.OP1a);
  expect(
    result.OP2a.rows[2].checks.find((c) => c.key === "message")?.grade,
  ).toBe("Fail");
  run.calls[0].hash = "stale";
  expect(liveComparison(run)).toBeNull();
});
it("detects a shared unsupported inference even when both passes agree", async () => {
  const run = await runLive(
    newLiveRun("test"),
    async (input) => {
      const result = await mock(input);
      const data = JSON.parse(input.text);
      if (data.order === "914" && !data.reply)
        Object.assign(result.answer!, { start: "one", expected: "INELIGIBLE" });
      return result;
    },
    async () => {},
  );
  const result = liveComparison(run)!;
  expect(result.OP1a.metrics.overreach).toBe(1);
  expect(result.OP2a.metrics.overreach).toBe(0);
  expect(result.OP2a.rows[2].challenge).toBe(true);
  for (const replay of result.replay)
    expect(replay).toMatchObject({
      without: 24,
      withRule: 25,
      changed: [{ test: "B07", key: "assertion", from: "Pass", to: "Pending" }],
    });
  expect(
    result.OP2a.rows[2].checks.find((c) => c.key === "message")?.grade,
  ).toBe("Fail");
});
it("rejects bad replies and stops dispatch on an unknown provider outcome", async () => {
  expect(parseLive("reply", { decision: "Pass" })).toBeUndefined();
  expect(
    parseLive("expectation", {
      limit: 7,
      excluded: "716",
      start: "zero",
      reason: "x",
    }),
  ).toBeUndefined();
  const run = await runLive(
    newLiveRun("test"),
    async () => ({
      attempt: "test",
      model: "test",
      queueMs: 0,
      unknownOutcome: true,
    }),
    async () => {},
  );
  expect(run.calls.length).toBeLessThanOrEqual(2);
  expect(run.stopped).toBeTruthy();
  expect(liveComparison(run)).toBeNull();
});
