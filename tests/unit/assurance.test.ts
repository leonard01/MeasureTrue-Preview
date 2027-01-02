import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  challenge,
  practice,
  reconstruct,
  enforcement,
} from "../../packages/veracity/assurance.ts";
import { assurance, type Report } from "../../apps/api/assurance.ts";
import { buildApp } from "../../apps/api/app.ts";
import { openStore } from "../../packages/persistence/index.ts";
import { initial, project } from "../../packages/oracle/index.ts";
import { samplePack } from "../../packages/oracle/pack.ts";
import type { Selection } from "../../packages/contracts/assurance.ts";
const both: Selection = {
  scope: "study",
  mode: "both",
  rebuild: "inside",
  counter: "inside",
};
it("separates the reconstruction input from intent, control answers and peer findings", () => {
  const target = practice()[2];
  const input = enforcement(target);
  expect(Object.keys(input)).toEqual(["checks", "adapter"]);
  const before = reconstruct(input);
  const changed = structuredClone(target);
  changed.references = [];
  changed.sample.policy = "secret";
  changed.sample.duties[0].detail = "secret";
  changed.decision = "secret";
  changed.name = "secret";
  expect(reconstruct(enforcement(changed))).toEqual(before);
  expect(JSON.stringify(before)).not.toContain("secret");
  changed.checks.message.value = "permitted";
  expect(reconstruct(enforcement(changed)).pin).not.toBe(before.pin);
});
it("reports extra scope and field drift without consulting pilot outcomes", () => {
  const target = practice()[0];
  target.checks.message.field = "reply.grounding";
  target.checks.unsolicited = { ...target.checks.decision };
  const result = challenge([target], { ...both, counter: "skip" });
  const problems = result.findings.map((f) => f.problem);
  expect(problems).toContain("Field drift");
  expect(problems).toContain("Unapproved scope");
  expect(result.trials).toHaveLength(0);
});
it("measures each method alone, both and neither on identical cases without implicit work", () => {
  const targets = practice();
  const snapshot = structuredClone(targets);
  const alone = challenge(targets, { ...both, counter: "skip" });
  const counter = challenge(targets, { ...both, rebuild: "skip" });
  const all = challenge(targets, both);
  const none = challenge(targets, {
    ...both,
    counter: "skip",
    rebuild: "skip",
  });
  expect(none).toMatchObject({
    findings: [],
    claims: [],
    trials: [],
    usage: [],
  });
  expect(alone.trials).toHaveLength(0);
  expect(counter.claims).toHaveLength(0);
  expect(all.claims).toEqual(alone.claims);
  expect(all.trials).toEqual(counter.trials);
  expect(all.usage.map((r) => r.work)).toEqual([24, 42]);
  expect(all.coverage.filter((c) => c.reproduced)).toHaveLength(5);
  expect(all.coverage[0].methods).toHaveLength(0);
  expect(all.coverage[5].methods).toEqual(["counter"]);
  expect(all.coverage[6].reproduced).toBe(false);
  expect(all.findings.filter((f) => f.kind === "Reproduced")).toHaveLength(10);
  expect(
    all.findings.filter((f) => f.kind === "Reproduced" && f.holdout),
  ).toHaveLength(3);
  expect(
    all.findings.some(
      (f) =>
        f.target.includes("Decision only") && f.problem === "False acceptance",
    ),
  ).toBe(true);
  expect(
    all.findings.some(
      (f) =>
        f.target.includes("Literal approval") &&
        f.problem === "False rejection",
    ),
  ).toBe(true);
  expect(targets).toEqual(snapshot);
  const repair = challenge(practice(true), { ...both, scope: "repairs" });
  expect(repair.trials.map((r) => r.probe)).toEqual(
    all.trials.map((r) => r.probe),
  );
  expect(repair.findings.every((f) => f.kind === "Unresolved")).toBe(true);
  for (const mode of ["valid", "defective"] as const) {
    const filtered = challenge(targets, { ...both, rebuild: "skip", mode });
    expect(filtered.trials.length).toBeGreaterThan(0);
    expect(
      filtered.trials.every(
        (t) =>
          Object.values(t.probe.grades).includes("FAIL") ===
          (mode === "defective"),
      ),
    ).toBe(true);
  }
});
it("previews without running, hides uncommitted targets, enforces versions and rejects seeded referrals", async () => {
  const app = await buildApp(":memory:");
  try {
    const url = "/api/assurance";
    const send = (payload: Record<string, unknown>) =>
      app.inject({ method: "POST", url, payload });
    const history = async () => (await app.inject(url)).json().history;
    for (const placement of ["inside", "outside"])
      expect(
        (
          await send({
            action: "preview",
            selection: {
              ...both,
              scope: "T06",
              rebuild: placement,
              counter: placement,
            },
          })
        ).statusCode,
      ).toBe(409);
    const plan = (await send({ action: "preview", selection: both })).json();
    expect(plan.work).toHaveLength(2);
    expect(await history()).toHaveLength(0);
    const command = { action: "run", selection: both, pin: plan.pin };
    expect(
      (await send({ ...command, selection: { ...both, counter: "skip" } }))
        .statusCode,
    ).toBe(409);
    const report = (await send(command)).json<Report>();
    expect(report.error).toBeUndefined();
    const decision = {
      action: "disposition",
      choice: "refer",
      run: report.id,
      version: 0,
      key: report.result!.findings[0].key,
    };
    expect((await send(decision)).statusCode).toBe(409);
    expect((await send({ ...decision, choice: "accept" })).statusCode).toBe(
      200,
    );
    expect((await send({ ...decision, choice: "defer" })).statusCode).toBe(409);
    expect((await history())[0].decisions).toHaveLength(1);
  } finally {
    await app.close();
  }
});
it("audits a frozen approval, reopens it only on explicit referral and allows separate human revalidation", async () => {
  const db = await openStore(
    join(mkdtempSync(join(tmpdir(), "assurance-")), "test.db"),
  );
  try {
    const api = assurance(db);
    const t = practice()[0],
      s = t.sample;
    const state = initial(s);
    state.checks = t.checks;
    state.version = 1;
    [s.expected, ...s.replies.map((r) => r.reference)].forEach((ref, item) => {
      state.reviews[item] = {
        ...ref,
        note: "control",
        assisted: false,
        status: "verified",
        confirmed: s.duties.map((d) => d.id),
      };
    });
    const pack = samplePack(s);
    await db.saveRows([{ test: s.id, pack, state, version: 1 }]);
    const selection: Selection = { ...both, scope: "T06" };
    const run = async (selection: Selection) => {
      const preview = await api.execute({ action: "preview", selection });
      if (!("pin" in preview)) throw Error();
      return (await api.execute({
        action: "run",
        selection,
        pin: preview.pin,
      })) as Report;
    };
    expect((await run(selection)).plan.work[0].placement).toBe("inside");
    const external: Selection = {
      ...selection,
      rebuild: "outside",
      counter: "outside",
    };
    await expect(run(external)).rejects.toThrow();
    const approved = await db.save(s, {
      version: 1,
      action: "approve",
      note: "Fixture approval",
    });
    const audit = await run(external);
    expect(await db.read(s)).toEqual(approved);
    await expect(run(selection)).rejects.toThrow();
    const finding = audit.result!.findings.find((f) => f.duty === "message")!;
    await api.execute({
      action: "disposition",
      run: audit.id,
      version: audit.version,
      key: finding.key,
      choice: "refer",
    });
    const reopened = await db.read(s);
    expect(reopened.approved).toBe(false);
    expect(reopened.reviews[0].confirmed).not.toContain("message");
    expect(reopened.reviews[1]).toEqual(approved.reviews[1]);
    expect(
      (
        await db.atVersion({
          id: s.id,
          version: approved.version,
          revision: approved.revision,
        })
      )?.approved,
    ).toBe(true);
    await expect(
      db.save(s, {
        version: reopened.version,
        action: "approve",
        note: "Too soon",
      }),
    ).rejects.toThrow();
    const checked = await db.save(s, {
      action: "confirm",
      duty: "message",
      version: reopened.version,
      note: "Rechecked against intent",
    });
    expect(project(s, checked).ready).toBe(true);
    expect(checked.approved).toBe(false);
    expect(
      (
        await db.save(s, {
          action: "approve",
          version: checked.version,
          note: "Revalidated",
        })
      ).approved,
    ).toBe(true);
  } finally {
    db.close();
  }
});
