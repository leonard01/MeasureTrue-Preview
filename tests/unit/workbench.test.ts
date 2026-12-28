import { it, expect } from "vitest";
import { samples, validate } from "../../packages/oracle/pack.ts";
import { initial, apply, project } from "../../packages/oracle/index.ts";
import { operation, gaps, describe } from "../../packages/core/index.ts";
import { buildApp } from "../../apps/api/app.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Command } from "../../packages/contracts/index.ts";
import { createClient } from "@libsql/client";
import { pathToFileURL } from "node:url";

it("rejects a window that conflicts with the confirmed outcome or lacks evidence", () => {
  const s = samples[4],
    d = s.duties[0],
    checks = { decision: operation(d, "lte") };
  expect(describe(d, checks.decision)).toContain("at most 30 days");
  expect(describe(d, s.checks.decision)).toContain("less than 30 days");
  expect(gaps(s.duties, checks, "ELIGIBLE", s.records)).toEqual([]);
  expect(gaps(s.duties, checks, "INELIGIBLE", s.records)).toEqual(["decision"]);
  expect(gaps(s.duties, checks, "ELIGIBLE", [])).toEqual(["decision"]);
});

it("can confirm the decision alone and keep the useful question pending", () => {
  const s = samples[0];
  const judged = apply(s, initial(s), {
    version: 0,
    action: "judge",
    answers: s.expected.answers,
    evidence: ["order-17", "order-28"],
    note: "Two purchases",
  });
  const partial = apply(s, judged, {
    version: 1,
    action: "confirm",
    duty: "decision",
  });
  expect(partial.reviews[0].confirmed).toEqual(["decision"]);
  expect(project(s, partial).checks).toBeUndefined();
  const complete = apply(s, partial, {
    version: 2,
    action: "confirm",
    duty: "question",
  });
  expect(project(s, complete).gaps).toEqual(["question"]);
  expect(s.records[1].confirmedDelivered).toBe("Tuesday");
  expect(samples[1].records[1].confirmedDelivered).toBe("Wednesday");
});

it("returns no reference when a write fails inside SQLite", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "mt-write-")), "review.db");
  const app = await buildApp(path);
  const client = createClient({ url: pathToFileURL(path).href });
  try {
    await client.executeMultiple(
      "CREATE TRIGGER interrupt BEFORE INSERT ON revisions BEGIN SELECT RAISE(ABORT, 'interrupted'); END;",
    );
    const url = "/api/tests/T04";
    const failed = await app.inject({
      method: "POST",
      url,
      payload: {
        version: 0,
        action: "judge",
        answers: { decision: "ELIGIBLE" },
        evidence: ["headphones-order"],
        note: "Within window",
      },
    });
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain(samples[3].expected.reason);
    expect((await app.inject(url)).json()).toMatchObject({
      version: 0,
      comparisons: {},
      log: [],
    });
  } finally {
    client.close();
    await app.close();
  }
});

for (const [i, s] of samples.entries()) {
  it(
    s.id +
      " preserves originals, gates approval, and records a new draft after approval",
    () => {
      let state = initial(s);
      const send = (cmd: Omit<Command, "version">) =>
        (state = apply(s, state, { ...cmd, version: state.version }));
      const view = () => project(s, state);
      const note = "I verified the evidence.";
      const approve = () => send({ action: "approve", note });
      const evidence = s.records.map((r) => r.id);
      expect(view().checks).toBeUndefined();
      expect(view().replies).toEqual([]);
      expect(view().comparisons).toEqual({});
      expect(approve).toThrow();
      send({ action: "judge", note, evidence, answers: s.expected.answers });
      expect(view().comparisons[0]).toEqual(s.expected);
      expect(view().checks).toBeUndefined();
      send({ action: "confirm" });
      const repairs = [1, 0, 2, 0, 1, 3, 0, 1, 1, 0, 1, 2][i];
      expect(view().gaps).toHaveLength(repairs);
      expect(approve).toThrow();
      for (const [j, r] of s.replies.entries()) {
        const item = j + 1;
        expect(view().comparisons[item]).toBeUndefined();
        send({
          action: "judge",
          item,
          note,
          evidence,
          answers: r.reference.answers,
        });
        expect(view().comparisons[item]).toEqual(r.reference);
        expect(approve).toThrow();
        send({ action: "confirm", item });
      }
      if (repairs) {
        expect(approve).toThrow();
        const checks = Object.fromEntries(
          s.duties.map((d) => [
            d.id,
            operation(
              d,
              d.kind === "window"
                ? "lte"
                : d.kind === "decision"
                  ? "equals"
                  : "assess",
            ),
          ]),
        );
        send({ action: "edit", checks });
      }
      expect(view().excluded).toEqual(i === 5 ? [5] : []);
      expect(view().revision).toBe(repairs ? 2 : 1);
      approve();
      const saved = state;
      expect(view().approved).toBe(true);
      send({
        action: "edit",
        checks: { ...state.checks, decision: operation(s.duties[0], "none") },
      });
      expect(view().approved).toBe(false);
      expect(saved.approved).toBe(true);
      expect(view().gaps).toEqual(["decision"]);
      expect(approve).toThrow();
      expect(project(s, initial(s)).version).toBe(0);
    },
  );
}
it("fails closed on missing evidence fields or invalid bindings", () => {
  const s = structuredClone(samples[4]);
  delete s.records[0].daysSinceDelivery;
  expect(() => validate([s])).toThrow();
  const t = samples[3];
  const state = apply(t, initial(t), {
    action: "judge",
    version: 0,
    note: "Under 30",
    answers: t.expected.answers,
    evidence: [t.records[0].id],
  });
  const confirmed = apply(t, state, { action: "confirm", version: 1 });
  for (const patch of [
    { op: "lt" },
    { field: "order.secret" },
    { value: "custom" },
  ]) {
    expect(() =>
      apply(t, confirmed, {
        action: "edit",
        version: 2,
        checks: { decision: { ...t.checks.decision, ...patch } },
      }),
    ).toThrow();
  }
});
it("requires reasoned resolutions, preserves exposure and excludes uncertain answers", () => {
  const s = samples[3],
    evidence = [s.records[0].id],
    note = "See delivery date";
  let state = initial(s);
  const send = (cmd: Omit<Command, "version">) =>
    (state = apply(s, state, { ...cmd, version: state.version }));
  send({
    action: "judge",
    answers: { decision: "INELIGIBLE" },
    note,
    evidence,
  });
  expect(() => send({ action: "confirm" })).toThrow();
  send({ action: "dispute", note });
  expect(project(s, state).status).toBe("On hold");
  send({ action: "amend", answers: s.expected.answers, note, evidence });
  expect(state.reviews[0].assisted).toBe(true);
  expect(state.log[0].judgment?.answers.decision).toBe("INELIGIBLE");
  send({ action: "confirm" });
  send({
    action: "judge",
    item: 1,
    answers: { decision: "UNCERTAIN" },
    note,
    evidence,
  });
  send({ action: "confirm", item: 1, note });
  expect(project(s, state).ready).toBe(false);
});
it("commits once, rejects stale and malformed requests, hides unopened references and resumes from SQLite", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "mt-")), "review.db");
  const url = "/api/tests/T04";
  let app = await buildApp(path);
  const payload = {
    version: 0,
    action: "judge",
    answers: { decision: "ELIGIBLE" },
    evidence: ["headphones-order"],
    note: "Within 30 days",
  };
  const post = (body: object) =>
    app.inject({ method: "POST", url, payload: body });
  try {
    expect((await app.inject("/api/suite")).json()).toHaveLength(12);
    expect(
      (await app.inject("/api/openapi.json")).json().paths["/api/tests/{id}"]
        .post,
    ).toBeTruthy();
    expect(
      (await app.inject({ url, headers: { origin: "https://example.org" } }))
        .statusCode,
    ).toBe(403);
    expect((await post({ ...payload, extra: true })).statusCode).toBe(400);
    expect(
      (await post({ ...payload, evidence: ["unlisted"] })).statusCode,
    ).toBe(409);
    expect((await app.inject(url)).json().comparisons).toEqual({});
    const writes = await Promise.all([post(payload), post(payload)]);
    expect(writes.map((x) => x.statusCode).sort()).toEqual([200, 409]);
    await app.close();
    app = await buildApp(path);
    const saved = (await app.inject(url)).json();
    expect(saved.version).toBe(1);
    expect(saved.comparisons[0]).toEqual(samples[3].expected);
    expect(saved.log).toHaveLength(1);
    const after = await post({ version: 1, action: "confirm" });
    expect(after.json().replies).toHaveLength(1);
    expect(after.json().comparisons[1]).toBeUndefined();
    expect(after.body).not.toContain(samples[3].replies[0].sourceId);
  } finally {
    await app.close();
  }
});
