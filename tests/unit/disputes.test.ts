import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initial, apply, project } from "../../packages/oracle/index.ts";
import {
  inbox,
  inspectMember,
  prepareChanges,
  type Member,
  type ScopeCommand,
} from "../../packages/oracle/disputes.ts";
import { createDay30 } from "../../packages/projects/returns.ts";
import { createWorkshop } from "../../packages/projects/workshop.ts";
import { openStore } from "../../packages/persistence/index.ts";

function member(n: number, rooms = false): Member {
  const sample = (rooms ? createWorkshop : createDay30)(
    "G" + n.toString(16).padStart(12, "0"),
  );
  let state = initial(sample);
  for (let item = 0; item <= 6; item++) {
    state = apply(sample, state, {
      action: "suggest",
      item,
      version: state.version,
    });
    state = apply(sample, state, {
      action: "confirm",
      item,
      version: state.version,
    });
    if (!item)
      state = apply(sample, state, { action: "fix", version: state.version });
  }
  state = apply(sample, state, {
    action: "approve",
    version: state.version,
    note: "Isolated test fixture",
  });
  return { sample, state };
}
function select(ms: Member[], action: ScopeCommand["action"]): ScopeCommand {
  return {
    action,
    targets: inbox(ms).rows.map(({ id, pin }) => ({ id, pin })),
  };
}
function advance(ms: Member[], action: ScopeCommand["action"]) {
  return prepareChanges(ms, select(ms, action)).map(({ state }, i) => ({
    sample: ms[i].sample,
    state,
  }));
}
it("reopens shared deadline defects, rechecks on each order and leaves exceptions untouched", () => {
  const a = member(1),
    b = member(2),
    unknown = member(3);
  for (const m of [a, b, unknown]) {
    m.state.reviews[0].answers.decision = "INELIGIBLE";
    m.sample.expected.answers.decision = "INELIGIBLE";
  }
  unknown.sample.records[0].verified = false;
  const all = inbox([a, b, unknown]);
  expect(all.rows[2].action).toBeNull();
  expect(all.groups.length).toBe(2);
  expect(all.rows[0].changes).toHaveLength(1);
  expect(all.rows[0].impact.some((x) => x.duty === "message")).toBe(true);
  expect(() => advance([a, b, unknown], "repair")).toThrow();
  const amended = advance([a, b], "repair");
  expect(amended[0].state.reviews[1].status).toBe("recorded");
  expect(amended[0].state.reviews[0].answers.decision).toBe("ELIGIBLE");
  expect(amended[0].state.reviews[6].answers.message).toBe("UNCERTAIN");
  expect(a.state.approved).toBe(true);
  expect(amended[0].state.approved).toBe(false);
  expect(() => advance(amended, "approve")).toThrow();
  const ready = advance(amended, "revalidate");
  expect(
    ready.every((m) => project(m.sample, m.state).ready && !m.state.approved),
  ).toBe(true);
  expect(advance(ready, "approve").every((m) => m.state.approved)).toBe(true);
});
it("checks Workshop capacity per room while retaining unrelated confirmations and stops stale groups", () => {
  const a = member(4, true),
    b = member(5, true);
  a.state.reviews[1].answers.capacity = "FAIL";
  b.state.reviews[2].answers.capacity = "PASS";
  const cmd = select([a, b], "repair");
  const [a2, b2] = advance([a, b], "repair");
  expect(a2.state.reviews[1].answers.capacity).toBe("PASS");
  expect(b2.state.reviews[2].answers.capacity).toBe("FAIL");
  expect(b2.state.reviews[2].confirmed).toEqual(["price", "date", "equipment"]);
  expect(inspectMember(b).groups).toHaveLength(2);
  expect(() => prepareChanges([a, b2], cmd)).toThrow();
  expect(() =>
    prepareChanges([a, b], {
      ...cmd,
      targets: [cmd.targets[0], cmd.targets[0]],
    }),
  ).toThrow();
  a.sample.policy += " amended";
  expect(() => prepareChanges([a, b], cmd)).toThrow();
});
it("guards blind drafts, unsupported evidence, applicability and exceptions", () => {
  const a = member(6);
  const draft = inspectMember({ sample: a.sample, state: initial(a.sample) });
  expect(draft.basis).toBeUndefined();
  expect(draft.action).toBeNull();
  a.state.reviews[1].evidence = [];
  expect(inspectMember(a).blocks).toContain("Missing evidence");
  a.state.reviews[0].answers.message = "NA";
  expect(inspectMember(a).blocks.join()).toContain("applicability");
  const b = member(7);
  b.sample.replies[1].answer.message = "Possibly later.";
  b.sample.source!.replies[1].answer.message = "Possibly later.";
  expect(inspectMember(b).blocks.join()).toContain("Individual review");
});
it("saves all rows atomically and preserves prior votes across restart", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "mt-inbox-")), "review.db");
  let db = await openStore(path);
  const ms = [member(8), member(9)];
  try {
    for (const m of ms) m.state.reviews[1].answers.message = "FAIL";
    const rows = prepareChanges(ms, select(ms, "repair"));
    await db.saveRows(
      rows.map((r, i) => ({
        ...r,
        state: ms[i].state,
        version: ms[i].state.version,
      })),
    );
    await db.saveRows([rows[1]]);
    await expect(db.saveRows(rows)).rejects.toThrow();
    expect((await db.read(ms[0].sample)).approved).toBe(true);
    await db.saveRows([rows[0]]);
    db.close();
    db = await openStore(path);
    for (const m of ms) {
      const next = await db.read(m.sample);
      expect(next.log.slice(0, -1)).toEqual(m.state.log);
      expect(inspectMember({ ...m, state: next }).action).toBe("revalidate");
    }
  } finally {
    db.close();
  }
});
it("measures the deterministic 1000/100 rehearsal separately from human effort", () => {
  const base = member(0);
  const suite = Array.from({ length: 1000 }, (_, i) => {
    const m = structuredClone(base);
    m.sample.id = "G" + i.toString(16).padStart(12, "0");
    if (i < 100) m.state.reviews[0].answers.decision = "INELIGIBLE";
    if (i >= 95 && i < 100) m.state.reviews[0].evidence = [];
    return m;
  });
  const start = performance.now();
  const { rows, groups } = inbox(suite);
  expect(rows.filter((r) => r.changes.length)).toHaveLength(100);
  expect(rows.filter((r) => r.blocks.length)).toHaveLength(5);
  const clean = suite.filter((_, i) => rows[i].action === "repair");
  expect(clean).toHaveLength(95);
  const repaired = advance(clean, "repair");
  const verified = advance(repaired, "revalidate");
  expect(
    verified.filter((m) => inspectMember(m).action === "approve"),
  ).toHaveLength(95);
  expect(verified.every((m) => !m.state.approved)).toBe(true);
  const tallies = inbox(verified).rows;
  expect(tallies.reduce((n, r) => n + r.resolvedDisputes, 0)).toBe(95);
  expect(tallies.reduce((n, r) => n + r.confirmations, 0)).toBe(1235);
  expect(inbox(repaired).rows.some((r) => r.resolvedDisputes)).toBe(false);
  verified[0].state.reviews[0].answers.decision = "INELIGIBLE";
  expect(inspectMember(verified[0]).resolvedDisputes).toBe(0);
  console.log(
    "Generated rehearsal",
    Math.round(performance.now() - start),
    "ms",
    groups.length,
    "groups",
    rows
      .filter((r) => r.action === "repair")
      .reduce((n, r) => n + r.impact.length, 0),
    "rechecks",
  );
}, 30000);
it("allows two independent disputes on the same revision to be repaired separately", () => {
  const m = member(12, true);
  m.state.reviews[2].answers.capacity = "PASS";
  m.state.reviews[1].answers.price = "FAIL";
  const cmd = select([m], "repair");
  const row = inspectMember(m);
  const g = row.groups.find(
    (g) => g.roots.length === 1 && g.roots[0] === "capacity",
  )!;
  const next = {
    sample: m.sample,
    state: prepareChanges([m], { ...cmd, group: g.key })[0].state,
  };
  expect(next.state.reviews[2].answers.capacity).toBe("FAIL");
  expect(next.state.reviews[1].answers.price).toBe("FAIL");
  const rechecked = advance([next], "revalidate");
  expect(inspectMember(rechecked[0]).changes.map((c) => c.duty)).toEqual([
    "price",
  ]);
  expect(() =>
    prepareChanges([m], { ...cmd, group: "f".repeat(64) }),
  ).toThrow();
});
