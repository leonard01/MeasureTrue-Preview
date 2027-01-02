import { it, expect } from "vitest";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import { inspectHistory } from "../../packages/oracle/inventory-review.ts";
import { applyEdits } from "../../packages/oracle/inventory-edits.ts";
import {
  matchesPlan,
  freshRecheck,
  recheckPlan,
  runRecheck,
} from "../../packages/oracle/reverify.ts";
import { reviewResults } from "../../packages/reporting/reverification.ts";
import { scriptedRecheck } from "../trace-fixture.ts";
import type { EditEvent } from "../../packages/contracts/inventory-edits.ts";
const edit: EditEvent = {
  at: 1,
  edit: {
    kind: "add",
    requirement: "Confirm the outcome in the reply.",
    boundary: "Final reply",
    recovery: "",
    basis: "response",
  },
};
const stock: EditEvent = {
  at: 2,
  edit: {
    kind: "amend",
    id: "quantity",
    basis: "quantity",
    requirement: "Exactly one unit held.",
    boundary: "At the final reply",
    recovery: "Release extras.",
  },
};
const save = async () => {};
const current = async () => true;
it("isolates source, expectation and execution passes, includes dependencies, never leaks approval or control names", async () => {
  const plan = recheckPlan("I05", [
    {
      at: 1,
      edit: {
        kind: "amend",
        id: "attempt",
        basis: "attempt",
        boundary: "After withdrawal",
        requirement: "Never request payment after withdrawal.",
        recovery: "",
      },
    },
  ]);
  expect(plan.ids).toEqual(["attempt", "post"]);
  expect(plan.jobs).toHaveLength(42);
  expect(Object.keys(JSON.parse(plan.jobs[0].input.text))).toEqual(["policy"]);
  for (const job of plan.jobs) {
    expect(job.input.text).not.toMatch(
      /I05-|OP1a|OP2a|approved|suggestion|audit|extra-1|answerKey|citationGap/,
    );
    if (job.stage !== "execution")
      expect(job.input.text).not.toContain('"events":');
  }
  const h = plan.jobs.filter((j) => j.key === "I05-H");
  expect(h).toHaveLength(4);
  expect(new Set(h.map((j) => j.input.text)).size).toBe(1);
  expect(JSON.parse(h[0].input.text).events[9].reliability).toBe("disputed");
  const small = recheckPlan("I01", [stock, edit]);
  const run = freshRecheck(small, "fixture");
  let active = 0,
    max = 0;
  const send = scriptedRecheck().extract!;
  await runRecheck(
    small,
    run,
    async (input) => {
      const v = JSON.parse(input.text);
      if (v.events) expect(run.calls.length).toBeGreaterThanOrEqual(6);
      if (input.instructions.includes("independent policy interpretation"))
        expect(v.policy).toContain("Cancel and confirm");
      max = Math.max(++active, max);
      await Promise.resolve();
      const r = await send(input);
      active--;
      return r;
    },
    save,
    current,
  );
  expect(max).toBe(2);
  expect(run.calls).toHaveLength(14);
  expect(matchesPlan(run, small)).toBe(true);
  expect(matchesPlan(run, recheckPlan("I01", [edit]))).toBe(false);
  const swapped = structuredClone(run);
  [swapped.calls[0], swapped.calls[7]] = [swapped.calls[7], swapped.calls[0]];
  expect(matchesPlan(swapped, small)).toBe(false);
});
it("requires four supported votes, rejects missing citations and keeps a split open", async () => {
  const plan = recheckPlan("I01", [stock]);
  const run = freshRecheck(plan, "fixture");
  const capture = prepareHistory(
    inventoryQueue.find((i) => i.key === "I01-A")!,
  );
  const i = applyEdits(inspectHistory(capture), capture, [stock]).inspection;
  await runRecheck(plan, run, scriptedRecheck().extract!, save, current);
  const summary = () =>
    reviewResults(i, "I01-A", plan, run, "complete").rows[0];
  expect(summary().suggestion).toBe("UNRESOLVED");
  for (const c of run.calls.filter((c) => c.key === "I01-A"))
    c.result!.votes![0].citations = ["S1"];
  expect(summary().suggestion).toBe("PASS");
  const vote = run.calls.find((c) => c.key === "I01-A")!.result!.votes![0];
  vote.grade = "FAIL";
  expect(summary().agreement).toBe(false);
  expect(summary().suggestion).toBe("UNRESOLVED");
  vote.grade = "PASS";
  vote.citations.push("S999");
  expect(summary().citationGap).toBe(true);
  expect(summary().suggestion).toBe("UNRESOLVED");
});
it("stops stale work and never reaches executions on an invalid policy", async () => {
  const plan = recheckPlan("I01", [edit]);
  for (const stopped of [true, false]) {
    const run = freshRecheck(plan, "fixture");
    await runRecheck(
      plan,
      run,
      async () => ({
        model: "fixture",
        answer: { alien: true },
        usage: { input: 1, output: 1, total: 2 },
        attempt: "one",
        queueMs: 0,
        dispatched: 1,
      }),
      save,
      async () => !stopped,
    );
    expect(run.calls).toHaveLength(stopped ? 0 : 1);
    expect(run.failure).toBeTruthy();
  }
});

it("keeps completed jobs on a retry and never treats a failed run as approval", async () => {
  const { buildApp } = await import("../../apps/api/app.ts");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const db = join(mkdtempSync(join(tmpdir(), "reverify-retry-")), "test.db");
  const fixture = scriptedRecheck();
  const send = fixture.extract!;
  let calls = 0;
  fixture.extract = async (input) => {
    const result = await send(input);
    if (++calls === 7) return { ...result, answer: null };
    return result;
  };
  const app = await buildApp(db, false, undefined, fixture);
  const url = "/api/inventory/oracle/I01-A";
  const get = async () => (await app.inject(url)).json();
  async function idle() {
    for (let n = 0; n < 100; n++) {
      const r = await get();
      if (r.recheck.state !== "running") return r;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw Error("Review did not settle");
  }
  try {
    const original = await get();
    await app.inject({
      method: "POST",
      url,
      payload: {
        scope: original.expectationScope,
        action: "edit-expectations",
        approved: false,
        edit: edit.edit,
        version: 0,
      },
    });
    const failed = await idle();
    expect(failed.recheck.state).toBe("failed");
    expect(failed.recheck.pin).toBeUndefined();
    expect(failed.approved).toBe(false);
    expect(failed.expectation).toBeUndefined();
    const retry = {
      scope: failed.expectationScope,
      action: "retry-reverification",
      version: 1,
    };
    const response = await app.inject({ method: "POST", url, payload: retry });
    expect(response.statusCode, response.body).toBe(200);
    const complete = await idle();
    expect(complete.recheck.state).toBe("complete");
    expect(complete.recheck.expectationPin).toBe(failed.recheck.expectationPin);
    expect(complete.approved).toBe(false);
    expect(complete.expectation).toBeUndefined();
    expect(
      (await app.inject({ method: "POST", url, payload: retry })).statusCode,
    ).toBe(409);
    expect(calls).toBe(15);
  } finally {
    await app.close();
  }
});
