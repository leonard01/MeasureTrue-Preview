import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../../apps/api/app.ts";
import { openStore } from "../../packages/persistence/index.ts";
import {
  compare,
  commit,
  evaluate,
  interpret,
  projection,
  scopeFor,
  studyCases,
} from "../../packages/oracle/window-study.ts";
import type { OracleStudy } from "../../packages/persistence/oracle-profiles.ts";
import saved from "../../packages/oracle/window-evidence.json" with { type: "json" };

it("keeps creator, reply, proposed check and stored interpretations out of both expectation calculations", () => {
  const fixture = studyCases[0];
  const changed = {
    ...fixture,
    proposed: "INELIGIBLE" as const,
    reply: saved.B07.reply,
    criteria: [],
    rationale: "secret",
    source: { ...fixture.source, guess: "one" },
  };
  expect(commit(projection(changed))).toEqual(commit(projection(fixture)));
  const scope = scopeFor("OP2a", fixture);
  expect(scopeFor("OP2a", studyCases[1])).toBe(scope);
  expect(scopeFor("OP1a", studyCases[1])).not.toBe(scopeFor("OP1a", fixture));
  for (const change of [
    { revision: 2 },
    { channel: "retail" },
    { asOf: "2030-07-01" },
    { project: "other" },
    { policy: "other" },
    { text: "new" },
  ]) {
    expect(
      scopeFor("OP2a", {
        ...fixture,
        source: { ...fixture.source, ...change },
      }),
    ).not.toBe(scope);
  }
  expect(() => interpret({ ...fixture.source, text: "Unsupported" })).toThrow();
});
it("seals before reveal and challenges a wrong shared reading despite agreement, without hiding an exclusion", async () => {
  const events: string[] = [];
  const report = await evaluate("OP2a", [], {
    async readRule(source) {
      events.push("read");
      expect(source).not.toHaveProperty("reply");
      return { ...interpret(source), start: "one" };
    },
    async seal(input, binding) {
      events.push("commit");
      const seal = commit(input);
      expect(seal.A).toEqual(seal.B);
      return { seal, pin: binding };
    },
  });
  expect(events.slice(0, 3)).toEqual(["read", "commit", "commit"]);
  expect(report.metrics.challenges).toBe(5);
  expect(report.reviews[1].tests[0].grades).toMatchObject({
    message: "Fail",
    decision: "Pending",
    orderCitation: "Pass",
  });
  const explicit = studyCases[4];
  const sealed = commit(projection(explicit));
  expect(sealed.A.expected).toBeNull();
  expect(
    compare(sealed, { ...interpret(explicit.source), limit: 6 }),
  ).toMatchObject({ challenged: true, expected: null });
});
it("reuses one decision for two orders and leaves independent obligations and revisions untouched", async () => {
  const db = join(mkdtempSync(join(tmpdir(), "mt-ops-")), "ops.db");
  const store = await openStore(db);
  try {
    const { report, decide } = store.oracleProfiles;
    const before = await report();
    expect(before.OP1a.metrics).toMatchObject({
      questions: 3,
      held: 12,
      failures: 4,
      judgments: 25,
    });
    expect(before.OP2a.metrics).toMatchObject({
      questions: 2,
      held: 12,
      failures: 4,
      judgments: 25,
      sharedRules: 4,
      reuse: 1,
    });
    const results = (p: OracleStudy["OP2a"]) =>
      p.reviews.flatMap((g) => g.tests.map((t) => t.grades));
    expect(results(before.OP1a)).toEqual(results(before.OP2a));
    const scope = before.OP2a.reviews[0].scope;
    const after = await decide({ scope, choice: "zero", version: 0 });
    expect(after.OP2a.metrics.held).toBe(6);
    expect(after.OP2a.reviews[0].tests.map((t) => t.grades.assertion)).toEqual([
      "Pass",
      "Fail",
    ]);
    expect(after.OP2a.reviews.slice(1)).toEqual(before.OP2a.reviews.slice(1));
    expect(after.OP1a).toEqual(before.OP1a);
    expect(after.OP2a.reviews[1].tests[0].grades).toMatchObject({
      message: "Fail",
      decision: "Pending",
    });
    expect(after.OP2a.reviews[2].tests[0].expected).toBe("INELIGIBLE");
    expect(after.OP2a.reviews[3].tests[0].grades).toMatchObject({
      assertion: "Pending",
      decision: "Pending",
      policyCitation: "Pending",
      message: "Pending",
      orderCitation: "Pass",
    });
    const reversed = await decide({ scope, choice: "one", version: 1 });
    expect(
      reversed.OP2a.reviews[0].tests.map((t) => t.grades.decision),
    ).toEqual(["Fail", "Pass"]);
    await decide({ scope, choice: "unspecified", version: 2 });
  } finally {
    store.close();
  }
  const reopened = await openStore(db);
  try {
    const report = await reopened.oracleProfiles.report();
    expect(report.OP2a.metrics.held).toBe(12);
    expect(report.OP2a.reviews[0].history.map((c) => c.choice)).toEqual([
      "zero",
      "one",
      "unspecified",
    ]);
  } finally {
    reopened.close();
  }
});
it("fails closed on stale, inapplicable and malformed clarifications and leaves suite approvals untouched", async () => {
  const app = await buildApp(":memory:");
  try {
    const suite = async () => (await app.inject("/api/suite")).json();
    const before = await suite();
    const url = "/api/oracle-profiles";
    const report = (await app.inject(url)).json<OracleStudy>();
    const send = async (payload: Record<string, unknown>) =>
      (await app.inject({ method: "POST", url, payload })).statusCode;
    const cmd = {
      scope: report.OP1a.reviews[0].scope,
      version: 0,
      choice: "zero",
    };
    expect(await send({ ...cmd, approve: true })).toBe(400);
    expect(await send({ ...cmd, scope: report.OP2a.reviews[3].scope })).toBe(
      409,
    );
    expect(
      (await Promise.all([send(cmd), send({ ...cmd, choice: "one" })])).sort(),
    ).toEqual([200, 409]);
    const after = (await app.inject(url)).json<OracleStudy>();
    expect(after.OP1a.metrics.held).toBe(9);
    expect(after.OP2a.metrics.held).toBe(12);
    expect(await suite()).toEqual(before);
  } finally {
    await app.close();
  }
});
