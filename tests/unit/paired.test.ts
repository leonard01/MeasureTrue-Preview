import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pairedReview } from "../../apps/api/paired.ts";
import { activityTracker } from "../../apps/api/activity.ts";
import { buildApp } from "../../apps/api/app.ts";
import type { Provider } from "../../apps/api/provider.ts";
import { openStore } from "../../packages/persistence/index.ts";
import { batches } from "../../packages/oracle/pack.ts";
import type { PairedCommand } from "../../packages/contracts/paired.ts";
import { blindInput, type BlindInput } from "../../packages/oracle/blind.ts";

const { pack, samples } = batches.extended;
const file = () => join(mkdtempSync(join(tmpdir(), "mt-pairs-")), "paired.db");
async function setup(beforeCall?: () => Promise<void>) {
  const store = await openStore(file());
  const calls: BlindInput[] = [];
  let mode: "normal" | "split" | "reverse" | "error" | "unsupported" = "normal";
  const provider: Provider = async (input) => {
    calls.push(input);
    if (beforeCall) await beforeCall();
    const s = samples.find((s) => s.request === input.request)!;
    const row = (answers: Record<string, string>) => ({
      answers,
      assumptions: Object.keys(answers).map((duty) => ({
        duty,
        claim: "Record evidence",
        evidence:
          mode === "unsupported" && input.replies && duty === "decision"
            ? []
            : ["policy"],
      })),
      reason: "Independent assessment",
    });
    const changed = mode === "reverse";
    const replies = s.replies.map((r) => ({ ...r.reference.answers }));
    if (changed) for (const r of replies) r.decision = "FAIL";
    if (mode === "split" && calls.filter((c) => c.replies).length % 2 === 1)
      replies[0].question = "PASS";
    const answer = input.replies
      ? { A: row(replies[0]), B: row(replies[1]) }
      : {
          expectation: row(
            changed
              ? { ...s.expected.answers, decision: "INELIGIBLE" }
              : s.expected.answers,
          ),
        };
    return {
      model: "test",
      attempt: String(calls.length),
      queueMs: 1,
      usage: { input: 6, output: 4, total: 10 },
      answer: mode === "error" && calls.length === 1 ? {} : answer,
    };
  };
  const activity = activityTracker();
  const service = pairedReview(store, provider, activity);
  async function command(
    action: PairedCommand["action"],
    ids: string[],
    key?: string,
  ) {
    const targets = (await service.report()).tests
      .filter((t) => ids.includes(t.id))
      .map(({ id, revision, version }) => ({ id, revision, version }));
    return service.submit({ action, targets, pack, key });
  }
  return {
    activity,
    store,
    service,
    calls,
    command,
    set: (value: typeof mode) => (mode = value),
  };
}
it("does not hide unsupported reply judgments behind a supported parent decision", async () => {
  const { store, service, command, set } = await setup();
  try {
    set("unsupported");
    await command("start", ["T07"]);
    await service.wait();
    const t = (await service.report()).tests[0];
    expect(t.ready).toBe(false);
    expect(t.review?.rows.find((r) => r.key === "1/decision")).toMatchObject({
      A: "UNCERTAIN",
      B: "UNCERTAIN",
      issue: true,
      linked: false,
    });
    await expect(command("approve", ["T07"])).rejects.toThrow();
  } finally {
    store.close();
  }
});
it("holds a disputed review across reloads, resumes without calls and requires separate approval", async () => {
  const { store, service, command, set, calls } = await setup();
  try {
    set("split");
    await command("start", ["T07"]);
    await service.wait();
    expect((await service.report()).baseline[0]).toMatchObject({
      profile: { id: "OP1a", version: 1 },
      matching: true,
      evidence: "Pinned match",
      attempts: 4,
      expectationCalls: 2,
      expectationTokens: 20,
      tokens: 40,
    });
    const held = (await command("hold", ["T07"])).tests[0];
    expect(held).toMatchObject({ held: true, ready: false, approved: false });
    expect((await pairedReview(store).report()).tests[0].held).toBe(true);
    await expect(command("approve", ["T07"])).rejects.toThrow();
    await expect(command("keep", ["T07"], "1/question")).rejects.toThrow();
    const resumed = (await command("resume", ["T07"])).tests[0];
    expect(resumed.held).toBe(false);
    expect(resumed.review?.open).toBe(held.review?.open);
    expect(resumed.approved).toBe(false);
    expect(calls).toHaveLength(4);
  } finally {
    store.close();
  }
});
it("saves other fixes during a recheck and drains them in order with only two concurrent calls", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let paused = false;
  const { store, service, calls, command, activity } = await setup(async () => {
    if (paused) await gate;
  });
  try {
    await command("start", ["T08", "T09", "T11", "T12"]);
    await service.wait();
    paused = true;
    await command("fix", ["T09"]);
    await command("fix", ["T08"]);
    const report = await command("fix", ["T12"]);
    expect(
      report.tests.filter((t) => t.status === "queued").map((t) => t.id),
    ).toEqual(["T08", "T12"]);
    expect(report.tests.find((t) => t.id === "T08")).toMatchObject({
      revision: 2,
      ready: false,
      approved: false,
    });
    expect(calls).toHaveLength(18);
    const progress = activity.snapshot().tasks;
    expect(progress.filter((x) => x.state === "running")).toHaveLength(2);
    expect(progress.filter((x) => x.state === "queued")).toHaveLength(10);
    expect(JSON.stringify(progress)).not.toMatch(
      /policyFacts|instructions|answers|assumptions/,
    );
    await expect(command("approve", ["T08"])).rejects.toThrow();
    await expect(command("start", ["T08"])).rejects.toThrow();
    release();
    await service.wait();
    expect(calls.slice(16).map((c) => c.request)).toEqual(
      [2, 1, 5].flatMap((i) => Array(4).fill(samples[i].request)),
    );
    const done = await service.report();
    expect(activity.snapshot().tasks.every((x) => x.state === "complete")).toBe(
      true,
    );
    expect(done.tests.filter((t) => t.ready).map((t) => t.id)).toEqual([
      "T08",
      "T09",
      "T12",
    ]);
    expect(done.metrics.approved).toBe(0);
  } finally {
    release();
    await service.wait();
    store.close();
  }
}, 30000);
it("runs two separate passes, blocks group approval on gaps and rechecks only the amended draft", async () => {
  const { store, service, calls, command } = await setup();
  try {
    await command(
      "start",
      samples.map((s) => s.id),
    );
    await service.wait();
    const report = await service.report();
    expect(report.metrics).toMatchObject({
      judgments: 42,
      agreement: 42,
      gaps: 5,
      attempts: 24,
      tokens: 240,
      approved: 0,
      meanRounds: null,
    });
    for (const s of samples) {
      for (const phase of ["expectation", "replies"] as const)
        expect(
          calls.filter(
            (c) =>
              c.request === s.request && !!c.replies === (phase === "replies"),
          ),
        ).toEqual([blindInput(s, phase), blindInput(s, phase)]);
      expect(await store.read(s)).toMatchObject({
        version: 0,
        approved: false,
        reviews: {},
        log: [],
      });
    }
    await expect(command("approve", ["T07", "T08"])).rejects.toThrow();
    expect((await store.read(samples[0])).version).toBe(0);
    await command("fix", ["T08"]);
    await service.wait();
    expect(calls).toHaveLength(28);
    expect(calls.slice(-4).every((c) => c.request === samples[1].request)).toBe(
      true,
    );
    expect((await store.read(samples[1])).approved).toBe(false);
    await expect(
      service.submit({
        action: "approve",
        pack,
        targets: [{ id: "T08", revision: 1, version: 0 }],
      }),
    ).rejects.toThrow();
    const approved = await command("approve", ["T07", "T08"]);
    expect(approved.metrics).toMatchObject({
      approved: 2,
      accepted: 1,
      interventions: 1,
      meanRounds: 1.5,
      meanTokens: 60,
    });
    expect((await store.read(samples[1])).reviews[1].assisted).toBe(true);
    expect(calls).toHaveLength(28);
  } finally {
    store.close();
  }
}, 30000);
it("retains split judgments, applies the supplied reason and lets a human stop a reversal", async () => {
  const { store, service, calls, command, set } = await setup();
  try {
    set("split");
    await command("start", ["T07"]);
    await service.wait();
    expect((await service.report()).metrics).toMatchObject({
      agreement: 5,
      conflicts: 1,
    });
    await expect(command("approve", ["T07"])).rejects.toThrow();
    set("normal");
    await command("A", ["T07"], "1/question");
    await service.wait();
    const r = (await service.report()).tests[0];
    expect(r.review?.rows.find((x) => x.key === "1/question")).toMatchObject({
      reversal: true,
      draft: "PASS",
      reason: "Independent assessment",
    });
    expect(calls).toHaveLength(8);
    await command("keep", ["T07"], "1/question");
    const report = await command("approve", ["T07"]);
    expect(report.metrics).toMatchObject({
      declined: 1,
      accepted: 1,
      meanRounds: 2,
    });
    expect((await store.read(samples[0])).reviews[1].answers.question).toBe(
      "PASS",
    );
  } finally {
    store.close();
  }
}, 30000);
it("groups dependent decision grades and recomputes them after a change", async () => {
  const { store, service, command, set } = await setup();
  try {
    set("reverse");
    await command("start", ["T07"]);
    await service.wait();
    const r = (await service.report()).tests[0].review!;
    expect(r.open).toBe(1);
    expect(r.rows.filter((x) => x.linked)).toHaveLength(2);
    await command("A", ["T07"], "0/decision");
    await service.wait();
    expect((await service.report()).tests[0].ready).toBe(true);
    await command("approve", ["T07"]);
    expect((await store.read(samples[0])).reviews[2].answers.decision).toBe(
      "FAIL",
    );
  } finally {
    store.close();
  }
}, 30000);
it("withholds incomplete pairs, resumes only missing calls and never approves automatically", async () => {
  const { store, service, command, set, calls } = await setup();
  try {
    set("error");
    await command("start", ["T07"]);
    await service.wait();
    expect((await service.report()).tests[0]).toMatchObject({
      review: null,
      status: "incomplete",
      ready: false,
    });
    await expect(command("approve", ["T07"])).rejects.toThrow();
    await command("start", ["T07"]);
    await service.wait();
    expect(calls).toHaveLength(5);
    expect((await service.report()).tests[0]).toMatchObject({
      ready: true,
      approved: false,
    });
  } finally {
    store.close();
  }
}, 30000);
it("guards old approval routes, rejects fabricated results and keeps starter review separate", async () => {
  const app = await buildApp(file(), false, async () => {
    throw Error("No live calls");
  });
  try {
    for (const [url, payload] of [
      ["/api/tests/T07", { version: 0, action: "approve" }],
      [
        "/api/flows/demo",
        {
          pack,
          action: "preview",
          targets: [{ id: "T07", version: 0, revision: 1 }],
        },
      ],
    ] as const) {
      const r = await app.inject({ method: "POST", url, payload });
      expect(r.json().message).toMatch(/two-pass/);
    }
    const r = await app.inject({
      method: "POST",
      url: "/api/paired",
      payload: {
        action: "approve",
        pack,
        targets: [{ id: "T07", version: 0, revision: 1 }],
        approved: true,
      },
    });
    expect(r.statusCode).toBe(400);
    expect(
      (await app.inject("/api/paired"))
        .json()
        .tests.map((t: { id: string }) => t.id),
    ).toEqual(samples.map((s) => s.id));
  } finally {
    await app.close();
  }
}, 30000);
