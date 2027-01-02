import { it, expect } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import { buildApp } from "../../apps/api/app.ts";
import { saveExample, scriptedRecheck } from "../trace-fixture.ts";
import type { Review } from "../../packages/oracle/inventory-review.ts";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import { inspectHistory } from "../../packages/oracle/inventory-review.ts";
import { applyEdits } from "../../packages/oracle/inventory-edits.ts";
import type { EditEvent } from "../../packages/contracts/inventory-edits.ts";
const extra = {
  kind: "add",
  requirement: "Give a cancellation reference in the reply.",
  basis: "response",
  boundary: "At the final reply",
  recovery: "",
} as const;
async function sandbox() {
  const db = join(mkdtempSync(join(tmpdir(), "inventory-edit-")), "test.db");
  await saveExample(db);
  let app = await buildApp(db, false, undefined, scriptedRecheck());
  const url = (key = "I05-A") => "/api/inventory/oracle/" + key;
  const get = async (key?: string): Promise<Review> =>
    (await app.inject(url(key))).json();
  const post = async (payload: object, key?: string) =>
    app.inject({ url: url(key), method: "POST", payload });
  const edit = (r: Review, e: object, key?: string) =>
    post(
      {
        scope: r.expectationScope,
        version: r.draft!.version,
        action: "edit-expectations",
        approved: !!r.expectation,
        edit: e,
      },
      key,
    );
  const approve = (r: Review, acceptChallenges = false) =>
    post({
      scope: r.expectationScope,
      version: r.draft!.version,
      action: "approve-expectations",
      pin: r.recheck?.expectationPin,
      acceptChallenges,
    });
  const result = (r: Review) =>
    post({ scope: r.scope, version: r.version, action: "approve" });
  return {
    get,
    post,
    edit,
    approve,
    result,
    close: () => app.close(),
    restart: async () => {
      await app.close();
      app = await buildApp(db, false, undefined, scriptedRecheck());
    },
  };
}
it("persists one shared draft, rejects stale and duplicate submissions and binds execution references to changed rules", async () => {
  const s = await sandbox();
  try {
    const initial = await s.get();
    const disputed = await s.edit(initial, {
      kind: "dispute",
      id: "cancel",
      reason: "Incorrect verification condition",
    });
    expect(disputed.statusCode, disputed.body).toBe(200);
    const draft: Review = disputed.json();
    expect(draft.draft!.disputes).toHaveLength(1);
    expect((await s.approve(initial)).statusCode).toBe(409);
    expect((await s.approve(draft)).statusCode).toBe(409);
    expect((await s.edit(initial, extra)).statusCode).toBe(409);
    expect((await s.edit(draft, { ...extra, basis: "bogus" })).statusCode).toBe(
      409,
    );
    expect(
      (await s.edit(draft, { ...extra, requirement: " " })).statusCode,
    ).toBe(400);
    const change = {
      ...extra,
      kind: "amend",
      id: "cancel",
      requirement: "Cancel the entire order before replying.",
      basis: "cancel",
    };
    const amended = await s.edit(draft, change);
    expect(amended.statusCode, amended.body).toBe(200);
    expect(amended.json().draft.disputes).toEqual([]);
    const added = await s.edit(amended.json(), extra);
    expect(added.statusCode, added.body).toBe(200);
    const revision: Review = added.json();
    expect(revision.rows).toHaveLength(7);
    expect((await s.edit(revision, extra)).statusCode).toBe(409);
    expect(revision.rows.filter((r) => r.manual).map((r) => r.id)).toEqual([
      "cancel",
      "extra-3",
    ]);
    expect(revision.rows[0].comparison).toBeUndefined();
    expect(revision.seal).not.toBe(initial.seal);
    for (let n = 0; n < 80 && (await s.get()).recheck?.state === "running"; n++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    const evaluated = await s.get();
    expect(evaluated.recheck?.state, evaluated.recheck?.problem).toBe(
      "complete",
    );
    expect(evaluated.recheck?.completed).toBe(42);
    expect(evaluated.recheck?.rows.map((r) => r.id)).toEqual([
      "cancel",
      "message",
      "extra-3",
    ]);
    expect(evaluated.rows[0].decision).toBe("PASS");
    expect(evaluated.rows.at(-1)?.decision).toBe("UNRESOLVED");
    expect((await s.approve(evaluated)).statusCode).toBe(409);
    await s.restart();
    for (const key of ["A", "B", "C", "D", "E", "F", "G", "H", "I"]) {
      const other = await s.get("I05-" + key);
      expect(other.expectationScope).toBe(revision.expectationScope);
      expect(other.plan.rules.at(-1)!.requirement).toBe(extra.requirement);
      expect(other.approved).toBe(false);
    }
    expect((await s.get("I04-A")).draft?.version).toBe(0);
    expect((await s.approve(revision, true)).statusCode).toBe(409);
    const grouped = await s.approve(evaluated, true);
    expect(grouped.statusCode, grouped.body).toBe(200);
    const approved: Review = grouped.json();
    expect(approved.approved).toBe(false);
    expect(approved.expectation?.plan.rules).toHaveLength(7);
    expect(
      (await s.edit(revision, { kind: "keep", id: "cancel" })).statusCode,
    ).toBe(409);
    expect((await s.result(approved)).statusCode).toBe(409);
    const voted = await s.post({
      scope: approved.scope,
      version: 0,
      action: "revise",
      changes: [{ id: "extra-3", grade: "FAIL" }],
    });
    expect(voted.statusCode, voted.body).toBe(200);
    const pinned = await s.result(voted.json());
    expect(pinned.statusCode, pinned.body).toBe(200);
    expect(pinned.json().reference.decisions.at(-1)).toMatchObject({
      id: "extra-3",
      grade: "FAIL",
      citations: ["Response"],
    });
    expect((await s.get("I05-B")).approved).toBe(false);
    const reopened = await s.edit(pinned.json(), {
      kind: "restore",
      id: "extra-3",
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect(reopened.json().approved).toBe(false);
    expect(reopened.json().expectation).toBeUndefined();
    expect((await s.get("I05-F")).expectation).toBeUndefined();
    expect((await s.result(approved)).statusCode).toBe(409);
  } finally {
    await s.close();
  }
});
it("resolves disputes individually, preserves evidence requirements, restores originals and protects the last check", () => {
  const cap = prepareHistory(inventoryQueue.find((i) => i.key === "I05-F")!);
  const raw = inspectHistory(cap);
  const events: EditEvent[] = [];
  const apply = (edit: EditEvent["edit"]) => {
    events.push({ edit, at: events.length });
    return applyEdits(raw, cap, events).inspection;
  };
  apply({ kind: "dispute", id: "stock", reason: "Outside scope" });
  apply({ kind: "dispute", id: "post", reason: "Needs clarification" });
  expect(apply({ kind: "exclude", id: "stock" }).draft!.disputes).toHaveLength(
    1,
  );
  expect(apply({ kind: "keep", id: "post" }).draft!.disputes).toEqual([]);
  expect(apply({ kind: "restore", id: "stock" }).plan.rules).toEqual(
    raw.plan.rules,
  );
  const edited = apply({ ...extra, kind: "amend", id: "post" });
  expect(edited.rows.find((r) => r.id === "post")?.gap).toBeTruthy();
  expect(apply({ kind: "restore", id: "post" }).draft!.manual).toEqual([]);
  const other = prepareHistory(inventoryQueue.find((i) => i.key === "I01-A")!);
  expect(() =>
    applyEdits(inspectHistory(other), other, [
      {
        at: 0,
        edit: { kind: "dispute", id: "quantity", reason: "Outside scope" },
      },
      { at: 1, edit: { kind: "exclude", id: "quantity" } },
    ]),
  ).toThrow();
});

it("gates the five new pairs on independent review then separate human decisions", async () => {
  const s = await sandbox();
  try {
    for (const key of ["I06-A", "I07-A", "I08-A", "I09-A", "I10-A"]) {
      const start = await s.get(key);
      expect(start.recheck?.state).toBe("ready");
      expect(start.recheck?.planned).toBe(14);
      expect(start.approved).toBe(false);
      const shared = { scope: start.expectationScope, version: 0 };
      expect(
        (await s.post({ ...shared, action: "approve-expectations" }, key))
          .statusCode,
      ).toBe(409);
      if (key !== "I06-A") continue;
      const response = await s.post(
        { ...shared, action: "retry-reverification" },
        key,
      );
      expect(response.statusCode, response.body).toBe(200);
      let t: Review = response.json();
      for (let i = 0; i < 50 && t.recheck?.state === "running"; i++)
        t = await s.get(key);
      expect(t.recheck?.state).toBe("complete");
      expect(t.recheck?.rows).toHaveLength(2);
      const approved = await s.post(
        {
          ...shared,
          action: "approve-expectations",
          pin: t.recheck?.expectationPin,
        },
        key,
      );
      expect(approved.statusCode, approved.body).toBe(200);
      expect(approved.json().approved).toBe(false);
      const other = await s.get("I06-B");
      expect(other.expectation?.scope).toBe(start.expectationScope);
      expect(other.approved).toBe(false);
      expect(other.onHold).toBe(true);
    }
  } finally {
    await s.close();
  }
}, 25000);
