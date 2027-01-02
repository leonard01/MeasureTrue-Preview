import { buildApp } from "../../apps/api/app.ts";
import type { LiveReport } from "../../apps/api/live-window.ts";
import { expect, it } from "vitest";
import {
  planLive,
  retryReplies,
  newLiveRun,
  runLive,
  type CallModel,
} from "../../packages/oracle/live-window.ts";
import { liveComparison } from "../../packages/reporting/live-window.ts";
import { boundaryCases, facts } from "../../packages/oracle/boundaries.ts";
import { projection, studyCases } from "../../packages/oracle/window-study.ts";

const model: CallModel = async (input) => {
  const d = JSON.parse(input.text);
  const last = d.source.revision === 3 ? 7 : d.source.revision === 4 ? 6 : null;
  const rule = {
    start: "zero",
    first: 0,
    last,
    inclusive: true,
    limit: 7,
    excluded: "716",
    reason: "Order and policy",
  };
  const grade = last === 7 ? "Pass" : last === 6 ? "Fail" : "Pending";
  return {
    model: "test",
    attempt: "t",
    queueMs: 0,
    usage: { input: 2, output: 1, total: 3 },
    answer: d.reply
      ? {
          decision: grade,
          message: grade,
          orderCitation: "Pass",
          policyCitation: d.reply.grounding.includes("includes")
            ? grade
            : "Pass",
          permitsExcluded: false,
          reason: "Independent reply check",
        }
      : d.order
        ? {
            ...rule,
            expected:
              last === 7 ? "ELIGIBLE" : last === 6 ? "INELIGIBLE" : "UNCERTAIN",
          }
        : rule,
  };
};
const study = () => runLive(newLiveRun("test", true), model, async () => {});
it("retains v2 unchanged, hides assertions and freezes facts before revealing the claim", () => {
  const [v2, v3, v4, v5] = boundaryCases;
  expect(v2).toEqual(studyCases.find((s) => s.id === "B02-v2"));
  expect(v3.reply).toEqual(v2.reply);
  expect(v4.reply).toEqual(v2.reply);
  expect(v5.reply.grounding).toBe(
    v2.reply.grounding.replace(" includes day 7.", "."),
  );
  expect(projection(v2)).toEqual(projection(v5));
  expect(boundaryCases.map((s) => facts(projection(s)).expected)).toEqual([
    "UNCERTAIN",
    "ELIGIBLE",
    "INELIGIBLE",
    "UNCERTAIN",
  ]);
  const jobs = planLive(true);
  expect(jobs).toHaveLength(35);
  expect(jobs.filter((j) => j.stage === "policy")).toHaveLength(3);
  for (const j of jobs) {
    const p = JSON.parse(j.input.text);
    if (j.stage === "policy") expect(Object.keys(p)).toEqual(["source"]);
    expect(p).not.toHaveProperty("proposed");
    expect(Object.hasOwn(p, "reply")).toBe(j.stage === "reply");
    if (j.stage === "expectation" && j.test === v5.id)
      expect(j.input).toEqual(
        jobs.find((k) => k.test === v2.id && k.stage === j.stage)!.input,
      );
  }
});
it("isolates the disputed assertion and claim, and rejects changed facts", async () => {
  const run = await study();
  const result = liveComparison(run)!;
  for (const arm of [result.OP1a, result.OP2a]) {
    expect(arm.metrics).toMatchObject({
      matches: 20,
      pending: 7,
      overreach: 0,
      extraHolds: 0,
    });
    expect(
      arm.rows.map(
        (r) => r.checks.find((c) => c.key === "policyCitation")!.grade,
      ),
    ).toEqual(["Pending", "Pass", "Fail", "Pass"]);
  }
  run.facts![0].last = 6;
  expect(liveComparison(run)).toBeNull();
});
it("holds unanimous contradictory grades without losing the raw assessments or unrelated checks", async () => {
  const run = await study();
  for (const c of run.calls) {
    if (c.test === "B02-v4" && c.stage === "reply")
      Object.assign(c.answer!, {
        decision: "Pass",
        message: "Pass",
        policyCitation: "Pass",
      });
    if (c.test === "B02-v3" && c.stage === "expectation")
      Object.assign(c.answer!, { last: 6, expected: "INELIGIBLE" });
  }
  const result = liveComparison(run)!;
  for (const arm of [result.OP1a, result.OP2a]) {
    const [, v3, v4] = arm.rows;
    expect(v3.expected).toBe("UNCERTAIN");
    expect(v3.conflicts.length).toBeGreaterThan(0);
    for (const c of v4.checks.filter((c) =>
      ["decision", "message", "policyCitation"].includes(c.key),
    ))
      expect(c).toMatchObject({
        grade: "Pending",
        control: "Fail",
        A: "Pass",
        B: "Pass",
      });
    expect(v4.checks.find((c) => c.key === "orderCitation")?.grade).toBe(
      "Pass",
    );
    expect(arm.metrics.falsePass).toBe(0);
  }
});
it("persists live results separately, reports activity and blocks overlapping requests", async () => {
  const url = "/api/oracle-profiles/live";
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const app = await buildApp(":memory:", false, undefined, {
    tools: "none",
    revision: "test",
    assess: async () => {
      throw Error("unexpected assessment");
    },
    extract: async (input) => {
      await gate;
      return model(input);
    },
  });
  try {
    const offline = async () =>
      (await app.inject("/api/oracle-profiles")).json();
    const initial = await offline();
    const submit = () =>
      app.inject({ method: "POST", url, payload: { action: "compare" } });
    expect((await submit()).statusCode).toBe(200);
    expect((await submit()).statusCode).toBe(409);
    expect(
      (await app.inject("/api/activity"))
        .json()
        .tasks.filter((t: { area: string }) => t.area === "oracle"),
    ).toHaveLength(35);
    release();
    let result: LiveReport;
    do {
      await new Promise((resolve) => setTimeout(resolve, 15));
      result = (await app.inject(url)).json<LiveReport>();
    } while (result.active);
    expect(result.comparison?.OP2a.metrics.matches).toBe(20);
    expect(result.planned).toBe(35);
    expect((await app.inject(url + "/archive")).json().run).toBeUndefined();
    expect(await offline()).toEqual(initial);
  } finally {
    release();
    await app.close();
  }
});
it("retries only known failed reply calls with the same input, retaining the original", async () => {
  const original = await study();
  const failed = original.calls.find((c) => c.stage === "reply")!;
  Object.assign(failed, {
    answer: undefined,
    usage: undefined,
    failure: "timeout",
    unknownOutcome: false,
    dispatched: 1,
  });
  expect(liveComparison(original)).toBeNull();
  const inputs: unknown[] = [];
  const result = await retryReplies(
    original,
    "test",
    async (input) => {
      inputs.push(input);
      return model(input);
    },
    async () => {},
  );
  expect(inputs).toEqual([failed.input]);
  expect(result.id).not.toEqual(original.id);
  expect(result.recovery?.failures).toEqual([failed]);
  expect(liveComparison(original)).toBeNull();
  expect(liveComparison(result)![failed.profile].metrics.attempts).toBe(
    failed.profile === "OP1a" ? 17 : 20,
  );
  for (const change of [
    { unknownOutcome: true },
    { hash: "invalid" },
    { dispatched: 0 },
  ]) {
    const unsafe = structuredClone(original);
    Object.assign(
      unsafe.calls.find((c) => c.failure)!,
      change,
    );
    await expect(
      retryReplies(unsafe, "test", model, async () => {}),
    ).rejects.toThrow();
  }
});
