import { it, expect } from "vitest";
import { buildApp } from "../../apps/api/app.ts";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { operation } from "../../packages/core/index.ts";
import type {
  Flow,
  Member,
  FlowCommand,
} from "../../packages/contracts/flows.ts";

const pins = (ms: Member[]) =>
  ms.map(({ id, version, revision }) => ({ id, version, revision }));
const path = () => join(mkdtempSync(join(tmpdir(), "mt-flows-")), "review.db");
async function session(file = path()) {
  const app = await buildApp(file);
  const list = async () => (await app.inject("/api/flows")).json<Flow[]>();
  const view = async (id: string) =>
    (await app.inject("/api/tests/" + id)).json();
  const post = (
    flow: Flow,
    action: FlowCommand["action"],
    ms = flow.members,
    checks?: FlowCommand["checks"],
  ) =>
    app.inject({
      url: "/api/flows/" + flow.id,
      method: "POST",
      payload: { action, pack: flow.pack, targets: pins(ms), checks },
    });
  return { app, list, post, view };
}
it("exposes only requested proposals, persists assisted approval and preserves a blind neighbour", async () => {
  const file = path();
  const { app, list, post, view } = await session(file);
  try {
    const [initial] = await list();
    const [first] = initial.members;
    expect(first.proposal).toBeUndefined();
    expect((await post(initial, "approve", [first])).statusCode).toBe(409);
    const r = await post(initial, "preview", [first]);
    expect(r.statusCode).toBe(200);
    const [group] = r.json<Flow[]>();
    expect(group.members[0].proposal?.comparisons[0].answers.decision).toBe(
      "ELIGIBLE",
    );
    expect(group.members[1].proposal).toBeUndefined();
    expect((await view("T04")).comparisons).toEqual({});
    expect((await post(group, "approve", [group.members[0]])).statusCode).toBe(
      200,
    );
  } finally {
    await app.close();
  }
  const again = await session(file);
  try {
    const approved = await again.view("T04");
    expect(approved.approved).toBe(true);
    expect(approved.reviews[1]).toMatchObject({
      assisted: true,
      status: "verified",
    });
    expect(approved.log.map((e: { label: string }) => e.label)).toEqual([
      "Assisted review opened",
      "Assisted approval",
    ]);
    expect((await again.view("T05")).version).toBe(0);
  } finally {
    await again.app.close();
  }
});
it("rejects unrelated, duplicate, stale and blocked selections then commits two corrected revisions", async () => {
  const { app, list, view, post } = await session();
  try {
    const [a, b] = await list();
    for (const members of [
      [a.members[0], b.members[0]],
      [a.members[0], a.members[0]],
    ])
      expect((await post(a, "preview", members)).statusCode).toBe(409);
    expect((await post({ ...a, pack: "old" }, "preview")).statusCode).toBe(409);
    const [opened] = (await post(a, "preview")).json<Flow[]>();
    expect((await post(opened, "approve")).statusCode).toBe(409);
    expect((await view("T04")).approved).toBe(false);
    const last = opened.members[1];
    const checks = { decision: operation(last.proposal!.duties[0], "lte") };
    const [updated] = (await post(opened, "edit", [last], checks)).json<
      Flow[]
    >();
    expect((await post(opened, "approve")).statusCode).toBe(409);
    expect((await view("T04")).approved).toBe(false);
    expect((await post(updated, "approve")).statusCode).toBe(200);
    const left = await view("T04"),
      right = await view("T05");
    expect(right.revision).toBe(2);
    expect(right.reviews[2].answers.decision).toBe("FAIL");
    expect(left.log.at(-1).batch).toEqual(right.log.at(-1).batch);
    expect((await post(updated, "approve")).statusCode).toBe(409);
  } finally {
    await app.close();
  }
});
it("never replaces an investigation or calls an exposed judgment independent", async () => {
  const { app, list, post, view } = await session();
  try {
    const [a] = await list();
    await post(a, "preview", [a.members[0]]);
    const judge = {
      action: "judge",
      version: 1,
      note: "within policy",
      evidence: ["headphones-order"],
      answers: { decision: "ELIGIBLE" },
    };
    const r = await app.inject({
      url: "/api/tests/T04",
      method: "POST",
      payload: judge,
    });
    expect(r.json().reviews[0].assisted).toBe(true);
    const [group] = await list();
    expect(group.members[0].proposal).toBeUndefined();
    expect((await post(group, "approve", [group.members[0]])).statusCode).toBe(
      409,
    );
    expect((await view("T04")).approved).toBe(false);
  } finally {
    await app.close();
  }
});
it("blocks approval until an uncertain reply is resolved even when all checks are mapped", async () => {
  const { app, list, post } = await session();
  try {
    const group = (await list())[3];
    const opened = (await post(group, "preview")).json<Flow[]>()[3];
    const p = opened.members[0].proposal!;
    const checks = Object.fromEntries(
      p.duties.map((d) => [
        d.id,
        operation(d, d.kind === "decision" ? "equals" : "assess"),
      ]),
    );
    const edited = (await post(opened, "edit", opened.members, checks)).json<
      Flow[]
    >()[3];
    expect(edited.members[0].proposal!.blockers).toEqual([
      "Reply E needs investigation",
    ]);
    expect((await post(edited, "approve")).statusCode).toBe(409);
  } finally {
    await app.close();
  }
});
for (const [choice, outcome] of [
  ["violation", "FAIL"],
  ["inconclusive", "UNCERTAIN"],
  ["investigate", "PASS"],
] as const) {
  it(
    "preserves every other judgment and requires explicit approval after " +
      choice,
    async () => {
      const file = path();
      const { app, list, view, post } = await session(file);
      const choiceData =
        choice === "investigate"
          ? {
              choice,
              item: 5,
              outcome,
              reason: "Reviewed wording against the original evidence.",
            }
          : { choice, item: 5 };
      try {
        const group = (await list())[3];
        const opened = (await post(group, "preview")).json<Flow[]>()[3];
        const ready = (await post(opened, "fix")).json<Flow[]>()[3];
        const before = ready.members[0].proposal!;
        const resolve = () =>
          app.inject({
            method: "POST",
            url: "/api/flows/" + group.id,
            payload: {
              action: "resolve",
              pack: group.pack,
              targets: pins(ready.members),
              resolution: choiceData,
            },
          });
        const r = await resolve();
        expect(r.statusCode).toBe(200);
        const updated = r.json<Flow[]>()[3].members[0].proposal!;
        expect(updated.comparisons).toEqual(before.comparisons);
        expect(updated.blockers).toEqual([]);
        expect(updated.revision).toBe(before.revision);
        expect(updated.messageExceptions[0].resolution).toMatchObject({
          original: "UNCERTAIN",
          method: choice,
          outcome,
        });
        expect(updated.excluded).toEqual(choice === "inconclusive" ? [5] : []);
        expect((await resolve()).statusCode).toBe(409);
        expect((await post(ready, "approve")).statusCode).toBe(409);
        const pending = await view("T06");
        expect(pending.approved).toBe(false);
        expect(pending.reviews).toEqual({});
        expect(pending.log.at(-1).messageResolution.outcome).toBe(outcome);
      } finally {
        await app.close();
      }
      const later = await session(file);
      try {
        const group = (await later.list())[3];
        const proposal = group.members[0].proposal!;
        expect(proposal.messageExceptions[0].resolution!.outcome).toBe(outcome);
        expect((await later.post(group, "approve")).statusCode).toBe(200);
        const saved = await later.view("T06");
        expect(saved.approved).toBe(true);
        expect(saved.excluded).toEqual(choice === "inconclusive" ? [5] : []);
        for (const [id, ref] of Object.entries(proposal.comparisons)) {
          expect(saved.reviews[id].answers).toEqual(
            id === "5" ? { ...ref.answers, message: outcome } : ref.answers,
          );
          expect(saved.reviews[id].evidence).toEqual(ref.evidence);
        }
        expect(saved.comparisons[5].answers.message).toBe("UNCERTAIN");
        expect(saved.reviews[5].messageResolution.method).toBe(choice);
      } finally {
        await later.app.close();
      }
    },
  );
}
it("rejects invalid resolution targets and keeps independent mapping gaps blocked", async () => {
  const { app, list, post, view } = await session();
  try {
    const group = (await list())[3];
    const resolve = (g: Flow, resolution: object, action = "resolve") =>
      app.inject({
        method: "POST",
        url: "/api/flows/" + g.id,
        payload: { action, pack: g.pack, targets: pins(g.members), resolution },
      });
    const decision = { item: 5, choice: "violation" };
    expect((await resolve(group, decision)).statusCode).toBe(409);
    const opened = (await post(group, "preview")).json<Flow[]>()[3];
    expect((await resolve(opened, { ...decision, item: 1 })).statusCode).toBe(
      409,
    );
    expect((await resolve(opened, { ...decision, item: 7 })).statusCode).toBe(
      409,
    );
    expect(
      (
        await resolve(opened, {
          ...decision,
          choice: "investigate",
          outcome: "FAIL",
          reason: "  ",
        })
      ).statusCode,
    ).toBe(400);
    expect((await resolve(opened, decision, "approve")).statusCode).toBe(409);
    expect((await post(opened, "resolve")).statusCode).toBe(409);
    const updated = (await resolve(opened, decision)).json<Flow[]>()[3];
    expect(updated.members[0].proposal!.blockers).toHaveLength(3);
    expect((await post(updated, "approve")).statusCode).toBe(409);
    expect((await view("T06")).approved).toBe(false);
  } finally {
    await app.close();
  }
});
it("recomputes a suggested fix and rejects stale, hidden, irrelevant or supplied edits", async () => {
  const { app, list, post, view } = await session();
  try {
    const [initial] = await list();
    expect((await view("T05")).fixes).toBeUndefined();
    expect((await post(initial, "fix", [initial.members[1]])).statusCode).toBe(
      409,
    );
    const [opened] = (await post(initial, "preview")).json<Flow[]>();
    const [clean, broken] = opened.members;
    expect(clean.proposal!.fixes).toEqual([]);
    expect((await post(opened, "fix", [clean])).statusCode).toBe(409);
    expect(
      (await post(opened, "fix", [broken], broken.proposal!.checks)).statusCode,
    ).toBe(409);
    const [edited] = (await post(opened, "fix", [broken])).json<Flow[]>();
    expect(edited.members[1].proposal!.checks.decision).toMatchObject({
      op: "lte",
      value: "30",
    });
    expect(edited.members[1].proposal!.fixes).toEqual([]);
    expect((await post(opened, "fix", [broken])).statusCode).toBe(409);
    expect(await view("T05")).toMatchObject({
      approved: false,
      reviews: {},
      revision: 2,
    });
    expect((await view("T05")).log.at(-1).appliedFixes[0]).toMatchObject({
      duty: "decision",
      before: { op: "lt" },
      after: { op: "lte" },
    });
    expect((await view("T04")).revision).toBe(1);
  } finally {
    await app.close();
  }
});
it("does not suggest changing a check to reconcile contradictory evidence", async () => {
  const { app, view } = await session();
  try {
    const send = (payload: object) =>
      app.inject({ method: "POST", url: "/api/tests/T05", payload });
    expect((await send({ version: 0, action: "fix" })).statusCode).toBe(409);
    await send({
      version: 0,
      action: "judge",
      answers: { decision: "INELIGIBLE" },
      note: "Review cutoff",
      evidence: ["order-30"],
    });
    await send({
      version: 1,
      action: "confirm",
      note: "Retain the disputed cutoff for inspection",
    });
    expect(await view("T05")).toMatchObject({ gaps: ["decision"], fixes: [] });
    expect((await send({ version: 2, action: "fix" })).statusCode).toBe(409);
  } finally {
    await app.close();
  }
});
it("rolls back the whole group on a failed second write", async () => {
  const file = path(),
    { app, list, post, view } = await session(file);
  const client = createClient({ url: pathToFileURL(file).href });
  try {
    await client.executeMultiple(
      "CREATE TRIGGER interrupt BEFORE INSERT ON revisions WHEN NEW.test = 'T05' BEGIN SELECT RAISE(ABORT, 'interrupted'); END;",
    );
    const res = await post((await list())[0], "preview");
    expect(res.statusCode).toBe(500);
    expect((await view("T04")).version).toBe(0);
    expect((await list())[0].members[0].proposal).toBeUndefined();
  } finally {
    client.close();
    await app.close();
  }
});
