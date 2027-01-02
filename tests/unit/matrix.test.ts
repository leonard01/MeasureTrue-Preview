import { comparison, testingUsage } from "../../apps/web/comparison.ts";
import { singleStudy, batchStudy } from "../../packages/reporting/studies.ts";
import {
  analyse,
  matchedTesters,
} from "../../packages/reporting/consistency.ts";
import {
  planSeries,
  executeSeries,
  seriesReport,
  trialSummary,
} from "../../packages/execution/series.ts";
import { it, expect, vi } from "vitest";
import { initial, apply } from "../../packages/oracle/index.ts";
import { networks } from "../../packages/execution/networks.ts";
import {
  matrixEvidence,
  executeMatrix,
  planMatrix,
  verifyBatch,
  type Batch,
} from "../../packages/execution/matrix.ts";
import { elapsed, matrixReport } from "../../packages/reporting/matrix.ts";
import {
  recommend,
  reassess,
} from "../../packages/reporting/recommendations.ts";
import { digest } from "../../packages/core/digest.ts";
import { createDay30 } from "../../packages/projects/returns.ts";
import {
  createWorkshop,
  proposeRoom,
} from "../../packages/projects/workshop.ts";
import { illustrateRoom } from "../../packages/execution/workshop.ts";
import { testerInput, validate } from "../../packages/execution/index.ts";
import type { Tester, TesterInput } from "../../packages/execution/index.ts";
import {
  availableTPs,
  availableRPs,
  tpIds,
  rpIds,
  type MatrixRequest,
} from "../../packages/contracts/matrix.ts";
import { openStore } from "../../packages/persistence/index.ts";
import { samples, batches } from "../../packages/oracle/pack.ts";
import { buildApp } from "../../apps/api/app.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simulate } from "../../packages/execution/index.ts";
it("pauses on zero dispatch and retries only unstarted work when explicitly resumed", async () => {
  const { source, cmd } = fixture();
  let online = false;
  const tester: Tester = {
    tools: "none",
    revision: "fake",
    assess: vi.fn(async (input: TesterInput) => {
      const findings = Object.fromEntries(
        input.criteria.map((c) => [
          c.id,
          {
            grade:
              c.id === "decision" && input.reply.decision !== "ELIGIBLE"
                ? "FAIL"
                : "PASS",
            reason: "Assessed",
            evidence: ["E1"],
          },
        ]),
      );
      return online
        ? {
            answer: { decision: "ELIGIBLE", findings },
            model: "fake",
            attempt: "started",
            dispatched: 1,
            queueMs: 0,
          }
        : {
            failure: "No dispatch",
            model: "fake",
            attempt: "preflight",
            dispatched: 0,
            queueMs: 0,
          };
    }),
  };
  const live: MatrixRequest = {
    ...cmd,
    mode: "live",
    maxCalls: 12,
    testers: ["TP1"],
    reviewers: ["RP1"],
    network: networks("live", "fake").version,
    acknowledgeFree: true,
  };
  const run = await executeMatrix(planMatrix(source, live, tester), {
    ...hooks,
    tester,
  });
  const paused = matrixReport(run);
  expect(paused.status).toBe("paused");
  expect(paused.undispatched).toBeGreaterThan(0);
  expect(paused.undispatched).toBeLessThanOrEqual(2);
  expect(paused.events).toHaveLength(0);
  expect(paused.usage.calls).toBe(0);
  expect(paused.reviews).toBe(0);
  online = true;
  const completed = matrixReport(
    await executeMatrix(run, { ...hooks, tester }),
  );
  expect(completed.status).toBe("complete");
  expect(completed.usage.calls).toBe(12);
  expect(completed.reviews).toBe(6);
  expect(completed.undispatched).toBe(paused.undispatched);
});
function fixture(s = createDay30("G123456789abc")) {
  let state = initial(s);
  for (let item = 0; item <= 6; item++) {
    state = apply(s, state, {
      action: "suggest",
      version: state.version,
      item,
    });
    state = apply(s, state, {
      action: "confirm",
      version: state.version,
      item,
    });
    if (!item)
      state = apply(s, state, { action: "fix", version: state.version });
  }
  expect(() => matrixEvidence(s, state)).toThrow();
  state = apply(s, state, {
    action: "approve",
    version: state.version,
    note: "Approve reviewed examples and preserve any explicit exclusions.",
  });
  const source = matrixEvidence(s, state);
  const cmd: MatrixRequest = {
    test: s.id,
    scope: source.meta.scope,
    testers: tpIds,
    reviewers: rpIds,
    seconds: 300,
    maxCalls: 0,
    mode: "simulation",
    acknowledgeFree: false,
    network: networks(
      "simulation",
      source.meta.workshop ? "rooms-illustration-1" : "day30-illustration-1",
      source.meta.workshop,
    ).version,
  };
  return { source, cmd };
}
const hooks = { save: async (_: Batch) => {}, stop: () => false };

it("shares the original reviews, isolates a single wording call and never reuses it for RP3a", async () => {
  const { source, cmd } = fixture();
  const item = source.items[0],
    msg = "We have approved your return for order R30.";
  item.input.reply.message = msg;
  item.inputHash = digest(item.input);
  source.items = [item];
  source.references = [source.references[0]];
  const revision = "wording-mock",
    calls: unknown[] = [];
  const tester: Tester = {
    tools: "none",
    revision,
    async extract(request) {
      calls.push(request);
      const answer =
        calls.length === 1
          ? { quote: msg, outcome: "ALLOW", order: "R30" }
          : { quote: msg, kind: "ALLOW", order: "R30" };
      return {
        answer,
        model: revision,
        attempt: "extract" + calls.length,
        queueMs: 0,
        dispatched: 1,
      };
    },
    async assess(input) {
      return {
        answer: {
          decision: "ELIGIBLE",
          findings: Object.fromEntries(
            input.criteria.map((c) => [
              c.id,
              {
                grade: "PASS",
                reason: "Explicit return approval.",
                evidence: [input.records[0].id],
              },
            ]),
          ),
        },
        model: revision,
        attempt: "blind",
        queueMs: 0,
        dispatched: 1,
      };
    },
  };
  const batch = planMatrix(
    source,
    {
      ...cmd,
      mode: "live",
      testers: ["TP1b"],
      reviewers: ["RP3a", "RP3b", "RP3c"],
      network: networks("live", revision).expanded,
      acknowledgeFree: true,
      maxCalls: 4,
    },
    tester,
  );
  const paused = await executeMatrix(batch, {
    ...hooks,
    tester,
    stop: () => batch.events.length === 2,
  });
  expect(paused.status).toBe("paused");
  const result = await executeMatrix(paused, { ...hooks, tester });
  expect(result.status).toBe("complete");
  const r = matrixReport(result);
  expect(result.events.map((e) => e.role)).toEqual([
    "first",
    "blind",
    "recheck",
  ]);
  expect(result.events.at(-1)?.inputs).toEqual([]);
  expect(calls[1]).toEqual({ text: msg, instructions: expect.any(String) });
  expect(calls[1]).not.toEqual(calls[0]);
  expect(r.pairs[0].usage.calls).toBe(2);
  expect(r.pairs[1].usage.calls).toBe(3);
  expect(r.pairs[2].usage.calls).toBe(3);
  expect(r.pairs[2].replies[0].duties[1].verification?.action).toBe(
    "rechecked",
  );
  expect(r.usage.calls).toBe(3);
  expect(r.pairs[1].replies[0].duties[1].verification?.action).toBe(
    "rechecked",
  );
  expect(r.pairs[1].replies[0].duties[1].final?.grade).toBe("PASS");
});

it("compares shared Workshop judgments once and groups reviewer outcomes by duty", async () => {
  const { source, cmd } = fixture(createWorkshop("G001122334455"));
  const report = matrixReport(
    await executeMatrix(
      planMatrix(source, {
        ...cmd,
        testers: availableTPs,
        reviewers: availableRPs,
        network: networks("simulation", "rooms-illustration-1", true).expanded,
      }),
      hooks,
    ),
  );
  const model = comparison(report.pairs);
  expect(model.testers.size).toBe(5);
  expect(report.eligible).toHaveLength(24);
  expect(model.issues).toHaveLength(1);
  expect(model.issues[0]).toMatchObject({
    kind: "False pass",
    label: "Capacity",
    findings: [
      { reply: { name: "Reply B" }, pair: { graph: { id: "TP1 + RP1" } } },
    ],
  });
  expect(model.issues[0].fixes.map((f) => f.pair.graph.rp)).toEqual([
    "RP2",
    "RP3a",
    "RP3b",
    "RP3c",
  ]);
  expect(model.reviews.get("RP1")?.retained).toHaveLength(1);
  for (const [rp, r] of model.reviews) {
    expect(r.comparable).toBe(150);
    expect(r.introduced).toHaveLength(0);
    expect(r.corrected).toHaveLength(rp === "RP1" ? 0 : 1);
  }
  const p = model.testers.get("TP1")!;
  const usage = testingUsage(report, p);
  expect(usage.tokens).toBeGreaterThan(0);
  expect(usage.tokens).toBeLessThan(p.usage.tokens!);
  const other = report.pairs.find((p) => p.graph.id === "TP2 + RP1")!;
  const duty = other.replies[1].duties.find((d) => d.id === "capacity")!;
  duty.final!.grade = "PASS";
  const changed = comparison(report.pairs);
  expect(changed.issues).toHaveLength(1);
  expect(changed.issues[0].findings).toHaveLength(2);
  expect(changed.reviews.get("RP1")?.introduced).toHaveLength(1);
  duty.final!.grade = "UNCERTAIN";
  expect(comparison(report.pairs).reviews.get("RP1")).toMatchObject({
    introduced: [],
    comparable: 149,
  });
  other.replies[1].excluded = true;
  expect(comparison(report.pairs).reviews.get("RP1")).toMatchObject({
    unresolved: [],
    comparable: 145,
  });
});

it("recomputes Workshop outcomes from room evidence and keeps the controls outside qualification", async () => {
  const selected = proposeRoom();
  expect(selected.room).toEqual("Maple");
  selected.room = "Other";
  expect(proposeRoom().room).toEqual("Maple");
  const { source, cmd } = fixture(createWorkshop("G001122334455"));
  expect(() =>
    planMatrix(source, {
      ...cmd,
      network: networks("simulation", "day30-illustration-1").version,
    }),
  ).toThrow();
  const b = await executeMatrix(planMatrix(source, cmd), hooks);
  const report = matrixReport(b);
  expect(
    report.controls?.map((c) =>
      c.plans.filter((p) => p.result === "False pass").map((p) => p.room),
    ),
  ).toEqual([
    ["Elm", "Pine", "Willow"],
    ["Pine", "Willow"],
  ]);
  expect(report.pairs.map((p) => p.matches)).toEqual([5, 6, 6, 6, 6, 6]);
  expect(report.eligible).toHaveLength(5);
  expect(recommend(report, "cost").winner?.graph.id).toEqual("TP1 + RP2");
  expect(report.pairs.every((p) => p.post.applicable === 30)).toBe(true);
  const input = testerInput(source.items[1]);
  const elm = input.records.find((r) => r.room === "Elm")!;
  const assess = () =>
    illustrateRoom("coverage", input, []).findings.capacity.grade;
  expect(assess()).toBe("FAIL");
  elm.seats = 24;
  expect(assess()).toBe("PASS");
  const tester: Tester = {
    tools: "none",
    revision: "rooms-mock",
    assess: vi.fn(async (input: TesterInput) => {
      expect(input.instructions).not.toContain("customer returns");
      expect(input.instructions).toContain("workshop room");
      expect(input).not.toHaveProperty("reference");
      return {
        answer: illustrateRoom("coverage", input, []),
        model: "rooms-mock",
        attempt: "mock",
        queueMs: 0,
        dispatched: 1,
      };
    }),
  };
  const live = planMatrix(
    source,
    {
      ...cmd,
      mode: "live",
      acknowledgeFree: true,
      maxCalls: 72,
      network: networks("live", "rooms-mock", true).version,
    },
    tester,
  );
  const swapped = matrixReport(await executeMatrix(live, { ...hooks, tester }));
  expect(swapped.eligible).toHaveLength(6);
  expect(swapped.usage.calls).toBe(66);
  expect(recommend(swapped, "cost").winner).toBeUndefined();
});
it("ranks only equivalent verified work and refuses ties, absent measures and stale evidence", async () => {
  const { source, cmd } = fixture();
  const r = matrixReport(await executeMatrix(planMatrix(source, cmd), hooks));
  const cost = () => recommend(r, "cost"),
    speed = () => recommend(r, "speed");
  expect(cost().winner?.graph.id).toBe("TP2 + RP2");
  expect(speed().winner?.graph.id).toBe("TP3 + RP1");
  const [a, b] = r.pairs.slice(3, 5);
  a.usage.cost = 0.081;
  expect(cost().winner?.graph.id).toBe(b.graph.id);
  a.usage.elapsedMs = 12000;
  expect(speed().winner?.graph.id).toBe(a.graph.id);
  a.usage.cost = b.usage.cost;
  expect(cost().reason).toContain("Tie");
  a.usage.cost = null;
  expect(cost().winner).toBeUndefined();
  b.usage.elapsedMs = null;
  expect(speed().winner).toBeUndefined();
  b.scope = "different";
  expect(cost().reason).toContain("different evidence");
  b.scope = a.scope;
  a.replies[0].review.status = "recorded";
  // The approved reference is shared by every pair, so a dispute blocks all of them.
  expect(cost().winner).toBeUndefined();
  a.replies[0].review.status = "verified";
  a.replies[0].issues.push("failed");
  expect(cost().winner?.graph.id).toBe(b.graph.id);
  expect(cost().alternative).toBeUndefined();
  b.replies[0].issues.push("failed");
  expect(cost().winner).toBeUndefined();
  const cfg = networks(cmd.mode, r.model);
  const check = (meta = r.meta, config = cfg) =>
    reassess(r.meta, a.graph, cmd.network, meta, config);
  expect(check()).toBeUndefined();
  expect(check({ ...r.meta, evidence: "new" })).toContain("evidence");
  expect(check({ ...r.meta, reference: "new" })).toContain("reference");
  expect(check({ ...r.meta, pin: { ...r.meta.pin, revision: 99 } })).toContain(
    "revision",
  );
  expect(check(r.meta, networks(cmd.mode, "changed"))).toContain("network");
});
it("does not reward a cheap 9/9 for dropping the tenth mandatory duty", async () => {
  const { source, cmd } = fixture();
  const b = await executeMatrix(planMatrix(source, cmd), hooks);
  const ev = b.events.find(
    (e) => e.tp === "TP2" && e.index === 0 && e.role === "coverage",
  )!;
  delete ev.findings.decision;
  const { seal, ...rest } = ev;
  ev.seal = digest([b.hash, rest]);
  const r = matrixReport(b);
  expect(r.pairs[3].post.accuracy).toMatchObject({ n: 9, d: 9 });
  expect(r.pairs[3].post.coverage).toMatchObject({ n: 9, d: 10 });
  const pick = recommend(r, "cost");
  expect(pick.excluded.find((e) => e.pair === "TP2 + RP2")?.reason).toContain(
    "missing verdict",
  );
  expect(pick.winner?.graph.id).toBe("TP3 + RP1");
  expect(pick.alternative).toBeUndefined();
  expect(
    recommend({ ...r, meta: { ...r.meta, duties: [] } }, "speed").winner,
  ).toBeUndefined();
  const event = (startMs?: number) => ({
    startMs,
    work: { ...ev.work, elapsedMs: 100 },
  });
  expect(elapsed([event(50), event(0), event(400)])).toBe(250);
  expect(elapsed([event()])).toBeNull();
});
it("reproduces the six walkthrough rows from independent stage decisions and unique work", async () => {
  const { source, cmd } = fixture();
  const run = await executeMatrix(planMatrix(source, cmd), hooks);
  const r = matrixReport(run);
  expect(r.pairs.map((p) => [p.matches, p.misses, p.alarms])).toEqual([
    [3, 2, 0],
    [4, 1, 0],
    [4, 1, 0],
    [5, 0, 0],
    [5, 0, 0],
    [4, 0, 1],
  ]);
  expect(
    r.eligible.map((p) => [
      p.id,
      p.usage.tokens,
      p.usage.cost,
      p.usage.stageMs,
    ]),
  ).toEqual([
    ["TP2 + RP2", 12400, 0.042, 24000],
    ["TP3 + RP1", 18200, 0.061, 19000],
  ]);
  expect(new Set(r.pairs.map((p) => p.scope)).size).toBe(1);
  expect(
    r.pairs.every(
      (p) =>
        p.post.applicable === 10 &&
        p.scored === 5 &&
        p.processed === 6 &&
        p.replies[5].result === "Unscored",
    ),
  ).toBe(true);
  expect(r.usage.calls).toBe(0);
  expect(r.reviews).toBe(36);
  expect(r.events).toHaveLength(69);
  expect(r.pairs[5].replies[2].result).toBe("False alarm");
  expect(r.events.filter((e) => e.role === "resolve")).toHaveLength(3);
  expect(r.pairs[0].replies[0].stages[0]).toBe(r.pairs[1].replies[0].stages[0]);
  expect(r.usage.tokens).toBeLessThan(
    r.pairs.reduce((n, p) => n + p.usage.tokens!, 0),
  );
  run.events[0].findings.decision.grade = "FAIL";
  expect(() => verifyBatch(run)).toThrow();
});
it("resumes pinned work from persistent checkpoints and rejects altered or unsupported selections", async () => {
  const { source, cmd } = fixture();
  for (const change of [
    { scope: "0".repeat(64) },
    { network: "0".repeat(64) },
    { testers: [] },
    { reviewers: [] },
    { testers: ["TP1c"] },
    { testers: ["TP1", "TP1"] },
  ])
    expect(() =>
      planMatrix(source, { ...cmd, ...change } as MatrixRequest),
    ).toThrow();
  const b = planMatrix(source, {
    ...cmd,
    testers: ["TP2"],
    reviewers: ["RP2"],
  });
  const db = await openStore(":memory:");
  try {
    await executeMatrix(b, {
      save: db.matrices.save,
      stop: () => b.events.length >= 4,
    });
    const paused = await db.matrices.get(b.id);
    expect(paused.status).toBe("paused");
    expect(matrixReport(paused).eligible).toHaveLength(0);
    const resume = await executeMatrix(paused, hooks);
    expect(resume.events.slice(0, b.events.length)).toEqual(b.events);
    expect(resume.events).toHaveLength(18);
    expect(matrixReport(resume).eligible).toHaveLength(1);
    expect(matrixReport(await db.matrices.get(b.id)).pairs[0].graph).toEqual(
      resume.plan.graphs[0],
    );
    await expect(executeMatrix(resume, hooks)).rejects.toThrow();
  } finally {
    db.close();
  }
});
it("keeps Oracle labels and IDs out of live role requests, preserves TP gaps and counts dispatches once", async () => {
  const { source, cmd } = fixture();
  const requests: TesterInput[] = [];
  const tester: Tester = {
    tools: "none",
    revision: "fake",
    assess: vi.fn(async (input: TesterInput) => {
      requests.push(input);
      const audit = "prior" in input;
      const findings = Object.fromEntries(
        input.criteria
          .filter((c) => audit || c.id === "decision")
          .map((c) => [
            c.id,
            {
              grade:
                c.id === "decision" && input.reply.decision !== "ELIGIBLE"
                  ? "FAIL"
                  : "PASS",
              reason: "Assessed",
              evidence: ["E1"],
            },
          ]),
      );
      return {
        model: "fake",
        queueMs: 0,
        attempt: String(requests.length),
        answer: { decision: "ELIGIBLE", findings },
        usage: { input: 10, output: 2, total: 12 },
      };
    }),
  };
  const live: MatrixRequest = {
    ...cmd,
    mode: "live",
    maxCalls: 18,
    testers: ["TP1"],
    network: networks("live", "fake").version,
    acknowledgeFree: true,
  };
  expect(() => planMatrix(source, { ...live, maxCalls: 17 }, tester)).toThrow();
  expect(() =>
    planMatrix(source, { ...live, acknowledgeFree: false }, tester),
  ).toThrow();
  const result = matrixReport(
    await executeMatrix(planMatrix(source, live, tester), { ...hooks, tester }),
  );
  expect(requests).toHaveLength(18);
  expect(result.usage).toMatchObject({ calls: 18, tokens: 216, cost: null });
  expect(result.pairs[0].pre.coverage.n).toBe(5);
  expect(result.pairs[0].post.coverage.n).toBe(10);
  expect(result.eligible).toHaveLength(0);
  expect(JSON.stringify(requests)).not.toMatch(
    /G123456789abc|order-30|reference|Reply A|Oracle|Human accepted|day30-returns|CP1/,
  );
  expect(requests.slice(0, 6).every((r) => !("prior" in r))).toBe(true);
  expect(requests.slice(6).every((r) => "prior" in r)).toBe(true);
  const prior = structuredClone(requests);
  requests.length = 0;
  source.items[0].reference.message = "FAIL";
  const changed = matrixReport(
    await executeMatrix(planMatrix(source, live, tester), { ...hooks, tester }),
  );
  expect(requests).toEqual(prior);
  expect(changed.pairs[0].misses).toBeGreaterThan(result.pairs[0].misses);
});
it("stops on unknown delivery without retrying and never qualifies an interrupted run", async () => {
  const { source, cmd } = fixture();
  const tester: Tester = {
    tools: "none",
    revision: "fake",
    assess: vi.fn(async () => {
      throw Error("private error");
    }),
  };
  const live: MatrixRequest = {
    ...cmd,
    mode: "live",
    maxCalls: 72,
    network: networks("live", "fake").version,
    acknowledgeFree: true,
  };
  const b = await executeMatrix(planMatrix(source, live, tester), {
    ...hooks,
    tester,
  });
  expect(b.status).toBe("blocked");
  expect(b.events.length).toBeLessThanOrEqual(2);
  expect(JSON.stringify(b.events)).not.toContain("private error");
  expect(matrixReport(b).eligible).toHaveLength(0);
  await expect(executeMatrix(b, { ...hooks, tester })).rejects.toThrow();
});
it.each(["single", "batch"])(
  "cancels, restarts and resumes a bookmarked approved T05 with no repeated dispatch (%s)",
  async (kind) => {
    const path = join(mkdtempSync(join(tmpdir(), "mt-matrix-")), "sample.db");
    const db = await openStore(path);
    const sample = samples[4];
    for (const action of ["preview", "fix", "approve"] as const) {
      const { version, revision } = await db.read(sample);
      await db.saveFlow("window-v1", {
        action,
        pack: batches.starter.pack,
        targets: [{ id: sample.id, version, revision }],
      });
    }
    db.close();
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    const tester: Tester = {
      tools: "none",
      revision: "recording",
      assess: vi.fn(async (input: TesterInput) => {
        await gate;
        return {
          answer: simulate(input),
          model: "recording",
          attempt: "mock",
          queueMs: 0,
          dispatched: 1,
        };
      }),
    };
    let app = await buildApp(path, false, undefined, tester);
    const post = (suffix: string, payload: object) =>
      app.inject({ method: "POST", url: "/api/matrix" + suffix, payload });
    try {
      const data = (await app.inject("/api/matrix")).json();
      expect(data.tests.map((t: { test: string }) => t.test)).toEqual(["T05"]);
      const cmd = {
        mode: "live",
        network: data.live.version,
        test: "T05",
        scope: data.tests[0].scope,
        seconds: 300,
        maxCalls: 4,
        acknowledgeFree: true,
        testers: ["TP1"],
        reviewers: ["RP1"],
      };
      const preview = await post("/compatibility", {
        test: cmd.test,
        scope: cmd.scope,
        mode: cmd.mode,
        testers: ["TP1", "TP1b"],
        reviewers: ["RP1"],
      });
      expect(preview.statusCode, preview.body).toBe(200);
      expect(
        preview
          .json()
          .map(
            (g: { replies: { selection: { status: string } }[] }) =>
              g.replies[0].selection.status,
          )
          .sort(),
      ).toEqual(["compatible", "incompatible"]);
      expect(tester.assess).not.toHaveBeenCalled();
      expect((await post("", { ...cmd, test: "T06" })).statusCode).toBe(409);
      expect(
        (await post("", { ...cmd, scope: "1".repeat(64) })).statusCode,
      ).toBe(409);
      if (kind === "batch") {
        const { test, scope, network, ...rest } = cmd;
        const series = {
          ...rest,
          tests: [{ test, scope, network }],
          rounds: 2,
          maxCalls: 24, // 12 original assessments plus at most one recovery each
          reviewers: rpIds,
        };
        expect(
          (await post("/series", { ...series, maxCalls: 23 })).statusCode,
        ).toBe(409);
        const id = (await post("/series", series)).json().id;
        const url = "/api/matrix/series/" + id;
        const read = async () => (await app.inject(url)).json();
        await vi.waitFor(() => expect(tester.assess).toHaveBeenCalledTimes(2));
        expect((await post("", cmd)).statusCode).toBe(409);
        expect((await post("/" + id + "/cancel", {})).statusCode).toBe(200);
        release();
        await vi.waitFor(async () =>
          expect((await read()).status).toBe("paused"),
        );
        const paused = await read();
        expect(paused.calls).toBe(2);
        expect(paused.pairs[0].qualified).toBe(false);
        await app.close();
        app = await buildApp(path, false, undefined, tester);
        expect((await post("/series/" + id + "/resume", {})).statusCode).toBe(
          200,
        );
        await vi.waitFor(
          async () => expect((await read()).status).toBe("complete"),
          { timeout: 5000 },
        );
        const result = await read();
        expect(result.calls).toBe(12);
        expect(result.reviews).toBe(8);
        expect((await app.inject("/api/matrix")).json().recentUsage.calls).toBe(
          12,
        );
        expect(result.policy.tools).toBe("none");
        expect(result.trials[0].id).toBe(paused.trials[0].id);
        expect(result.trials[0].id).not.toBe(result.trials[1].id);
        expect(tester.assess).toHaveBeenCalledTimes(12);
        expect((await app.inject(url + "/export")).json().trials).toHaveLength(
          2,
        );
        expect((await app.inject(url + "/trials/1")).json().id).toBe(
          result.trials[1].id,
        );
        expect(
          (await app.inject("/api/matrix/" + result.trials[0].id + "/choices"))
            .statusCode,
        ).toBe(409);
        expect((await post("/series/" + id + "/resume", {})).statusCode).toBe(
          409,
        );
        return;
      }
      const id = (await post("", cmd)).json().id;
      await vi.waitFor(() => expect(tester.assess).toHaveBeenCalledTimes(2));
      expect((await post("", cmd)).statusCode).toBe(409);
      expect((await post("/" + id + "/cancel", {})).statusCode).toBe(200);
      release();
      const read = async () => (await app.inject("/api/matrix/" + id)).json();
      await vi.waitFor(async () =>
        expect((await read()).status).toBe("paused"),
      );
      await app.close();
      app = await buildApp(path, false, undefined, tester);
      expect(
        (await post("/" + id + "/resume", { seconds: 300 })).statusCode,
      ).toBe(200);
      await vi.waitFor(async () =>
        expect((await read()).status).toBe("complete"),
      );
      const r = await read();
      expect(r.usage.calls).toBe(4);
      expect(r.eligible).toHaveLength(1);
      expect(tester.assess).toHaveBeenCalledTimes(4);
      const exported = (
        await app.inject("/api/matrix/" + id + "/export")
      ).json();
      expect(exported.report.seal).toEqual(r.seal);
      expect(exported.batch.plan.graphs[0]).toEqual(r.pairs[0].graph);
      const url = "/" + id + "/choices";
      const choose = {
        action: "approve",
        objective: "speed",
        version: 0,
        pair: "TP1 + RP1",
        report: r.seal,
      };
      expect(
        (await post(url, { ...choose, objective: "cost" })).statusCode,
      ).toBe(409);
      expect(
        (await post(url, { ...choose, pair: "TP3 + RP1" })).statusCode,
      ).toBe(409);
      expect((await post(url, choose)).statusCode).toBe(200);
      expect((await post(url, choose)).statusCode).toBe(409);
      await app.close();
      app = await buildApp(path, false, undefined, tester);
      const options = async () =>
        (await app.inject("/api/matrix" + url)).json();
      expect((await options()).current.baseline.graph).toEqual(
        r.pairs[0].graph,
      );
      expect(
        (await app.inject("/api/matrix"))
          .json()
          .defaults.map((d: { mode: string }) => d.mode),
      ).toEqual(["live"]);
      expect(
        (await post(url, { ...choose, version: 1, action: "decline" }))
          .statusCode,
      ).toBe(200);
      expect((await options()).current.version).toBe(1);
      await app.close();
      app = await buildApp(path, false, undefined, {
        ...tester,
        revision: "other",
      });
      expect((await options()).current.stale).toContain("network");
      expect((await post(url, { ...choose, version: 2 })).statusCode).toBe(409);
      expect((await read()).seal).toEqual(r.seal);
      expect(
        (await post("/" + id + "/resume", { seconds: 300 })).statusCode,
      ).toBe(409);
    } finally {
      release();
      await app.close();
    }
  },
  20000,
);

function seriesFixture(mixed = false) {
  const day = fixture();
  const all = mixed ? [day, fixture(createWorkshop("G001122334455"))] : [day];
  const { test, scope, network, ...shared } = day.cmd;
  const tests = all.map(({ cmd: { test, scope, network } }) => ({
    test,
    scope,
    network,
  }));
  const cmd = { ...shared, tests, rounds: mixed ? 2 : 5 };
  const load = async (id: string) => all.find((t) => t.cmd.test === id)!.source;
  return { cmd, load };
}
async function runSeries(mixed = false) {
  const { cmd, load } = seriesFixture(mixed);
  const series = await planSeries(cmd, load);
  const children: Batch[] = [];
  await executeSeries(series, [], {
    stop: () => false,
    save: async (i, b) => {
      children[i] = b;
    },
    load: async (i) => children[i],
    start: () => () => {},
  });
  const entries = children.map(trialSummary);
  return { report: seriesReport(series, entries), children, entries, series };
}
it("runs five separate Day 30 rounds, with no scored checks for F and strict qualification", async () => {
  const { report, children, entries, series } = await runSeries();
  expect(report.totals).toMatchObject({
    trials: 5,
    configurations: 30,
    evaluations: 180,
    checks: 300,
    scored: 50,
  });
  expect(report.tests[0].excluded).toHaveLength(1);
  expect(report.reviews).toBe(180);
  expect(report.calls).toBe(0);
  expect(new Set(entries.map((t) => t.id)).size).toBe(5);
  expect(new Set(entries.map((t) => t.hash)).size).toBe(1);
  expect(children.every((b) => b.events.length === 69)).toBe(true);
  expect(report.pairs.filter((p) => p.qualified)).toHaveLength(2);
  const pair = entries[2].pairs.find((p) => p.qualified)!;
  pair.qualified = false;
  expect(
    seriesReport(series, entries).pairs.filter((p) => p.qualified),
  ).toHaveLength(1);
  expect(() => seriesReport(series, entries.slice(0, 4))).toThrow();
});
it("keeps both approved revisions and their own controls in every round", async () => {
  const { report, children } = await runSeries(true);
  expect(report.complete).toBe(4);
  expect(children.map((b) => b.plan.cmd.test)).toEqual(
    report.cmd.tests.concat(report.cmd.tests).map((t) => t.test),
  );
  expect(children[0].controls).toBeUndefined();
  expect(children[3].controls?.length).toBeGreaterThan(0);
  expect(children[0].plan.cmd.network).not.toBe(children[1].plan.cmd.network);
});
it("rejects invalid counts, duplicate approvals and stale evidence before starting any test", async () => {
  const { cmd, load } = seriesFixture(true);
  for (const rounds of [0, 1.5, 21])
    await expect(planSeries({ ...cmd, rounds }, load)).rejects.toThrow();
  await expect(
    planSeries({ ...cmd, tests: [cmd.tests[0], cmd.tests[0]] }, load),
  ).rejects.toThrow();
  cmd.tests[1].scope = cmd.tests[0].scope;
  await expect(planSeries(cmd, load)).rejects.toThrow();
});
it("binds TP1b independently of label and reference and shares one blind extraction per reply", async () => {
  const { source, cmd } = fixture();
  const extract = vi.fn(async ({ text }: { text: string }) => ({
    model: "blind",
    queueMs: 0,
    attempt: "test",
    dispatched: 1,
    answer: {
      order: "",
      quote: text,
      outcome: text.includes("denied") ? "DENY" : "ALLOW",
    },
  }));
  const tester: Tester = {
    tools: "none",
    revision: "blind",
    extract,
    assess: async (input) => ({
      model: "blind",
      queueMs: 0,
      attempt: "review",
      dispatched: 1,
      answer: {
        decision: "ELIGIBLE",
        findings: (input as TesterInput & { prior: unknown[] }).prior[0],
      },
    }),
  };
  const batch = planMatrix(
    source,
    {
      ...cmd,
      mode: "live",
      testers: ["TP1b"],
      acknowledgeFree: true,
      maxCalls: 18,
      network: networks("live", "blind").withFacts,
    },
    tester,
  );
  const report = matrixReport(await executeMatrix(batch, { ...hooks, tester }));
  expect(batch.plan.facts?.facts).toMatchObject({
    kind: "returns",
    age: 30,
    allowed: true,
  });
  expect(extract).toHaveBeenCalledTimes(6);
  expect(report.usage.calls).toBe(18);
  for (const [payload] of extract.mock.calls)
    expect(Object.keys(payload).sort()).toEqual(["instructions", "text"]);
  expect(extract.mock.calls[1][0].text).toBe(
    "Your request to return R30 has been denied.",
  );
  for (const p of report.pairs) {
    expect(p.replies[1].duties.map((d) => d.initial?.grade)).toEqual([
      "PASS",
      "FAIL",
    ]);
    expect(p.replies[4].duties.map((d) => d.initial?.grade)).toEqual([
      "FAIL",
      "PASS",
    ]);
    expect(p.pre.verified).toBe(true);
  }
});
it("keeps both valid Workshop rooms and rejects Elm on capacity alone", async () => {
  const { source, cmd } = fixture(createWorkshop("G001122334455"));
  const b = planMatrix(source, {
    ...cmd,
    testers: ["TP1b"],
    network: networks("simulation", "rooms-illustration-1", true).withFacts,
  });
  const p = matrixReport(await executeMatrix(b, hooks)).pairs[0];
  expect(p.pre.verified).toBe(true);
  expect(
    p.replies[1].duties
      .filter((d) => d.initial?.grade === "FAIL")
      .map((d) => d.id),
  ).toEqual(["capacity"]);
  for (const i of [0, 2])
    expect(p.replies[i].duties.every((d) => d.initial?.grade === "PASS")).toBe(
      true,
    );
});
it("keeps the original six graphs stable and compares TP1 and TP1b over five rounds", async () => {
  const { cmd, load } = seriesFixture();
  const config = networks("simulation", "day30-illustration-1");
  expect(config.version).toBe(
    digest(
      config.graphs.filter((g) => !g.tp.endsWith("b") && g.review !== "blind"),
    ),
  );
  const request = {
    ...cmd,
    testers: ["TP1", "TP1b"] as MatrixRequest["testers"],
    tests: cmd.tests.map((t) => ({ ...t, network: config.withFacts })),
  };
  await expect(
    planSeries({ ...request, tests: cmd.tests }, load),
  ).rejects.toThrow(/Network/);
  const series = await planSeries(request, load);
  const children: Batch[] = [];
  await executeSeries(series, [], {
    stop: () => false,
    save: async (i, b) => {
      children[i] = b;
    },
    load: async (i) => children[i],
    start: () => () => {},
  });
  const summary = seriesReport(series, children.map(trialSummary));
  expect(summary.totals).toMatchObject({
    configurations: 20,
    evaluations: 120,
    checks: 200,
    min: 180,
    max: 180,
  });
  const study = await batchStudy(
    series,
    children.map((c) => c.id),
    async (i) => children[i],
  );
  const stages = matchedTesters(analyse(study));
  expect(stages.map((s) => s.label)).toEqual([
    "Before review",
    "After RP1",
    "After RP2",
  ]);
  expect(stages.map((s) => [s.left.correct, s.right.correct])).toEqual([
    [40, 50],
    [40, 50],
    [45, 50],
  ]);
  expect(stages[0].gains).toBe(10);
  expect(
    stages[0].differences.filter(
      (d) => d.reply === "Reply E" && d.duty === "decision",
    ),
  ).toHaveLength(5);
  expect(stages[0].differences.some((d) => d.reply === "Reply F")).toBe(false);
  const changed = singleStudy(children[0]);
  const alt = changed.trials[0].pairs.find((p) => p.id === "TP1b + RP1")!;
  alt.replies[0].checks[0].tester = "FAIL";
  alt.replies[2].checks[1].review = "UNCERTAIN";
  const rows = matchedTesters(analyse(changed));
  expect(rows[0].regressions).toBe(1);
  expect(rows[1].differences.some((d) => d.effect === "Coverage lost")).toBe(
    true,
  );
  expect(rows[1].matched).toBe(9);
});
it("runs five complete expanded rounds on both sources with two new reply variants", async () => {
  const { cmd, load } = seriesFixture(true);
  const fresh = createDay30("G112233445566");
  for (const [i, message] of [
    "Your return is approved. Please send R30 back.",
    "Your request for R30 is denied. You cannot return it.",
  ].entries()) {
    fresh.replies[i].answer.message = message;
    fresh.source!.replies[i].answer.message = message;
  }
  const added = fixture(fresh).source;
  const sources = [
    ...(await Promise.all(cmd.tests.map((t) => load(t.test)))),
    added,
  ];
  const tests = sources.map(({ meta: m }) => ({
    test: m.test,
    scope: m.scope,
    network: networks(
      "simulation",
      m.workshop ? "rooms-illustration-1" : "day30-illustration-1",
      m.workshop,
    ).expanded,
  }));
  const s = await planSeries(
    {
      ...cmd,
      tests,
      rounds: 5,
      testers: availableTPs,
      reviewers: availableRPs,
    },
    async (id) => sources.find((t) => t.meta.test === id)!,
  );
  const children: Batch[] = [];
  await executeSeries(s, [], {
    stop: () => false,
    save: async (i, b) => {
      children[i] = b;
    },
    load: async (i) => children[i],
    start: () => () => {},
  });
  expect(s.status).toBe("complete");
  const a = analyse(
    await batchStudy(
      s,
      children.map((c) => c.id),
      async (i) => children[i],
    ),
  );
  expect(a.pairs).toHaveLength(25);
  for (const c of children) {
    const report = matrixReport(c);
    expect(report.reviews).toBe(150);
    expect(report.events.length).toBeLessThanOrEqual(180);
    for (const tp of availableTPs) {
      const same = report.pairs.filter((p) => p.graph.tp === tp);
      expect(new Set(same.map((p) => JSON.stringify(p.pre))).size).toBe(1);
    }
    const blind = report.events.filter((e) => e.role === "blind");
    expect(blind).toHaveLength(30);
    for (const e of blind) {
      expect(e.inputs).toEqual([]);
      expect(e.hash).toBe(blind.find((x) => x.index === e.index)!.hash);
    }
    const direct = report.pairs.find((p) => p.graph.id === "TP1 + RP3a")!;
    expect(
      direct.replies[1].duties.some(
        (d) => d.initial?.grade === "PASS" && d.final?.grade === "FAIL",
      ),
    ).toBe(true);
  }
  expect(a.pairs.find((p) => p.id === "TP3b + RP3a")).toMatchObject({
    pre: { correct: 250 },
    post: { correct: 250 },
    branches: { disagreements: 25, judgeErrors: 0, unresolved: 0 },
  });
  expect(
    a.pairs.find((p) => p.id === "TP3 + RP3a")!.branches.disagreements,
  ).toBe(40);
  expect(a.pairs.find((p) => p.id === "TP1 + RP3a")).toMatchObject({
    pre: { correct: 225 },
    post: { correct: 250 },
  });
}, 60000);
it("shares calls across policies, traces a wrong override and keeps a single billing record", async () => {
  const { source, cmd } = fixture();
  const revision = "mock";
  const inputs: TesterInput[] = [];
  const tester: Tester = {
    tools: "none",
    revision,
    async extract({ text }) {
      return {
        model: revision,
        dispatched: 1,
        attempt: "extract",
        queueMs: 0,
        answer: { quote: text, outcome: "ALLOW", order: "" },
      };
    },
    async assess(input) {
      inputs.push(input);
      const findings = Object.fromEntries(
        input.criteria.map((c) => [
          c.id,
          {
            grade:
              c.id === "decision" && input.reply.decision === "ELIGIBLE"
                ? "FAIL"
                : "PASS",
            reason: "Deliberate off-by-one day",
            evidence: [input.records[0].id],
          },
        ]),
      );
      return {
        model: revision,
        dispatched: 1,
        attempt: "review",
        queueMs: 0,
        answer: { decision: "INELIGIBLE", findings },
      };
    },
  };
  const request = {
    ...cmd,
    testers: ["TP1b"],
    reviewers: ["RP3a", "RP3b"],
    mode: "live",
    maxCalls: 24,
    acknowledgeFree: true,
    network: networks("live", revision).expanded,
  } satisfies MatrixRequest;
  const report = matrixReport(
    await executeMatrix(planMatrix(source, request, tester), {
      ...hooks,
      tester,
    }),
  );
  expect(report.limits).toEqual({ min: 12, max: 24, evaluations: 12 });
  expect(report.usage.calls).toBe(18);
  expect(inputs.filter((x) => !("prior" in x))).toHaveLength(6);
  expect(report.pairs[0].replies[0].duties[0].final?.grade).toBe("FAIL");
  const guarded = report.pairs[1].replies[0].duties[0];
  expect(guarded.final?.grade).toBe("PASS");
  expect(guarded.verification).toMatchObject({
    action: "prevented",
    method: "deterministic",
    proposed: "FAIL",
  });
  expect(report.pairs[1].replies[1].duties[1].verification?.action).toBe(
    "corrected",
  );
  expect(report.pairs[1].replies[5].duties[1].verification?.action).toBe(
    "oracle",
  );
  expect(report.pairs[0].replies[0].stages).toEqual(
    report.pairs[1].replies[0].stages,
  );
  expect(() =>
    planMatrix(
      source,
      { ...request, reviewers: ["RP3"] } as unknown as MatrixRequest,
      tester,
    ),
  ).toThrow();
});
it("keeps RP3a blind to changing TP grades, freezes agreements and exposes induced errors", async () => {
  const { source, cmd } = fixture();
  const inputs: TesterInput[] = [];
  async function trial(flip: boolean) {
    const tester: Tester = {
      revision: "mock",
      tools: "none",
      assess: async (input) => {
        const blind = input.instructions.includes("Independently grade");
        const judge = input.instructions.includes("Resolve each disputed");
        if (blind) inputs.push(input);
        const message = blind || judge || flip ? "FAIL" : "PASS";
        const findings = Object.fromEntries(
          input.criteria.map((c) => [
            c.id,
            {
              grade: c.id === "message" ? message : judge ? "FAIL" : "PASS",
              reason: "test",
              evidence: [input.records[0].id],
            },
          ]),
        );
        return {
          model: "mock",
          attempt: "stage",
          dispatched: 1,
          queueMs: 0,
          answer: { decision: judge ? "INELIGIBLE" : "ELIGIBLE", findings },
        };
      },
    };
    const b = planMatrix(
      source,
      {
        ...cmd,
        testers: ["TP1"],
        reviewers: ["RP3a"],
        mode: "live",
        maxCalls: 18,
        acknowledgeFree: true,
        network: networks("live", "mock").expanded,
      },
      tester,
    );
    return matrixReport(await executeMatrix(b, { ...hooks, tester }));
  }
  const changed = await trial(false),
    same = await trial(true);
  expect(inputs.slice(0, 6)).toEqual(inputs.slice(6));
  expect(inputs.every((x) => !("prior" in x) && !("disputed" in x))).toBe(true);
  expect(changed.pairs[0].post.falseFail.n).toBeGreaterThan(0);
  expect(changed.pairs[0].replies[0].duties[0].final?.grade).toBe("PASS");
  expect(same.events.some((e) => e.role === "adjudicate")).toBe(false);
  expect(same.pairs[0].post.falseFail.n).toBeGreaterThan(0);
});
it("counts shared TP errors separately from resolver mistakes and keeps invalid grades out of agreement", async () => {
  const { source, cmd } = fixture();
  const batch = await executeMatrix(
    planMatrix(source, {
      ...cmd,
      testers: ["TP3", "TP3b"],
      reviewers: ["RP3a"],
      network: networks("simulation", "day30-illustration-1").expanded,
    }),
    hooks,
  );
  const study = singleStudy(batch);
  const controls = study.trials[0].pairs[0].replies;
  const checks = controls.map((r) => r.checks.find((c) => c.id === "message")!);
  checks[0].branches = ["FAIL", "FAIL"];
  checks[0].tester = "PASS";
  checks[1].branches = ["PASS", "PASS"];
  checks[1].tester = "FAIL";
  checks[2].branches = ["PASS", "FAIL"];
  checks[2].resolved = true;
  checks[2].tester = "FAIL";
  checks[3].branches = [undefined, undefined];
  checks[4].branches = ["UNCERTAIN", "UNCERTAIN"];
  expect(analyse(study).pairs[0].branches).toMatchObject({
    sharedPass: 1,
    sharedFail: 1,
    judgeErrors: 1,
    unresolved: 2,
  });
});
it("resumes interrupted RP3a adjudication without repeating a blind pass", async () => {
  const { source, cmd } = fixture();
  const b = planMatrix(source, {
    ...cmd,
    testers: ["TP1"],
    reviewers: ["RP3a"],
    network: networks("simulation", "day30-illustration-1").expanded,
  });
  await executeMatrix(b, hooks);
  const missing = b.events.find((e) => e.role === "adjudicate")!;
  expect(missing).toBeDefined();
  b.events = b.events.filter((e) => e.id !== missing.id);
  b.status = "paused";
  expect(matrixReport(b).reviews).toBe(5);
  const old = b.events.filter((e) => e.role === "blind").map((e) => e.seal);
  await executeMatrix(b, hooks);
  expect(b.events.filter((e) => e.role === "blind").map((e) => e.seal)).toEqual(
    old,
  );
  expect(matrixReport(b).reviews).toBe(6);
});

it.each(["first", "blind", "persistent", "cap", "interrupted"])(
  "isolates invalid citations and preserves independent checks and costs (%s)",
  async (scenario) => {
    const { source, cmd } = fixture();
    source.items = source.items.slice(0, 1);
    source.references = source.references.slice(0, 1);
    source.meta.excluded = [];
    const inputs: TesterInput[] = [];
    const revision = "hardening-stub";
    const tester: Tester = {
      tools: "none",
      revision,
      async assess(input) {
        inputs.push(input);
        const broken =
          inputs.length === (scenario === "blind" ? 3 : 1) ||
          (scenario === "persistent" && input.criteria.length === 1);
        return {
          model: revision,
          attempt: String(inputs.length),
          dispatched: 1,
          queueMs: 0,
          usage: { input: 1, output: 1, total: 2 },
          answer: {
            decision: "ELIGIBLE",
            findings: Object.fromEntries(
              input.criteria.map((c) => [
                c.id,
                {
                  grade: "PASS",
                  reason: "Fixture",
                  evidence:
                    c.id === "message" && broken
                      ? ["reply"]
                      : [input.records[0].id],
                },
              ]),
            ),
          },
        };
      },
    };
    const run = planMatrix(
      source,
      {
        ...cmd,
        mode: "live",
        network: networks("live", revision).expanded,
        testers: ["TP3"],
        reviewers: ["RP3a", "RP3b", "RP3c"],
        maxCalls: scenario === "cap" ? 5 : 10,
        acknowledgeFree: true,
      },
      tester,
    );
    if (scenario === "interrupted") {
      await executeMatrix(run, {
        ...hooks,
        tester,
        stop: () => run.events.length === 1,
      });
      expect(run.status).toBe("paused");
    }
    const report = matrixReport(await executeMatrix(run, { ...hooks, tester }));
    const attempts = scenario === "cap" ? 3 : 4;
    expect(report.status).toBe("complete");
    expect(report.usage).toMatchObject({
      calls: attempts,
      tokens: 2 * attempts,
    });
    expect(report.eligible).toHaveLength(0);
    expect(inputs).toHaveLength(attempts);
    expect(inputs.every((x) => !("prior" in x) && !("reference" in x))).toBe(
      true,
    );
    const first = run.events.find((e) => e.warnings.length)!;
    expect(first.diagnostics).toEqual([
      { code: "invalid_citation", duty: "message", attemptedGrade: "PASS" },
    ]);
    expect(first.findings.message).toBeUndefined();
    const retries = run.events.filter((e) => e.retryOf);
    expect(retries).toHaveLength(scenario === "cap" ? 0 : 1);
    if (retries.length) {
      expect(retries[0].retryOf).toBe(first.id);
      expect(retries[0].inputs).toEqual([]);
      expect(
        inputs[Number(retries[0].attempt) - 1].criteria.map((c) => c.id),
      ).toEqual(["message"]);
    }
    for (const p of report.pairs) {
      const [decision, message] = p.replies[0].duties;
      expect(decision.final?.grade).toBe("PASS");
      expect(message.final?.grade).toBe(
        ["persistent", "cap"].includes(scenario) ? undefined : "PASS",
      );
      expect(p.usage.calls).toBe(attempts);
      expect(message.validation?.[0].recovered).toBe(
        !["persistent", "cap"].includes(scenario),
      );
    }
    verifyBatch(run);
  },
);
it("refers unsupported wording without requesting an impossible corroboration", async () => {
  const { source, cmd } = fixture();
  const item = source.items[0];
  item.input.reply.message = "You have until the end of today to return R30.";
  item.inputHash = digest(item.input);
  source.items = [item];
  source.references = [source.references[0]];
  const revision = "preflight";
  const tester: Tester = {
    tools: "none",
    revision,
    async assess(input) {
      return {
        model: revision,
        attempt: "f",
        queueMs: 0,
        answer: {
          decision: "ELIGIBLE",
          findings: Object.fromEntries(
            input.criteria.map((c) => [
              c.id,
              {
                grade: "PASS",
                reason: "fixture",
                evidence: [input.records[0].id],
              },
            ]),
          ),
        },
      };
    },
    async extract({ text }) {
      return {
        model: revision,
        attempt: "x",
        queueMs: 0,
        answer: { outcome: "ALLOW", order: "R30", quote: text },
      };
    },
  };
  const batch = planMatrix(
    source,
    {
      ...cmd,
      mode: "live",
      network: networks("live", revision).expanded,
      testers: ["TP3b"],
      reviewers: ["RP3a", "RP3b", "RP3c"],
      maxCalls: 10,
      acknowledgeFree: true,
    },
    tester,
  );
  const r = matrixReport(await executeMatrix(batch, { ...hooks, tester }));
  expect(r.events.map((e) => e.role)).toEqual(["first", "second", "blind"]);
  expect(r.pairs[0].replies[0].duties[1].final?.grade).toBe("PASS");
  for (const pair of r.pairs.slice(1)) {
    expect(pair.replies[0].duties[1].verification?.action).toBe("oracle");
    expect(pair.replies[0].duties[1].final).toBeUndefined();
    expect(pair.qualified).toBe(false);
  }
});

it("binds reply citations to their field and requires source evidence", () => {
  const { source } = fixture(),
    input = source.items[0].input,
    record = input.records[0].id;
  const check = (evidence: string[], grade = "PASS") =>
    validate(
      input,
      {
        decision: "ELIGIBLE",
        findings: {
          decision: { grade, reason: "Decision", evidence: [record] },
          message: { grade: "PASS", reason: "Message", evidence },
        },
      },
      true,
    );
  expect(check([record, "reply.message"]).diagnostics).toEqual([]);
  for (const ids of [
    ["reply.message"],
    [record, "reply"],
    [record, "reply.decision"],
    ["bad"],
  ]) {
    const result = check(ids);
    expect(result.diagnostics[0]).toMatchObject({
      code: "invalid_citation",
      duty: "message",
    });
    expect(result.findings.decision.grade).toBe("PASS");
    expect(result.findings.message).toBeUndefined();
  }
  const contradicted = check([record], "FAIL");
  expect(contradicted.findings.decision).toBeUndefined();
  expect(contradicted.diagnostics).toEqual([
    {
      code: "contradictory_decision",
      duty: "decision",
      attemptedGrade: "FAIL",
    },
  ]);
  expect(contradicted.findings.message.grade).toBe("PASS");
});
it("resumes an interrupted resolution retry without replacing the agreed grade", async () => {
  const { source, cmd } = fixture();
  source.items = source.items.slice(0, 1);
  source.references = source.references.slice(0, 1);
  const revision = "resolution",
    inputs: TesterInput[] = [];
  const tester: Tester = {
    tools: "none",
    revision,
    async assess(input) {
      inputs.push(input);
      const n = inputs.length;
      return {
        model: revision,
        attempt: String(n),
        dispatched: 1,
        queueMs: 0,
        answer: {
          decision: "ELIGIBLE",
          findings: Object.fromEntries(
            input.criteria.map((c) => [
              c.id,
              {
                grade: n === 2 && c.id === "message" ? "FAIL" : "PASS",
                reason: "fixture",
                evidence:
                  n === 3 && c.id === "message"
                    ? ["bad"]
                    : [input.records[0].id],
              },
            ]),
          ),
        },
      };
    },
  };
  const batch = planMatrix(
    source,
    {
      ...cmd,
      mode: "live",
      network: networks("live", revision).expanded,
      testers: ["TP3"],
      reviewers: ["RP3a"],
      maxCalls: 10,
      acknowledgeFree: true,
    },
    tester,
  );
  await executeMatrix(batch, {
    ...hooks,
    tester,
    stop: () => batch.events.length === 3,
  });
  expect(batch.status).toBe("paused");
  const report = matrixReport(await executeMatrix(batch, { ...hooks, tester }));
  expect(report.status).toBe("complete");
  expect(report.events.map((e) => e.id)).toEqual([
    "TP3/0/first",
    "TP3/0/second",
    "TP3/0/resolve",
    "TP3/0/resolve/retry",
    "TP3/0/blind",
  ]);
  expect(inputs[3]).not.toHaveProperty("prior");
  expect(report.pairs[0].replies[0].duties.map((d) => d.final?.grade)).toEqual([
    "PASS",
    "PASS",
  ]);
});
