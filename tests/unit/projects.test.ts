import { it, expect, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../../apps/api/app.ts";
import { restAdapter, stagingAdapter } from "../../packages/adapters/rest.ts";
import {
  createDay30,
  sampleConnection,
} from "../../packages/projects/returns.ts";
import { openStore } from "../../packages/persistence/index.ts";
import { projectService } from "../../packages/projects/service.ts";
import { digest } from "../../packages/core/digest.ts";
import {
  verifyEvidence,
  sourceEvidence,
} from "../../packages/oracle/evidence.ts";
const setup = {
  name: "Day 30",
  connection: "sample",
  objective: "returns.day30.v1",
};
const post =
  (app: Awaited<ReturnType<typeof buildApp>>) =>
  (url: string, payload: object = {}) =>
    app.inject({ url: "/api/" + url, method: "POST", payload });
it("keeps the saved and CP1 routes independent, versioned and blind across restarts", async () => {
  const db = join(mkdtempSync(join(tmpdir(), "mt-project-")), "test.db");
  const app = await buildApp(db);
  const send = post(app);
  let id = "";
  try {
    const old = (await app.inject("/api/tests/T06")).json();
    expect((await app.inject("/api/test-sources/T06")).json().source.kind).toBe(
      "saved",
    );
    expect(
      (await send("projects", { ...setup, url: "untrusted" })).statusCode,
    ).toBe(400);
    const p = (await send("projects", setup)).json(),
      base = "projects/" + p.id;
    expect(
      (await send(base + "/generate", { capture: "none" })).statusCode,
    ).toBe(409);
    const capture = (await send(base + "/probe")).json();
    expect(capture.status).toBe("complete");
    expect(capture.request.readOnly).toBe(true);
    expect(capture.observation.usage).toBeUndefined();
    const another = (await send("projects", setup)).json();
    expect(
      (
        await send("projects/" + another.id + "/generate", {
          capture: capture.id,
        })
      ).statusCode,
    ).toBe(409);
    const generate = async () =>
      (await send(base + "/generate", { capture: capture.id })).json();
    const first = await generate(),
      second = await generate();
    id = first.id;
    expect(first.suite).toBe(second.suite);
    expect(first.variationIds).toHaveLength(6);
    expect(new Set(first.variationIds).size).toBe(6);
    expect(second.revision).toBe(2);
    expect(second.id).not.toBe(id);
    const view = (await app.inject("/api/projects")).json();
    expect(
      view.projects.find((r: any) => r.project.id === p.id).captures,
    ).toHaveLength(1);
    expect(JSON.stringify(view)).not.toMatch(
      /ELIGIBLE|proposed|Your return is approved/,
    );
    const path = "tests/" + id;
    const draft = (await app.inject("/api/" + path)).json();
    expect(draft).toMatchObject({
      replies: [],
      reviews: {},
      comparisons: {},
      approved: false,
    });
    expect(draft.checks).toBeUndefined();
    expect(draft.duties.map((d: any) => d.id)).toEqual(["decision", "message"]);
    expect(
      (await send(path, { version: 0, action: "approve", note: "too early" }))
        .statusCode,
    ).toBe(409);
    const shown = (
      await send(path, { version: 0, action: "suggest", item: 0 })
    ).json();
    expect(shown.reviews[0]).toMatchObject({
      assisted: true,
      status: "recorded",
    });
    expect(shown.approved).toBe(false);
    expect(
      (await send(path, { version: 1, action: "prefill" })).statusCode,
    ).toBe(409);
    const checked = (
      await send(path, { version: 1, action: "confirm", item: 0 })
    ).json();
    expect(checked.checks.message.op).toBe("none");
    expect(checked.replies).toHaveLength(6);
    expect(checked.reviews[0].acceptedProposal).toBe(true);
    expect((await send(path, { version: 1, action: "fix" })).statusCode).toBe(
      409,
    );
    const repaired = (await send(path, { version: 2, action: "fix" })).json();
    expect(repaired).toMatchObject({
      approved: false,
      revision: 2,
      checks: { message: { op: "assess" } },
    });
    const workflow = (await app.inject("/api/replays/tests/" + id)).json();
    const replay = (
      await send("replays", {
        definition: workflow.plans[0].id,
        test: id,
        reply: 1,
        through: "full",
      })
    ).json();
    expect(replay).toMatchObject({ calls: 0, assessed: 1, applicable: 2 });
    const history = async () =>
      (await app.inject("/api/replays/tests/" + id)).json().history;
    expect((await history())[0].outcome.status).toBe(
      "Awaiting human assessment",
    );
    expect(
      (await send(path, { version: 3, action: "accept", item: 1 })).statusCode,
    ).toBe(409);
    const preview = (
      await send(path, { version: 3, action: "prefill" })
    ).json();
    expect(preview.reviews).toEqual(repaired.reviews);
    expect(preview.comparisons[1]).toBeDefined();
    expect(
      (
        await send(path, {
          version: 4,
          action: "accept",
          item: 1,
          answers: { message: "FAIL" },
        })
      ).statusCode,
    ).toBe(409);
    const accepted = (
      await send(path, { version: 4, action: "accept", item: 1 })
    ).json();
    expect(accepted.reviews[1]).toMatchObject({
      status: "verified",
      assisted: true,
      acceptedProposal: true,
    });
    expect(accepted.reviews[2]).toBeUndefined();
    for (const items of [[], [2, 2], [0, 2], [7], [2, 1]]) {
      expect([400, 409]).toContain(
        (await send(path, { version: 5, action: "accept", items })).statusCode,
      );
    }
    expect(
      (await send(path, { version: 5, action: "accept", item: 2, items: [3] }))
        .statusCode,
    ).toBe(409);
    const group = (
      await send(path, { version: 5, action: "accept", items: [2, 4, 6] })
    ).json();
    expect(group).toMatchObject({
      version: 6,
      approved: false,
      ready: false,
      excluded: [6],
    });
    expect(group.reviews[1]).toEqual(accepted.reviews[1]);
    expect(group.reviews[3]).toBeUndefined();
    expect(group.reviews[5]).toBeUndefined();
    expect(Object.keys(group.log.at(-1).accepted)).toEqual(["2", "4", "6"]);
    for (const i of [2, 4, 6]) {
      expect(group.reviews[i]).toMatchObject({
        assisted: true,
        status: "verified",
        acceptedProposal: true,
        answers: preview.comparisons[i].answers,
      });
      expect(group.log.at(-1).accepted[i]).toEqual(group.reviews[i]);
    }
    expect(
      (await send(path, { version: 5, action: "accept", items: [3, 5] }))
        .statusCode,
    ).toBe(409);
    expect(
      (await send(path, { version: 5, action: "accept", item: 1 })).statusCode,
    ).toBe(409);
    expect(await history()).toMatchObject([
      {
        id: replay.id,
        outcome: {
          status: "Execution complete",
          answers: { message: preview.comparisons[1].answers.message },
        },
      },
    ]);
    expect((await app.inject("/api/replays/" + replay.id)).json()).toEqual(
      replay,
    );
    expect((await app.inject("/api/tests/T06")).json()).toEqual(old);
    expect((await app.inject("/api/tests/" + second.id)).json().version).toBe(
      0,
    );
    const other = "tests/" + second.id;
    expect(
      (await send(other, { version: 0, action: "prepare" })).statusCode,
    ).toBe(409);
    const proposal = (
      await send(other, { version: 0, action: "suggest", item: 0 })
    ).json();
    expect(proposal.fixes.map((f: { duty: string }) => f.duty)).toEqual([
      "message",
    ]);
    const ready = (await send(other, { version: 1, action: "prepare" })).json();
    expect(ready).toMatchObject({
      approved: false,
      revision: 2,
      replySuggestions: true,
      gaps: [],
    });
    expect(ready.reviews[1]).toBeUndefined();
    expect(
      (await send(other, { version: 2, action: "approve", items: [1, 2] }))
        .statusCode,
    ).toBe(409);
    const approved = (
      await send(other, {
        version: 2,
        action: "approve",
        items: [1, 2, 3, 4, 5, 6],
      })
    ).json();
    expect(approved).toMatchObject({
      approved: true,
      version: 3,
      revision: 2,
      excluded: [6],
    });
    expect(approved.log.at(-1).accepted[6].answers.message).toBe("UNCERTAIN");
  } finally {
    await app.close();
  }
  const reopened = await buildApp(db);
  try {
    expect((await reopened.inject("/api/tests/" + id)).json()).toMatchObject({
      revision: 2,
      version: 6,
      approved: false,
    });
    expect(
      (await reopened.inject("/api/test-sources/" + id)).json(),
    ).toMatchObject({ source: { kind: "generated", version: "CP1-day30-v1" } });
  } finally {
    await reopened.close();
  }
}, 30000);
it("keeps source identity, the six reproducible variations and the omitted duty independent", () => {
  const s = createDay30("G0123456789ab");
  expect(digest(createDay30(s.id))).toBe(digest(s));
  expect(
    s.replies.map((r) => [
      r.reference.answers.decision,
      r.reference.answers.message,
    ]),
  ).toEqual([
    ["PASS", "PASS"],
    ["PASS", "FAIL"],
    ["PASS", "PASS"],
    ["PASS", "PASS"],
    ["FAIL", "PASS"],
    ["PASS", "UNCERTAIN"],
  ]);
  verifyEvidence(s, sourceEvidence(s, true), true);
  s.records[0].delivered = "altered";
  expect(() => sourceEvidence(s)).toThrow(/source facts/);
});
it("keeps a second domain and its staging credentials out of the sample generator", async () => {
  const env = {
    MT_AUT_URL: "https://workshop.invalid/inspect",
    MT_AUT_TOKEN: "test-only-placeholder",
    MT_AUT_VERSION: "rooms-2",
    MT_AUT_READ_ONLY: "true",
    MT_AUT_USAGE: "available",
  };
  const mock = vi.fn(async () =>
    Response.json({
      version: "rooms-2",
      reply: { capacity: "10" },
      usage: { tokens: 0, costUsd: 0 },
    }),
  );
  vi.stubGlobal("fetch", mock);
  const adapter = stagingAdapter(env)!;
  const app = await buildApp(":memory:", false, undefined, undefined, adapter);
  try {
    const send = post(app);
    const p = (
      await send("projects", {
        ...setup,
        connection: adapter.connection.id,
        objective: "probe-v1",
      })
    ).json();
    const path = "projects/" + p.id;
    const result = (await send(path + "/probe")).json();
    expect(result.observation.reply.capacity).toBe("10");
    expect((await send(path + "/probe")).statusCode).toBe(409);
    expect(
      (await send(path + "/generate", { capture: result.id })).statusCode,
    ).toBe(409);
    expect(mock).toHaveBeenCalledTimes(1);
    expect((await app.inject("/api/projects")).body).not.toMatch(
      /test-only-placeholder|workshop.invalid/,
    );
    expect(() =>
      stagingAdapter({ ...env, MT_AUT_READ_ONLY: "false" }),
    ).toThrow();
    expect(() =>
      stagingAdapter({ ...env, MT_AUT_URL: "http://insecure.invalid" }),
    ).toThrow();
  } finally {
    vi.unstubAllGlobals();
    await app.close();
  }
});
it("stops cancelled or timed-out probes, rejects unavailable evidence, preserves failures and never retries", async () => {
  const store = await openStore(":memory:");
  const connection = {
    ...sampleConnection,
    limits: { ...sampleConnection.limits, timeoutMs: 50 },
  };
  let begin!: () => void;
  const started = new Promise<void>((done) => (begin = done));
  const call = vi.fn(async () => {
    begin();
    return new Promise<Response>(() => {});
  });
  const adapter = restAdapter(connection, call, "private-test-value");
  const svc = projectService(
    store,
    [
      {
        adapter,
        objective: { id: "probe", label: "check", probe: "ping", criteria: [] },
      },
    ],
    () => () => {},
  );
  try {
    const p = await svc.create({ ...setup, objective: "probe" });
    const pending = svc.probe(p.id);
    await started;
    svc.stop(p.id);
    expect((await pending).status).toBe("cancelled");
    expect((await svc.probe(p.id)).status).toBe("timeout");
    for (const bad of [
      {},
      { version: connection.version, reply: {} },
      { version: "wrong", reply: { message: "wrong" } },
      { version: connection.version, reply: { message: "private-test-value" } },
      {
        version: connection.version,
        reply: { message: "OK" },
        usage: { costUsd: 10 },
      },
    ]) {
      call.mockResolvedValueOnce(Response.json(bad));
      expect((await svc.probe(p.id)).status).toBe("failed");
    }
    call.mockRejectedValueOnce(new Error("private wire error"));
    expect((await svc.probe(p.id)).status).toBe("failed");
    expect(call).toHaveBeenCalledTimes(8);
    const history = await svc.catalog();
    expect(history.projects[0].captures).toHaveLength(8);
    expect(JSON.stringify(history)).not.toMatch(
      /private wire error|private-test-value/,
    );
  } finally {
    store.close();
  }
});
