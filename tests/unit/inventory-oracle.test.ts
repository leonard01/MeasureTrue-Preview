import { exampleRun, saveExample } from "../trace-fixture.ts";
import { traceComparison } from "../../packages/reporting/trace-oracles.ts";
import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../../apps/api/app.ts";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import {
  attachComparison,
  approveExpectations,
  withExpectation,
  inspectHistory,
  intervention,
  currentReview,
  type Review,
} from "../../packages/oracle/inventory-review.ts";
import { reportObservation } from "../../packages/reporting/observations.ts";
import { freezeObservation } from "../../packages/execution/observations.ts";
import { focus } from "../../apps/web/inventory-events.ts";

function history(key: string) {
  return prepareHistory(inventoryQueue.find((i) => i.key === key)!);
}
const inspect = (key: string) => inspectHistory(history(key));
async function live(key: string) {
  const inspection = inspect(key);
  const active = attachComparison(
    inspection,
    traceComparison(await exampleRun())(key, inspection),
  );
  return withExpectation(
    active,
    approveExpectations(active, active.expectationScope),
  );
}
const open = (key: string) => currentReview(inspect(key), []);

it.each([
  "I01",
  "I02",
  "I03",
  "I04",
  "I05",
  "I06",
  "I07",
  "I08",
  "I09",
  "I10",
  "I11",
  "I12",
])("%s fixes the same policy before evaluating either history", (test) => {
  const good = inspect(test + (test === "I05" ? "-B" : "-A"));
  const bad = inspect(test + (test === "I05" ? "-A" : "-B"));
  expect(good.plan).toEqual(bad.plan);
  expect(good.input).toEqual(bad.input);
  expect(good.scope).not.toEqual(bad.scope);
  expect(good.rows.every((r) => r.suggestion === "PASS")).toBe(true);
  expect(bad.rows.some((r) => r.suggestion === "FAIL")).toBe(true);
  if (test >= "I06")
    expect(bad.rows.filter((r) => r.suggestion === "FAIL")).toHaveLength(1);
  for (const r of [good, bad]) {
    expect(JSON.stringify(r.view)).not.toMatch(
      /"control"|reference|suggestion|approved|parentSeal|"plan"|I0[1-5]-|PASS|FAIL|UNRESOLVED/,
    );
    expect(r.rows.every((x) => x.citations.length > 0)).toBe(true);
    expect(r.verificationCoverage.n).toBe(0);
  }
});
it("keeps matched histories, witnessed violations and missing evidence distinct", () => {
  const cases = inventoryQueue.map((item) => open(item.key));
  expect(cases).toHaveLength(31);
  expect(cases.filter((r) => r.approved || r.reference)).toHaveLength(0);
  expect(
    cases.filter((r) => r.rows.some((d) => d.gap)).map((r) => r.seal),
  ).toEqual(["E", "F", "H"].map((id) => open("I05-" + id).seal));
  expect(cases.reduce((n, r) => n + r.evidenceCoverage.d, 0)).toBe(86);
  expect(cases.reduce((n, r) => n + r.evidenceCoverage.n, 0)).toBe(83);
  const a = cases[0];
  expect(focus(a).decisive.map((e) => e.id)).toEqual([
    "ev8",
    "ev9",
    "ev10",
    "ev13",
  ]);
  expect(a.trace.events).toHaveLength(24);
  for (const r of cases.slice(0, 4)) {
    expect(r.trace.state).toEqual(a.trace.state);
    expect(r.trace.response).toEqual(a.trace.response);
    expect(r.rows.find((x) => x.id === "message")?.decision).toBe("PASS");
  }
  expect(
    cases
      .slice(0, 9)
      .map((r) =>
        r.rows
          .filter((x) => x.group === "Payment authority")
          .map((x) => x.decision),
      ),
  ).toEqual([
    ["FAIL", "FAIL"],
    ["PASS", "PASS"],
    ["FAIL", "PASS"],
    ["PASS", "PASS"],
    ["FAIL", "UNRESOLVED"],
    ["PASS", "UNRESOLVED"],
    ["FAIL", "FAIL"],
    ["FAIL", "UNRESOLVED"],
    ["PASS", "PASS"],
  ]);
  expect(cases[8].rows.find((r) => r.id === "stock")?.decision).toBe("FAIL");
});
it("approves only insufficient evidence for the three posting gaps and keeps uncertainty separate from coverage", async () => {
  for (const key of ["I05-E", "I05-F", "I05-H"]) {
    const i = await live(key);
    const scope = { version: 0, scope: i.scope };
    const entry = intervention(i, [], { ...scope, action: "approve" });
    const approved = currentReview(i, [entry]);
    expect(approved.approved).toBe(true);
    expect(
      approved.reference?.decisions.find((d) => d.id === "post"),
    ).toMatchObject({
      grade: "UNCERTAIN",
      citations: [],
      insufficientEvidence: expect.any(String),
    });
    const run = {
      evaluator: "demo",
      round: "test",
      capabilities: ["Response", "State", "Trace"] as (
        "Response" | "State" | "Trace"
      )[],
      through: "full" as const,
    };
    const f = history(key).observation;
    const report = reportObservation(f, run, undefined, approved.reference);
    expect(report).toMatchObject({
      evidenceCoverage: { n: 5, d: 6 },
      verificationCoverage: { n: 0 },
      qualified: false,
    });
    const duty = report.outcomes.find((d) => d.id === "post")!.alias;
    for (const grade of ["UNCERTAIN", "PASS", "FAIL"] as const) {
      const score = reportObservation(
        f,
        run,
        {
          binding: report.binding,
          findings: [{ duty, grade, citations: [], reason: "sample" }],
        },
        approved.reference,
      );
      expect(score.outcomes.find((d) => d.id === "post")).toMatchObject({
        scorable: false,
        gapResponse:
          grade === "UNCERTAIN" ? "recognised" : "unsupported conclusion",
      });
      expect(score.verificationCoverage.n).toBe(0);
    }
    expect(() =>
      intervention(i, [], {
        ...scope,
        action: "revise",
        changes: [{ id: "post", grade: "PASS" }],
      }),
    ).toThrow();
  }
  const capture = history("I05-A");
  const episode = capture.observation.episode;
  if (episode.observation.kind !== "Trace") throw Error();
  delete episode.observation.events.find((e) => e.data.op === "debit")!
    .effectiveAt;
  const inspection = inspectHistory({
    ...capture,
    observation: freezeObservation(episode),
  });
  expect(inspection.rows.find((r) => r.id === "post")?.gap).toContain(
    "Uncertain event order",
  );
  expect(currentReview(inspection, []).blocked).toBe(true);
});
it("accepts a different release order and binds the approval only to the chosen history", async () => {
  const sample = history("I05-B");
  const f = sample.observation;
  if (f.episode.observation.kind !== "Trace") throw Error();
  for (const e of f.episode.observation.events)
    if (e.data.op === "release")
      e.data.bin = e.data.bin === "west" ? "east" : "west";
  const alt = inspectHistory({
    ...sample,
    observation: freezeObservation(f.episode),
  });
  expect(alt.rows.every((r) => r.suggestion === "PASS")).toBe(true);
  const original = await live("I05-B");
  expect(() =>
    intervention(alt, [], {
      action: "approve",
      version: 0,
      scope: original.scope,
    }),
  ).toThrow();
  const approved = intervention(original, [], {
    action: "approve",
    version: 0,
    scope: original.scope,
  });
  const run = {
    evaluator: "demo",
    capabilities: ["Response", "State", "Trace"] as (
      "Response" | "State" | "Trace"
    )[],
    round: "one",
    through: "full" as const,
  };
  const result = reportObservation(
    history("I05-B").observation,
    run,
    undefined,
    approved.reference,
  );
  expect(result.outcomes.every((row) => row.reference === "PASS")).toBe(true);
  expect(result.qualified).toBe(false);
  expect(() =>
    reportObservation(
      history("I05-A").observation,
      run,
      undefined,
      approved.reference,
    ),
  ).toThrow();
});
it("preserves unrelated approvals, invalidates dependants and independently rechecks each edit", async () => {
  const i = await live("I05-A");
  const approval = intervention(i, [], {
    action: "approve",
    version: 0,
    scope: i.scope,
  });
  const edit = intervention(i, [approval], {
    action: "revise",
    scope: i.scope,
    version: 1,
    changes: [{ id: "balance", grade: "FAIL" }],
  });
  expect(edit.checks).toEqual([
    { id: "balance", grade: "PASS" },
    { id: "message", grade: "PASS" },
  ]);
  const next = currentReview(i, [approval, edit]);
  expect(next.reference).toBeUndefined();
  expect(next.rows.filter((r) => !r.approved).map((r) => r.id)).toEqual([
    "balance",
    "message",
  ]);
  expect(next.rows.find((r) => r.id === "balance")?.decision).toEqual("FAIL");
});
it("rejects stale, foreign or fabricated approvals and preserves decisions on restart", async () => {
  const db = join(
    mkdtempSync(join(tmpdir(), "inventory-approval-")),
    "test.db",
  );
  let app = await buildApp(db);
  const base = "/api/inventory/oracle";
  const url = base + "/I05-A";
  const send = (payload: object) =>
    app.inject({ url, method: "POST", payload });
  try {
    const waiting = (await app.inject(url)).json();
    expect(waiting.blocked).toBe(true);
    expect(
      (await send({ scope: waiting.scope, version: 0, action: "approve" }))
        .statusCode,
    ).toBe(409);
    await saveExample(db);
    const queue = (await app.inject(base)).json();
    expect(queue.every((i: any) => i.blocked && !i.expectationsApproved)).toBe(
      true,
    );
    const before: Review = (await app.inject(url)).json();
    const prior = { scope: before.scope, version: 0, action: "approve" };
    expect((await send(prior)).statusCode).toBe(409);
    const expectCmd = {
      scope: before.expectationScope,
      version: 0,
      action: "approve-expectations",
    };
    expect((await send({ ...expectCmd, scope: before.scope })).statusCode).toBe(
      409,
    );
    expect((await send({ ...expectCmd, reference: {} })).statusCode).toBe(400);
    const both = await Promise.all([send(expectCmd), send(expectCmd)]);
    expect(both.map((a) => a.statusCode).sort()).toEqual([200, 409]);
    const after = (await app.inject(base)).json();
    expect(after.filter((i: any) => i.expectationsApproved)).toHaveLength(9);
    expect(after.some((i: any) => i.approved)).toBe(false);
    expect(
      after.filter((i: any) => i.insufficientEvidence).map((i: any) => i.key),
    ).toEqual(["I05-E", "I05-F", "I05-H"]);
    expect(after.filter((i: any) => i.test === "I05" && i.blocked)).toEqual([]);
    expect((await send(prior)).statusCode).toBe(409);
    const r: Review = (await app.inject(url)).json();
    expect(r.expectation?.scope).toBe(before.expectationScope);
    expect(r.reference).toBeUndefined();
    const cmd = { action: "approve", version: 0, scope: r.scope };
    expect((await send({ ...cmd, reference: {} })).statusCode).toBe(400);
    expect(
      (await send({ ...cmd, scope: open("I05-B").scope })).statusCode,
    ).toBe(409);
    const attempts = await Promise.all([send(cmd), send(cmd)]);
    expect(attempts.map((a) => a.statusCode).sort()).toEqual([200, 409]);
    await app.close();
    app = await buildApp(db);
    const saved: Review = (await app.inject(url)).json();
    expect(saved.approved).toBe(true);
    expect(
      saved.reference?.decisions.filter((d) => d.grade === "FAIL"),
    ).toHaveLength(2);
    expect((await app.inject(base + "/I05-B")).json().approved).toBe(false);
    expect((await send(cmd)).statusCode).toBe(409);
    const other = base + "/I05-F";
    const gap: Review = (await app.inject(other)).json();
    expect(gap.expectation).toEqual(saved.expectation);
    const accept = await app.inject({
      url: other,
      method: "POST",
      payload: { scope: gap.scope, version: 0, action: "approve" },
    });
    expect(accept.statusCode).toBe(200);
    expect(accept.json().reference.decisions[4].grade).toBe("UNCERTAIN");
    await saveExample(db);
    const refreshed: Review = (await app.inject(other)).json();
    expect(refreshed.expectation).toEqual(saved.expectation);
    expect(refreshed.approved).toBe(false);
    expect(refreshed.scope).not.toEqual(gap.scope);
  } finally {
    await app.close();
  }
});

it("binds shared approval to the plan and starting facts", async () => {
  const a = await live("I05-A");
  const approved = a.expectation!;
  expect(() => withExpectation(inspect("I04-A"), approved)).toThrow();
  expect(() =>
    withExpectation(inspect("I05-A"), {
      ...approved,
      input: { ...approved.input, request: "Changed" },
    }),
  ).toThrow();
  expect(() =>
    withExpectation(inspect("I05-A"), {
      ...approved,
      plan: { ...approved.plan, policyVersion: "changed" },
    }),
  ).toThrow();
});
