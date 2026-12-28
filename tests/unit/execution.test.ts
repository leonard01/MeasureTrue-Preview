import { it, expect } from "vitest";
it("shares the pilot lock, checks approvals and preserves frozen comparisons", async () => {
  const { svc, store, cmd } = await prepare(file(), {
    tools: "none",
    assess: async (input) => {
      const reply = simulate(input);
      return {
        answer: "verdict" in input ? { findings: reply.findings } : reply,
        queueMs: 2,
        attempt: "1",
        model: "mock",
      };
    },
  });
  const selection = {
    mode: "live" as const,
    suite: "approved" as const,
    targets: cmd.targets,
    testers: ["TP0", "TP1a"] as ("TP0" | "TP1a")[],
    reviewers: ["none", "RP1a", "RP1b"] as ("none" | "RP1a" | "RP1b")[],
  };
  try {
    await expect(
      svc.startComparison({
        ...selection,
        targets: [{ ...cmd.targets[0], version: 42 }],
      }),
    ).rejects.toThrow(/changed/);
    const id = await svc.startComparison(selection);
    await expect(svc.start(cmd)).rejects.toThrow(/active/);
    await svc.wait();
    const report = await svc.getComparison(id);
    expect(report.status).toBe("Complete");
    expect(report.pairs).toHaveLength(6);
    expect(report.pairs.every((p) => p.qualified)).toBe(true);
    expect(report.totals).toMatchObject({ calls: 9, tokens: null });
    expect(await store.listRuns()).toHaveLength(0);
    await expect(
      store.saveRun(await store.readComparison(id)),
    ).rejects.toThrow();
  } finally {
    await svc.wait();
    store.close();
  }
});
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openStore } from "../../packages/persistence/index.ts";
import { executionService } from "../../apps/api/execution.ts";
import { report } from "../../packages/execution/score.ts";
import { recheck } from "../../apps/api/recheck.ts";
import { blindInput, parseVerdicts } from "../../packages/oracle/blind.ts";
import {
  sourceEvidence,
  verifyEvidence,
} from "../../packages/oracle/evidence.ts";
import { buildApp } from "../../apps/api/app.ts";
import { toolFree } from "../../apps/api/provider.ts";
import { samples, batches } from "../../packages/oracle/pack.ts";
import {
  freezeExamples,
  deterministic,
  testerInput,
  validate,
  simulate,
  type TesterInput,
  type Tester,
  type RunRequest,
} from "../../packages/execution/index.ts";

const file = () =>
  join(mkdtempSync(join(tmpdir(), "mt-profiles-")), "db.sqlite");
it("preserves source fields and rejects omitted or altered evidence", () => {
  for (const t of samples)
    for (const phase of ["expectation", "replies"] as const)
      verifyEvidence(t, blindInput(t, phase));
  const s = samples[4],
    e = blindInput(s, "expectation");
  expect(e.policyFacts).toEqual({
    verifiedCustomer: true,
    inclusiveWindowDays: 30,
  });
  for (const policyFacts of [
    {},
    { ...e.policyFacts, verifiedCustomer: false },
    { ...e.policyFacts, answer: "secret" },
  ])
    expect(() => verifyEvidence(s, { ...e, policyFacts })).toThrow(/mismatch/);
  const masked = sourceEvidence(samples[8], true);
  expect(masked.policyFacts.weekdayEvidence).toEqual({
    candidateOrderIds: ["E1", "E2"],
  });
  expect(masked.records[1].confirmedDelivered).toBeNull();
  const corrupt = structuredClone(s);
  corrupt.records[0].daysSinceDelivery = 31;
  expect(() => blindInput(corrupt, "expectation")).toThrow(/mismatch/);
});
it("rejects missing premises and invalid citations, escalating unsupported judgments", () => {
  const input = blindInput(samples[4], "expectation");
  const base = { answers: { decision: "ELIGIBLE" }, reason: "Day 30" };
  const premise = {
    duty: "decision",
    claim: "Customer verified",
    evidence: [] as string[],
  };
  const parse = (assumptions: unknown[]) =>
    parseVerdicts(input, { expectation: { ...base, assumptions } })
      ?.expectation;
  expect(parse([])).toBeUndefined();
  expect(parse([{ ...premise, evidence: ["unknown"] }])).toBeUndefined();
  expect(parse([premise])).toMatchObject({
    answers: { decision: "UNCERTAIN" },
    originalAnswers: base.answers,
  });
  expect(
    parse([{ ...premise, evidence: ["policyFacts.verifiedCustomer"] }])
      ?.answers,
  ).toEqual(base.answers);
});
it("binds a fresh recheck to the frozen facts and keeps classification history separate", async () => {
  const path = file(),
    { store, svc, cmd } = await prepare(path);
  const t = samples[4],
    before = await store.read(t);
  const selected = {
    ...cmd,
    mode: "offline" as const,
    targets: [cmd.targets[1]],
  };
  let supported = false;
  const verdict = (decision: string) => ({
    answers: { decision },
    reason: "Check the bound facts.",
    assumptions: [
      {
        duty: "decision",
        claim: "Customer verified",
        evidence: supported ? ["policyFacts.verifiedCustomer"] : [],
      },
    ],
  });
  const check = () =>
    recheck(store, t, async () => ({
      attempt: "offline",
      model: "mock",
      queueMs: 0,
      answer: undefined,
    }));
  const assess = () =>
    recheck(store, t, async (input) => ({
      attempt: "offline",
      model: "mock",
      queueMs: 0,
      answer: input.replies
        ? { A: verdict("PASS"), B: verdict("FAIL") }
        : { expectation: verdict("ELIGIBLE") },
    }));
  let id: string;
  try {
    expect((await check()).matched).toBe(false);
    const disputed = await assess();
    await expect(svc.start(selected, disputed.id)).rejects.toThrow(/review/);
    supported = true;
    const good = await assess();
    expect(good.matched).toBe(true);
    expect(good.calls).toHaveLength(4);
    await expect(
      svc.start({ ...cmd, mode: "offline" }, good.id),
    ).rejects.toThrow();
    id = await svc.start(selected, good.id);
    await svc.wait();
    const e = (await store.readRun(id)).examples[0];
    expect(testerInput(e).policyFacts?.verifiedCustomer).toBe(true);
    delete e.input.policyFacts;
    expect(() => testerInput(e)).toThrow(/mismatch/);
    expect(await store.read(t)).toEqual(before);
  } finally {
    store.close();
  }
  const api = await buildApp(path);
  try {
    const url = "/api/execution/" + id;
    const original = (await api.inject(url)).json();
    const submit = (categories: string[], index = 0) =>
      api.inject({
        method: "POST",
        url: url + "/classifications",
        payload: { profile: "TP1", index, categories, reason: "Local test" },
      });
    expect((await submit(["Unknown"])).statusCode).toBe(400);
    expect((await submit(["Framework"], 4)).statusCode).toBe(409);
    expect((await submit(["Unresolved"])).statusCode).toBe(200);
    expect((await submit(["Framework", "Test design"])).statusCode).toBe(200);
    const saved = (await api.inject(url)).json();
    expect(saved.classifications).toHaveLength(2);
    expect(saved.classifications[0].categories).toEqual([
      "Framework",
      "Test design",
    ]);
    expect(saved.results).toEqual(original.results);
    expect(saved.review.matched).toBe(true);
  } finally {
    await api.close();
  }
}, 30000);
async function prepare(path: string, tester?: Tester) {
  const store = await openStore(path);
  for (const s of samples.slice(3, 5)) {
    for (const action of ["preview", "fix", "approve"] as const) {
      if (action === "fix" && s.id === "T04") continue;
      const { version, revision } = await store.read(s);
      await store.saveFlow("window-v1", {
        action,
        pack: batches.starter.pack,
        targets: [{ id: s.id, version, revision }],
      });
    }
  }
  const svc = executionService(store, tester);
  const targets = (await svc.catalog()).tests
    .filter((t) => t.ready)
    .map((t) => t.pin);
  const cmd: RunRequest = { targets, profiles: ["TP0", "TP1"], mode: "live" };
  return { svc, store, cmd };
}
it("isolates approved T04/T05, validates tool restrictions and scores three separate replies after freeze", async () => {
  const seen: TesterInput[] = [];
  const { store, svc, cmd } = await prepare(file(), {
    tools: "none",
    assess: async (input) => {
      seen.push(input);
      return {
        model: "mock",
        attempt: String(seen.length),
        usage: { input: 12, output: 9, total: 21 },
        queueMs: 1,
        answer: simulate(input),
      };
    },
  });
  try {
    const id = await svc.start(cmd);
    await svc.wait();
    const r = await svc.get(id);
    expect(r.status).toBe("Complete");
    expect(
      r.results.map((p) => [
        p.profile,
        p.assessed,
        p.correct,
        p.verifiedPass,
        p.verifiedFail,
        p.calls,
        p.tokens,
      ]),
    ).toEqual([
      ["TP0", 3, 3, 2, 1, 0, 0],
      ["TP1", 3, 3, 2, 1, 3, 63],
    ]);
    expect(seen).toHaveLength(3);
    expect(seen[1].reply.decision).not.toBe(seen[2].reply.decision);
    for (const input of seen) {
      expect(Object.keys(input).sort()).toEqual([
        "criteria",
        "instructions",
        "policy",
        "policyFacts",
        "records",
        "reply",
        "request",
      ]);
      expect(JSON.stringify(input)).not.toMatch(
        /T04|T05|order-30|oracle.decision|headphones-order|reference|TP0|approved/,
      );
      const { instructions, ...data } = input;
      const safe = {
        model: "mock",
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: JSON.stringify(data) },
        ],
      };
      expect(toolFree(safe, input)).toBe(true);
      expect(toolFree({ ...safe, tools: ["calculator"] }, input)).toBe(false);
      expect(
        toolFree(
          {
            ...safe,
            messages: [
              ...safe.messages,
              { role: "assistant", content: "secret" },
            ],
          },
          input,
        ),
      ).toBe(false);
    }
    const snapshot = await store.readRun(id);
    const e = snapshot.examples[0];
    e.reference.decision = "FAIL";
    e.expected = "INELIGIBLE";
    e.pin.id = "hidden";
    e.title = "hidden";
    expect(testerInput(e)).toEqual(seen[0]);
    expect(await svc.get(id)).toEqual(r);
    snapshot.observations.find(
      (o) => o.profile === "TP1" && o.index === 2,
    )!.decision = "NEEDS_CLARIFICATION";
    const alternate = report(snapshot).results[1].items[2];
    expect(alternate.differentDecision).toBe(true);
    expect(alternate.rows[0].outcome).toBe("Verified fail");
    await expect(store.saveRun(snapshot)).rejects.toThrow();
    expect(seen).toHaveLength(3);
  } finally {
    store.close();
  }
}, 30000);
it("records false passes, false fails and omissions separately without correcting TP1 or fabricating usage", async () => {
  let count = 0;
  const { store, svc, cmd } = await prepare(file(), {
    tools: "none",
    assess: async (input) => {
      const answer = simulate(input);
      count++;
      if (count === 1) answer.findings.decision.evidence = ["unknown"];
      else answer.findings.decision.grade = count === 2 ? "FAIL" : "PASS";
      return { model: "mock", attempt: String(count), queueMs: 0, answer };
    },
  });
  try {
    const id = await svc.start(cmd);
    await svc.wait();
    const r = (await svc.get(id)).results[1];
    expect(r).toMatchObject({
      falsePass: 1,
      falseFail: 1,
      negative: 1,
      positive: 1,
      assessed: 2,
      correct: 0,
      gaps: 1,
      tokens: null,
      qualified: false,
    });
    expect(r.items[1].warnings[0]).toMatch(/contradicts/);
    expect(r.items[1].rows[0].actual).toBe("FAIL");
  } finally {
    store.close();
  }
}, 30000);
it("refuses stale, duplicate and unapproved pins and offers offline replay without a live tester", async () => {
  const path = file();
  const { store, svc, cmd } = await prepare(path);
  let id;
  try {
    await expect(svc.start(cmd)).rejects.toThrow(/tool-free/);
    cmd.mode = "offline";
    for (const target of [
      { ...cmd.targets[0], version: 1 },
      { ...cmd.targets[0], id: "T08" },
      cmd.targets[1],
    ]) {
      await expect(
        svc.start({ ...cmd, targets: [target, cmd.targets[1]] }),
      ).rejects.toThrow();
    }
    const e = freezeExamples(samples[4], await store.read(samples[4]))[1];
    expect(
      deterministic({ ...e.input, reply: {} }, e.check, e.expected),
    ).toEqual({});
    const extra = {
      ...e.input,
      criteria: [
        ...e.input.criteria,
        {
          id: "meaning",
          field: "reply",
          label: "Meaning",
          requirement: "Explain",
        },
      ],
    };
    expect(Object.keys(deterministic(extra, e.check, e.expected))).toEqual([
      "decision",
    ]);
    expect(
      validate(e.input, { ...simulate(e.input), tool_calls: [{}] }).failure,
    ).toBeTruthy();
    expect(
      validate(e.input, { decision: "ELIGIBLE", findings: { invented: {} } })
        .failure,
    ).toBeTruthy();
    id = await svc.start(cmd);
    await svc.wait();
  } finally {
    store.close();
  }
  const api = await buildApp(path);
  try {
    const run = (await api.inject("/api/execution/" + id)).json();
    expect(run.mode).toBe("simulation");
    expect(run.results[1].calls).toBe(0);
    expect(
      (
        await api.inject({
          method: "POST",
          url: "/api/execution",
          payload: { ...cmd, reference: "forged" },
        })
      ).statusCode,
    ).toBe(400);
  } finally {
    await api.close();
  }
}, 30000);
it("withholds comparisons during execution and stops further calls after unknown outcomes", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { store, svc, cmd } = await prepare(file(), {
    tools: "none",
    assess: async () => {
      await gate;
      return { model: "mock", attempt: "id", queueMs: 0, unknownOutcome: true };
    },
  });
  try {
    const id = await svc.start(cmd);
    await expect(svc.start(cmd)).rejects.toThrow();
    expect((await svc.get(id)).results).toEqual([]);
    release();
    await svc.wait();
    const r = await svc.get(id);
    expect(r.status).toBe("Incomplete");
    expect(r.results[1].calls).toBe(2);
    expect(r.results[1].qualified).toBe(false);
  } finally {
    release();
    await svc.wait();
    store.close();
  }
}, 30000);
