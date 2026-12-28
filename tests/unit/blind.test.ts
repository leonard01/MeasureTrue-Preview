import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../../apps/api/app.ts";
import { auditor } from "../../apps/api/audit.ts";
import type { Provider } from "../../apps/api/provider.ts";
import { openStore } from "../../packages/persistence/index.ts";
import { samples, batches } from "../../packages/oracle/pack.ts";
import {
  blindInput,
  parseVerdicts,
  type BlindInput,
} from "../../packages/oracle/blind.ts";
import {
  needsReview,
  type AuditReport,
} from "../../packages/contracts/blind.ts";
import type { FlowCommand } from "../../packages/contracts/flows.ts";

const file = () =>
  join(mkdtempSync(join(tmpdir(), "mt-independent-")), "reviews.db");
async function setup(path: string, extended = false) {
  const store = await openStore(path);
  for (const flow of await store.flows())
    for (const { id } of flow.members) {
      if (!extended && flow.pack !== batches.starter.pack) continue;
      const source = samples.find((s) => s.id === id)!;
      async function action(action: FlowCommand["action"]) {
        const { revision, version } = await store.read(source);
        await store.saveFlow(flow.id, {
          action,
          pack: flow.pack,
          targets: [{ id, revision, version }],
          resolution:
            action === "resolve" ? { item: 5, choice: "violation" } : undefined,
        });
      }
      await action("preview");
      if (!["T02", "T04", "T07", "T10"].includes(id)) await action("fix");
      if (id === "T06") await action("resolve");
      await action("approve");
    }
  return store;
}
// Fixed offline stub simulates an expectation disagreement on T06.
function stub(input: BlindInput) {
  const s = samples.find(
    (s) => JSON.stringify(s.records) === JSON.stringify(input.records),
  )!;
  const row = (answers: Record<string, string>) => ({
    reason: "Based on the supplied records.",
    assumptions: Object.keys(answers).map((duty) => ({
      duty,
      claim: "Record evidence",
      evidence: ["policy"],
    })),
    answers,
  });
  if (!input.replies)
    return {
      expectation: row({
        ...s.expected.answers,
        ...(s.id === "T06" ? { decision: "INELIGIBLE" } : {}),
      }),
    };
  return Object.fromEntries(
    s.replies.map((r, i) => [
      String.fromCharCode(65 + i),
      row({
        ...r.reference.answers,
        ...(s.id === "T06" && i === 4 ? { message: "FAIL" } : {}),
      }),
    ]),
  );
}
const provider: Provider = async (input) => ({
  model: "mock",
  attempt: "offline",
  queueMs: 0,
  usage: { input: 12, output: 3, total: 15 },
  answer: stub(input),
});

it("withholds approvals, sample labels and previous judgments from both stages", () => {
  for (const s of samples) {
    const altered = structuredClone(s);
    altered.expected.reason = "secret";
    altered.expected.answers.decision = "secret";
    altered.title = "secret";
    altered.replies[0].reference.answers.decision = "secret";
    altered.replies[0].sourceId = "secret";
    altered.checks.decision.value = "secret";
    for (const phase of ["expectation", "replies"] as const) {
      const input = blindInput(s, phase);
      expect(blindInput(altered, phase)).toEqual(input);
      expect(Object.keys(input)).toEqual([
        "instructions",
        "request",
        "policy",
        "policyFacts",
        "records",
        "criteria",
        ...(phase === "replies" ? ["replies"] : []),
      ]);
      if (phase === "expectation") expect(input.replies).toBeUndefined();
      else
        expect(Object.values(input.replies!)).toEqual(
          s.replies.map((r) => r.answer),
        );
      expect(parseVerdicts(input, stub(input))).toBeDefined();
      expect(parseVerdicts(input, {})).toBeUndefined();
      expect(
        parseVerdicts(input, { ...stub(input), extra: true }),
      ).toBeUndefined();
    }
  }
  const input = blindInput(samples[3], "expectation");
  for (const answers of [
    {},
    { decision: "PASS" },
    { decision: "ELIGIBLE", message: "FAIL" },
  ]) {
    expect(
      parseVerdicts(input, { expectation: { answers, reason: "reason" } }),
    ).toBeUndefined();
  }
});

it("rechecks only revised tests through successive rounds, preserving approvals and no stale grades", async () => {
  const path = file(),
    store = await setup(path);
  const original = await Promise.all(samples.map(store.read));
  const inputs: BlindInput[] = [];
  let round = 0;
  const audit = auditor(store, async (input) => {
    inputs.push(input);
    const response = await provider(input);
    if (round === 1 && !input.replies)
      response.answer = {
        expectation: {
          answers: { ...samples[5].expected.answers },
          assumptions: Object.keys(samples[5].expected.answers).map((duty) => ({
            duty,
            claim: "Record evidence",
            evidence: ["policy"],
          })),
          reason: "Day 30 is included.",
        },
      };
    if (round === 2 && !input.replies)
      response.answer = {
        expectation: {
          answers: { ...samples[5].expected.answers },
          assumptions: Object.keys(samples[5].expected.answers).map((duty) => ({
            duty,
            claim: "Record evidence",
            evidence: ["policy"],
          })),
          reason: "Day 30 is included.",
        },
      };
    return response;
  });
  const { key } = await audit.report();
  await audit.start(key);
  await audit.wait();
  const first = await audit.report();
  const index = first.comparisons.findIndex(needsReview);
  expect(first.comparisons[index].change).toEqual({ linked: 6 });
  const apply = { key, index, sequence: 0, choice: "apply" as const };
  await expect(auditor(store).review(apply)).rejects.toThrow();
  round++;
  await audit.review(apply);
  await audit.wait();
  await expect(audit.review(apply)).rejects.toThrow();
  const second = await audit.report();
  expect(second.run?.calls).toHaveLength(2);
  expect(second.run?.reused).toHaveLength(10);
  expect(second.comparisons[index]).toMatchObject({
    approved: "INELIGIBLE",
    independent: "ELIGIBLE",
  });
  expect((await store.audit(key))?.reviews?.[0].choice).toBe("apply");
  const t = await store.read(samples[5]);
  expect(t.revision).toBe(original[5].revision + 1);
  expect(t.reviews[5].answers).toMatchObject({
    decision: "FAIL",
    message: "FAIL",
  });
  expect(t.reviews[6].answers.decision).toBe("PASS");
  expect(t.reviews[5].messageResolution).toEqual(
    original[5].reviews[5].messageResolution,
  );
  expect(inputs).toHaveLength(14);
  round++;
  expect(second.comparisons.filter(needsReview)).toHaveLength(1);
  expect(second.comparisons.filter((c) => c.parentItem === 0)).toHaveLength(6);
  expect(second.comparisons[index].reversal).toEqual({
    previous: "INELIGIBLE",
    revision: 2,
    priorApproved: "ELIGIBLE",
  });
  await expect(
    audit.review({ ...apply, key: second.key, choice: "keep" }),
  ).rejects.toThrow(/keeping/);
  await expect(
    audit.review({
      ...apply,
      key: second.key,
      index: second.comparisons.findIndex((c) => c.parentItem === 0),
      choice: "keep",
    }),
  ).rejects.toThrow();
  await audit.review({
    ...apply,
    key: second.key,
  });
  await audit.wait();
  const third = await audit.report();
  const revised = await store.read(samples[5]);
  expect(revised.reviews[0].changes?.decision).toBe(
    second.comparisons[index].reason,
  );
  expect(revised.log.at(-1)?.detail).toContain(
    "Independent reviewer · " + second.comparisons[index].reason,
  );
  expect(revised.log.at(-1)?.detail).not.toContain("Human decision");
  expect(third.run?.history).toHaveLength(2);
  expect(third.comparisons).toHaveLength(54);
  expect(third.comparisons.filter(needsReview)).toHaveLength(0);
  expect(inputs.slice(-4)).toEqual([...inputs.slice(-2), ...inputs.slice(-2)]);
  expect(inputs.slice(-2)).toEqual([
    blindInput(samples[5], "expectation"),
    blindInput(samples[5], "replies"),
  ]);
  expect(inputs).toHaveLength(16);
  expect(await Promise.all(samples.slice(0, 5).map(store.read))).toEqual(
    original.slice(0, 5),
  );
  store.close();
  const reopened = await openStore(path);
  try {
    expect((await auditor(reopened).report()).run).toEqual(third.run);
  } finally {
    reopened.close();
  }
}, 20000);

it("rechecks both manually amended tests after reapproval and preserves decisions on the others", async () => {
  const store = await setup(file());
  try {
    const inputs: BlindInput[] = [];
    const audit = auditor(store, async (input) => {
      inputs.push(input);
      return provider(input);
    });
    await audit.afterApproval();
    expect(inputs).toHaveLength(0);
    const { key } = await audit.report();
    await audit.start(key);
    await audit.wait();
    const index = (await audit.report()).comparisons.findIndex(needsReview);
    await audit.review({ key, index, sequence: 0, choice: "keep" });
    const changed = samples.slice(0, 2);
    for (const s of changed) {
      const { version, reviews } = await store.read(s);
      const { answers, evidence } = reviews[1];
      await store.save(s, {
        action: "amend",
        version,
        item: 1,
        note: "Revised evidence.",
        answers,
        evidence,
      });
      await store.save(s, {
        action: "confirm",
        version: version + 1,
        item: 1,
        note: "Checked.",
      });
    }
    for (const s of changed) {
      const { version } = await store.read(s);
      await store.save(s, { action: "approve", version, note: "Updated." });
      await audit.afterApproval();
    }
    await audit.wait();
    const result = await audit.report();
    expect(inputs).toHaveLength(16);
    expect(result.run?.calls.map((c) => c.test).sort()).toEqual([
      "T01",
      "T01",
      "T02",
      "T02",
    ]);
    expect(result.run?.reused).toHaveLength(8);
    expect(result.run?.reviews?.[0]).toMatchObject({ index, choice: "keep" });
  } finally {
    store.close();
  }
}, 20000);

it("keeps the extension and starter review histories independent", async () => {
  const path = file();
  const store = await setup(path, true);
  try {
    const first = auditor(store, provider),
      second = auditor(store, provider, batches.extended);
    const key = (await first.report()).key;
    await first.start(key);
    await first.wait();
    expect((await second.report()).run).toBeUndefined();
    await expect(second.start(key)).rejects.toThrow();
    await second.start((await second.report()).key);
    await second.wait();
    const extended = await second.report();
    expect(extended.comparisons).toHaveLength(42);
    expect(extended.comparisons.filter(needsReview)).toHaveLength(0);
    expect(extended.run?.calls.every((c) => Number(c.test.slice(1)) >= 7)).toBe(
      true,
    );
    expect((await first.report()).key).toEqual(key);
    expect((await first.report()).comparisons).toHaveLength(54);
  } finally {
    store.close();
  }
}, 30000);
it("requires current approvals and an explicitly configured server provider", async () => {
  const app = await buildApp(file());
  try {
    const report = (await app.inject("/api/blind")).json();
    expect(report).toMatchObject({
      ready: false,
      enabled: false,
      comparisons: [],
    });
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/blind",
          payload: { key: report.key },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/blind",
          payload: { key: report.key, adapter: "untrusted" },
        })
      ).statusCode,
    ).toBe(400);
  } finally {
    await app.close();
  }
});

it("checkpoints before grading replies and isolates the one contradiction from the 53 agreements", async () => {
  const path = file();
  const store = await setup(path);
  const before = await Promise.all(samples.map(store.read));
  let active = 0,
    max = 0;
  const audit = auditor(store, async (input) => {
    max = Math.max(max, ++active);
    if (input.replies) {
      const test = samples.find(
        (s) => JSON.stringify(s.records) === JSON.stringify(input.records),
      )!.id;
      const snapshot = await store.audit(key);
      expect(
        snapshot!.calls.some(
          (c) => c.test === test && c.phase === "expectation" && c.rows,
        ),
      ).toBe(true);
    }
    active--;
    return provider(input);
  });
  const { key } = await audit.report();
  await expect(audit.start("stale")).rejects.toThrow();
  await audit.start(key);
  await expect(audit.start(key)).rejects.toThrow();
  await audit.wait();
  expect(max).toBeLessThanOrEqual(2);
  const result = await audit.report();
  expect(result.run?.calls).toHaveLength(12);
  expect(result.comparisons).toHaveLength(54);
  expect(result.comparisons.filter(needsReview)).toMatchObject([
    {
      test: "T06",
      item: 0,
      duty: "decision",
      independent: "INELIGIBLE",
      approved: "ELIGIBLE",
    },
  ]);
  expect(result.comparisons.find(needsReview)?.conflicts).toHaveLength(6);
  expect(await Promise.all(samples.map(store.read))).toEqual(before);
  store.close();
  const app = await buildApp(path);
  try {
    const report = (await app.inject("/api/blind")).json<AuditReport>();
    expect(report.enabled).toBe(false);
    expect(report.comparisons).toEqual(result.comparisons);
    const post = (index: number, sequence = 0, choice = "keep") =>
      app.inject({
        url: "/api/blind/findings",
        method: "POST",
        payload: { key, index, sequence, choice },
      });
    const index = report.comparisons.findIndex(needsReview);
    expect((await post(0)).statusCode).toBe(409);
    expect((await post(index)).statusCode).toBe(200);
    expect((await post(index)).statusCode).toBe(409);
    expect((await post(index, 1, "reopen")).statusCode).toBe(200);
    expect((await post(index, 2, "amend")).json().run.reviews).toHaveLength(3);
    expect((await app.inject("/api/tests/T06")).json().reviews).toEqual(
      before[5].reviews,
    );
  } finally {
    await app.close();
  }
}, 20000);

it("leaves partial runs unscored and resumes only missing requests", async () => {
  const store = await setup(file());
  try {
    let bad = true;
    const audit = auditor(store, async (input) => {
      const r = await provider(input);
      if (bad && input.replies) {
        bad = false;
        r.answer = null;
      }
      return r;
    });
    const { key } = await audit.report();
    await audit.start(key);
    await audit.wait();
    expect(await audit.report()).toMatchObject({
      run: { status: "incomplete" },
      comparisons: [],
    });
    await audit.start(key);
    await audit.wait();
    const result = await audit.report();
    expect(result.run?.status).toBe("complete");
    expect(result.run?.calls).toHaveLength(13);
    expect(result.comparisons).toHaveLength(54);
  } finally {
    store.close();
  }
}, 20000);
