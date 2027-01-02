import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../packages/persistence/index.ts";
import { buildApp } from "../../apps/api/app.ts";
import { samples } from "../../packages/oracle/pack.ts";
import { apply, initial } from "../../packages/oracle/index.ts";
import {
  workflows,
  executeReplay,
  replayOutcome,
  definitions,
  definition,
  snapshot,
  inspectReplay,
} from "../../packages/execution/replay.ts";
import { check } from "../../packages/core/replay.ts";
import type { Rule } from "../../packages/contracts/replay.ts";
import { operation } from "../../packages/core/index.ts";
import { digest } from "../../packages/core/digest.ts";
const file = () => join(mkdtempSync(join(tmpdir(), "mt-replay-")), "test.db");
const t = samples[0];
function prepared(t = samples[0]) {
  let state = initial(t);
  for (const [item, reference] of [
    t.expected,
    ...t.replies.map((r) => r.reference),
  ].entries()) {
    state = apply(t, state, {
      action: "judge",
      item,
      version: state.version,
      answers: reference.answers,
      note: "Verified",
      evidence: t.records.map((r) => r.id),
    });
    state = apply(t, state, {
      action: "confirm",
      item,
      version: state.version,
    });
  }
  return apply(t, state, { action: "fix", version: state.version });
}
it("keeps Oracle decisions out of execution grades and scopes them to the reply and evidence", () => {
  const state = prepared();
  const f = snapshot(t, state);
  const plan = definitions(t, state, f)[0];
  const run = executeReplay(plan, f, {
    test: t.id,
    reply: 3,
    through: "full",
    definition: plan.id,
  });
  const current = structuredClone(f);
  expect(replayOutcome(run, current)).toMatchObject({
    status: "Execution complete",
    answers: { question: "FAIL" },
  });
  current.reviews[3].answers.question = "UNCERTAIN";
  expect(replayOutcome(run, current)).toMatchObject({
    status: "Execution complete",
    answers: { question: "UNCERTAIN" },
    pending: [],
  });
  current.reviews[3].status = "disputed";
  expect(replayOutcome(run, current).status).toBe("Awaiting human assessment");
  current.basis.evidenceHash = "changed";
  expect(replayOutcome(run, current)).toMatchObject({
    archived: true,
    pending: [],
    answers: { question: "FAIL" },
  });
  expect(inspectReplay(run).assessed).toBe(1);
});
it("evaluates nested groups without turning unknown evidence into a pass", () => {
  const d = t.duties[0],
    same = t.checks.decision,
    different = operation(d, "different");
  const context = {
    records: t.records,
    decision: "ELIGIBLE",
    reply: { decision: "ELIGIBLE" },
  };
  const rule: Rule = {
    op: "ALL",
    children: [
      { op: "NONE", children: [different] },
      { op: "ANY", children: [same, different] },
    ],
  };
  expect(check(d, rule, context).grade).toBe("PASS");
  expect(check(d, rule, { ...context, decision: "INELIGIBLE" }).grade).toBe(
    "FAIL",
  );
  expect(check(d, rule, { ...context, reply: {} }).status).toBe("Missing");
  expect(check(d, { op: "ALL", children: [] }, context).status).toBe("Blocked");
  const human = operation(t.duties[1], "assess");
  expect(
    check(
      t.duties[1],
      { op: "NONE", children: [human] },
      { ...context, reply: t.replies[0].answer },
    ).status,
  ).toBe("Inconclusive");
});
it("versions T01 edits and isolates text signals, assessments, bindings and per-reply confirmations", async () => {
  const path = file(),
    store = await openStore(path);
  const draft = prepared(),
    state = apply(t, draft, {
      action: "approve",
      note: "Approved",
      version: draft.version,
    });
  const p = snapshot(t, state).basis.pin;
  await store.saveRows([
    { pack: p.pack, test: p.id, version: p.version, state },
  ]);
  const api = await buildApp(path),
    engine = workflows(store, samples);
  const post = (path: string, payload: object) =>
    api.inject({ url: "/api/replays/" + path, method: "POST", payload });
  try {
    const [base] = (await engine.open(t.id)).plans;
    const create = (question: Rule) => ({
      schemaVersion: "assertions-v2",
      test: t.id,
      parent: base.id,
      rules: { ...base.rules, question },
    });
    const keyword = {
      field: "reply.question",
      op: "contains",
      value: "Tuesday",
    };
    expect(
      (await post("drafts", create({ op: "NONE", children: [] }))).statusCode,
    ).toBe(400);
    expect(
      (await post("drafts", create({ ...keyword, field: "reply.decision" })))
        .statusCode,
    ).toBe(409);
    expect(
      (await post("drafts", { ...create(keyword), schemaVersion: "wrong" }))
        .statusCode,
    ).toBe(400);
    const response = await post("drafts", create(keyword));
    expect(response.statusCode).toBe(200);
    const text = response.json();
    const grouped = await post(
      "drafts",
      create({
        op: "ALL",
        children: [
          base.rules.question,
          { op: "NONE", children: [{ ...keyword, value: "unrelated" }] },
        ],
      }),
    );
    expect(grouped.statusCode).toBe(200);
    const group = grouped.json();
    expect((await engine.open(t.id)).approvals[group.id][0]).toMatchObject({
      decision: "Oracle approval retained",
      question: "Review required",
    });
    for (const reply of [1, 3]) {
      const cmd = {
        test: t.id,
        definition: base.id,
        reply,
        through: "full" as const,
      };
      const corrected = await engine.run(cmd);
      expect(corrected.obligations[1].grade).toBeUndefined();
      const literal = await engine.run({ ...cmd, definition: text.id });
      const want = reply === 1 ? "PASS" : "FAIL";
      expect(literal.obligations[1]).toMatchObject({
        reference: want,
        signal: reply === 1 ? "FAIL" : "PASS",
        scored: false,
      });
      expect(literal.assessed).toBe(1);
      const r = await engine.run({ ...cmd, definition: group.id });
      const assessed = await post("assessments", {
        run: r.id,
        grade: want,
        duty: "question",
        reason:
          reply === 1
            ? "Order number distinguishes the records."
            : "Both orders arrived on Tuesday.",
      });
      expect(assessed.statusCode).toBe(404);
      expect(replayOutcome(r)).toMatchObject({
        status: "Execution complete",
        answers: { question: want },
      });
      expect((await engine.inspect(r.id)).assessed).toBe(1);
      expect(
        (await post("confirmations", { run: r.id, duty: "question" }))
          .statusCode,
      ).toBe(409);
      expect(
        (await post("confirmations", { run: r.id, duty: "decision" }))
          .statusCode,
      ).toBe(200);
    }
    const before = await engine.open(t.id);
    expect(before.approvals[group.id].map((a) => a.decision)).toEqual([
      "Confirmed in replay",
      "Oracle approval retained",
      "Confirmed in replay",
    ]);
    expect(before.approvals[group.id].map((a) => a.question)).toEqual(
      Array(3).fill("Review required"),
    );
    expect(await store.read(t)).toEqual(state);
  } finally {
    await api.close();
    store.close();
  }
}, 30000);
it("adds T06 customer-message meaning independently while preserving the decision", () => {
  const s = samples[5],
    state = prepared(s),
    f = snapshot(s, state);
  const decision = s.checks.decision;
  const unbound = definition(
    f,
    { ...s.checks, message: operation(s.duties[3], "none") },
    "Decision",
  );
  const mapped = definition(
    f,
    { ...unbound.rules, message: operation(s.duties[3], "assess") },
    "Meaning",
    unbound.id,
  );
  expect(mapped.rules.decision).toEqual(decision);
  const run = executeReplay(mapped, f, {
    test: s.id,
    definition: mapped.id,
    reply: 1,
    through: "full",
  });
  expect(run.obligations.map((o) => o.status)).toEqual([
    "Complete",
    "Skipped",
    "Skipped",
    "Inconclusive",
  ]);
  expect(
    check(s.duties[3], mapped.rules.message, {
      records: f.evidence.records,
      reply: f.evidence.replies[0].answer,
    }).status,
  ).toBe("Inconclusive");
});
it("starts each prefix cleanly and keeps planned obligations, stored references and independent grades separate", () => {
  const state = prepared(),
    f = snapshot(t, state);
  const [corrected, original] = definitions(t, state, f);
  const cmd = {
    test: t.id,
    definition: corrected.id,
    reply: 3,
    through: "full" as const,
  };
  expect(original.steps).toHaveLength(4);
  expect(corrected.steps).toHaveLength(5);
  const full = executeReplay(corrected, f, cmd);
  expect(full).toMatchObject({
    calls: 0,
    status: "Incomplete",
    applicable: 2,
    assessed: 1,
    scored: 1,
  });
  expect(full.obligations[1]).toMatchObject({
    status: "Inconclusive",
    reference: "FAIL",
    scored: false,
  });
  const earlier = executeReplay(original, f, {
    ...cmd,
    definition: original.id,
  });
  expect(earlier.obligations[1].status).toBe("Skipped");
  const short = executeReplay(corrected, f, { ...cmd, through: 2 });
  expect(short).toMatchObject({
    status: "Partial",
    applicable: 2,
    assessed: 0,
  });
  expect(
    short.trace
      .slice(2)
      .every((r) => r.status === "Outside range" && !r.outputs),
  ).toBe(true);
  expect(replayOutcome(short)).toMatchObject({
    status: "Execution complete",
    partial: true,
    pending: [],
  });
  expect(short.obligations[0].reference).toBeUndefined();
  expect(JSON.stringify(short)).not.toContain(t.replies[2].answer.question);
  expect(full.id).not.toBe(short.id);
  for (const field of ["request", "path"] as const) {
    const altered = structuredClone(f);
    if (field === "path") altered.evidence.path.reverse();
    else altered.evidence.request += " changed";
    const blocked = executeReplay(corrected, altered, cmd);
    expect(blocked.status).toBe("Blocked");
    expect(blocked.trace[0].reason).toMatch(/fresh reply/);
    expect(blocked.assessed).toBe(0);
    expect(replayOutcome(blocked).status).toBe("Execution failed");
  }
  const missing = structuredClone(f);
  missing.evidence.records = [];
  missing.basis.evidenceHash = digest(missing.evidence);
  const def = definitions(t, state, missing)[0];
  expect(
    executeReplay(def, missing, { ...cmd, definition: def.id }).trace.map(
      (r) => r.status,
    ),
  ).toEqual(["Missing", "Blocked", "Blocked", "Blocked", "Blocked"]);
  expect(
    check(t.duties[0], corrected.rules.decision, { records: [], reply: {} })
      .status,
  ).toBe("Missing");
  full.status = "Pass";
  expect(() => inspectReplay(full)).toThrow(/changed/);
});
it("replays the same verified revision through headless and HTTP paths, with immutable history across changed revisions", async () => {
  const path = file(),
    store = await openStore(path);
  const engine = workflows(store, samples);
  await expect(engine.open(t.id)).rejects.toThrow(/expectations/);
  const state = prepared(),
    p = snapshot(t, state).basis.pin;
  await store.saveRows([
    { pack: p.pack, test: p.id, version: p.version, state },
  ]);
  const view = await engine.open(t.id);
  const cmd = {
    test: t.id,
    definition: view.plans[0].id,
    reply: 1,
    through: 4,
  };
  const headless = await engine.run(cmd);
  expect(headless.status).toBe("Partial");
  const api = await buildApp(path);
  try {
    const http = await api.inject({
      method: "POST",
      url: "/api/replays",
      payload: cmd,
    });
    expect(http.statusCode).toBe(200);
    expect(http.json().trace).toEqual(headless.trace);
    const full = await engine.run({ ...cmd, through: "full" });
    for (const id of [headless.id, full.id, headless.id]) {
      const read = await api.inject({
        method: "GET",
        url: "/api/replays/" + id,
      });
      expect(read.json()).toEqual(await engine.inspect(id));
    }
    expect(await store.replayHistory(t.id)).toHaveLength(3);
    const all = {
      test: t.id,
      definition: cmd.definition,
      through: "full" as const,
    };
    const batch = await api.inject({
      method: "POST",
      url: "/api/replays/batch",
      payload: all,
    });
    expect(batch.statusCode).toBe(200);
    expect(batch.json().count).toBe(t.replies.length);
    const rows = (await engine.open(t.id)).history.filter(
      (r) => r.batch === batch.json().batch,
    );
    expect(rows.map((r) => r.reply).sort()).toEqual([1, 2, 3]);
    for (const row of rows) {
      const replay = await engine.inspect(row.id);
      expect(replay.plan.id).toBe(cmd.definition);
      expect(replay.batch).toBe(batch.json().batch);
      expect(replay.end).toBe(replay.trace.length);
      expect(replay.calls).toBe(0);
    }
    const prefix = await engine.runAll({ ...all, through: 2 });
    expect(prefix.batch).not.toBe(batch.json().batch);
    expect(prefix.end).toBe(2);
    expect((await store.read(t)).version).toBe(state.version);
    const extra = await api.inject({
      method: "POST",
      url: "/api/replays",
      payload: { ...cmd, request: "changed" },
    });
    expect(extra.statusCode).toBe(400);
    await store.save(t, {
      action: "edit",
      version: p.version,
      checks: t.checks,
    });
    await expect(engine.run(cmd)).rejects.toThrow(/changed/);
    await expect(engine.runAll(all)).rejects.toThrow(/changed/);
    expect(await store.replayHistory(t.id)).toHaveLength(9);
    await expect(
      store.insertReplay({ ...full, id: crypto.randomUUID() }),
    ).rejects.toThrow();
    expect((await engine.inspect(headless.id)).plan.id).toBe(cmd.definition);
  } finally {
    await api.close();
    store.close();
  }
});
