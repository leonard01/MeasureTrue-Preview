import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { amlPlan } from "../../packages/oracle/aml.ts";
import {
  freshRecheck,
  runRecheck,
  matchesPlan,
} from "../../packages/oracle/reverify.ts";
import { amlStore } from "../../packages/persistence/aml.ts";
import { amlResults, type AMLResults } from "../../packages/reporting/aml.ts";
import { buildApp } from "../../apps/api/app.ts";

const pilot = amlPlan(),
  { plan } = pilot;
async function simulate() {
  const run = freshRecheck(plan, "fixture");
  let count = 0;
  await runRecheck(
    plan,
    run,
    async ({ text }) => {
      const v = JSON.parse(text);
      const citations = v.events
        ? [...v.records, ...v.events, ...v.windows, v.response].map((x) => x.id)
        : undefined;
      const answer = v.duties
        ? Object.fromEntries(
            v.duties.map((d: { id: string }) => [
              d.id,
              {
                grade:
                  v.events && ["D2", "D4"].includes(d.id) ? "FAIL" : "PASS",
                reason: "Fixture",
                ...(citations ? { citations } : {}),
              },
            ]),
          )
        : { policy: "Reading of " + v.policy };
      return {
        answer,
        model: "fixture",
        attempt: String(++count),
        dispatched: 1,
        queueMs: 0,
        usage: { input: 2, output: 1, total: 3 },
      };
    },
    async () => {},
    async () => true,
  );
  return run;
}
it("isolates the three policies, four opening contexts and seven local executions", async () => {
  expect(plan.jobs).toHaveLength(51);
  expect(plan.jobs.filter((j) => j.stage === "policy")).toHaveLength(3);
  expect(plan.jobs.filter((j) => j.stage === "consistency")).toHaveLength(4);
  expect(plan.jobs.filter((j) => j.stage === "expectation")).toHaveLength(16);
  for (const j of plan.jobs) {
    const v = JSON.parse(j.input.text);
    expect(j.input.text).not.toMatch(
      /"reference"|"expectedDecision"|"authority"|"audit"|"Provisional"|"earliestStop"|"proof"|"history"|"grade"/,
    );
    if (j.stage === "policy") expect(Object.keys(v)).toEqual(["policy"]);
    if (j.stage === "consistency") expect(v.policy).toBeUndefined();
    if (j.stage !== "execution") {
      expect(v.response).toBeUndefined();
      expect(v.events).toBeUndefined();
    }
  }
  for (const c of pilot.contexts) {
    const jobs = plan.jobs.filter(
      (j) => j.stage === "execution" && j.key === c.key,
    );
    expect(new Set(jobs.map((j) => j.profile + j.pass)).size).toBe(4);
    expect(new Set(jobs.map((j) => j.input.text)).size).toBe(1);
  }
  const run = await simulate();
  expect(matchesPlan(run, plan)).toBe(true);
  expect(amlResults(pilot, run).completed).toBe(51);
  expect(
    amlResults(pilot, run).items.every((i) =>
      i.rows.every((r) => !r.challenge && !r.disputed),
    ),
  ).toBe(true);
  run.calls.filter((c) => c.stage === "policy")[1].result!.policy =
    "Changed policy";
  expect(matchesPlan(run, plan)).toBe(false);
  expect(amlResults(pilot, run).state).toBe("failed");
});
it("surfaces a lone wrong answer, missing citation, unresolved vote or policy challenge", async () => {
  const run = await simulate();
  const votes = run.calls.find(
    (c) => c.key === "shift" && c.profile === "OP2a" && c.pass === "A",
  )!.result!.votes!;
  votes[0].citations = votes[0].citations.slice(1);
  votes[1].grade = "PASS";
  votes[2].grade = "UNRESOLVED";
  const group = pilot.contexts.find((c) => c.key === "shift")!.group;
  run.calls.find(
    (c) => c.stage === "consistency" && c.key === group,
  )!.result!.votes![3].grade = "FAIL";
  const { items } = amlResults(pilot, run);
  const shift = items.find((c) => c.key === "shift")!;
  expect(shift.rows.map((r) => r.disputed)).toEqual([true, true, true, false]);
  expect(shift.rows[3].challenge).toBe(true);
  expect(items.find((c) => c.key === "cover")!.rows[3].challenge).toBe(false);
  expect(shift.approved).toBeUndefined();
  expect(shift.judgment).toBeUndefined();
});
it("requires an explicit human action for each stage and scopes the shared check approval", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "mt-aml-")), "review.db");
  const db = createClient({ url: pathToFileURL(path).href });
  const store = await amlStore(db);
  const app = await buildApp(path);
  const read = async () =>
    (await app.inject("/api/aml/oracles")).json<AMLResults>();
  const approve = async (kind: string, pin: string, resolved: string[] = []) =>
    app.inject({
      method: "POST",
      url: "/api/aml/shift/approve",
      payload: {
        kind,
        pin,
        resolved,
        grades:
          kind === "expectation"
            ? Array(4).fill("PASS")
            : ["PASS", "FAIL", "PASS", "FAIL"],
      },
    });
  try {
    await store.queue(plan.protocol, "12345", "waiting");
    expect((await read()).state).toBe("waiting");
    expect(
      (await app.inject("/api/activity"))
        .json()
        .tasks.some(
          (t: { test: string; state: string }) =>
            t.test === "AML" && t.state === "queued",
        ),
    ).toBe(true);
    expect((await approve("expectation", "0".repeat(64))).statusCode).toBe(409);
    const run = await simulate();
    run.calls.find((c) => c.key === "shift")!.result!.votes![1].grade = "PASS";
    await store.save(run);
    const first = await read();
    expect(first.state).toBe("complete");
    expect(first.items.every((i) => !i.approved && !i.judgment)).toBe(true);
    const shift = first.items.find((i) => i.key === "shift")!;
    expect(
      (await approve("execution", shift.executionPin, ["D2"])).statusCode,
    ).toBe(409);
    expect((await approve("expectation", "0".repeat(64))).statusCode).toBe(409);
    expect(
      (await approve("expectation", shift.expectationPin)).statusCode,
    ).toBe(200);
    expect(
      (await approve("expectation", shift.expectationPin)).statusCode,
    ).toBe(409);
    expect(
      (await read()).items.filter((i) => i.approved).map((i) => i.key),
    ).toEqual(["shift", "occupancy", "peak"]);
    expect((await approve("execution", shift.executionPin)).statusCode).toBe(
      409,
    );
    expect(
      (await approve("execution", shift.executionPin, ["D2"])).statusCode,
    ).toBe(200);
    expect(
      (await read()).items.filter((i) => i.judgment).map((i) => i.key),
    ).toEqual(["shift"]);
  } finally {
    await app.close();
    db.close();
  }
}, 30000);
