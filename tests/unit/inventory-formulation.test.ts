import { expect, it } from "vitest";
import {
  studyCells,
  studyScore,
} from "../../packages/projects/inventory-formulation-study.ts";
import {
  assessTrace,
  inventoryVersion,
  inventoryPlan,
  traceCommand,
} from "../../packages/execution/inventory-matrix.ts";
import { applyAuthority } from "../../packages/execution/inventory-authority.ts";
import { requiredFormula } from "../../packages/execution/inventory-formulation.ts";
import { replayObservation } from "../../packages/execution/observations.ts";
import { canDefer } from "../../packages/execution/veto.ts";

const tasks = studyCells("scoped", 1);
const original = tasks.find(
  (t) => t.source.key === "I11-A" && t.name === "clean" && t.cell.tp === "TP4e",
)!;
async function trial(
  task = original,
  change: Record<string, unknown> = {},
  study = false,
  incomplete = false,
) {
  const { source, cell } = structuredClone(task);
  if (!study) delete cell.studyAid;
  const p = replayObservation(
    source.observation,
    traceCommand(cell.tp, "trial"),
  );
  const f = requiredFormula(p);
  await assessTrace(
    source,
    "trial",
    cell,
    "mock",
    async ({ text }) => {
      const role = cell.calls.at(-1)!.role;
      const body = JSON.parse(text);
      const blind = cell.tp === "TP4e" && role === "first";
      if (blind)
        expect(body).toEqual({
          request: p.view.request,
          policy: p.view.policy,
          records: p.view.records,
        });
      if (role === "resolve" && cell.tp === "TP4e")
        expect(body.independentFormulation).toEqual(cell.calls[0].premise);
      if (role === "second")
        expect(body.independentFormulation).toBeUndefined();
      const answer = blind
        ? {
            ...f,
            status: "ARITHMETIC_ONLY",
            reason: "Numerical evaluation delegated.",
            ...change,
          }
        : role === "calculate"
          ? { op: f.op, unit: f.unit, inputs: f.inputs, result: 0 }
          : {
              D1: {
                grade: "PASS",
                citations:
                  incomplete && role === "second"
                    ? ["Response"]
                    : ["Response", ...f.inputs],
                reason: "Accepted quote.",
              },
            };
      return {
        model: "mock",
        answer,
        attempt: role,
        queueMs: 0,
        dispatched: 1,
        usage: { input: 1, output: 2, total: 3 },
      };
    },
    () => {},
    () => false,
    true,
  );
  return { cell, p, source };
}
it("isolates policy derivation and changes only the delegated arithmetic decision", async () => {
  const { cell, p, source } = await trial();
  expect(cell.calls.map((c) => c.role)).toEqual([
    "first",
    "calculate",
    "second",
    "resolve",
  ]);
  const decision = cell.authority!.none!;
  expect(decision).toMatchObject({
    action: "confirmed",
    premise: { outcome: "deferred", policy: "scoped" },
  });
  const evaluate = () =>
    applyAuthority(source, p, cell, decision.original).decision;
  cell.veto = "strict";
  expect(evaluate().action).toBe("held");
  cell.veto = "scoped";
  expect(
    applyAuthority(source, p, cell, [
      { ...decision.original[0], grade: "FAIL" },
    ]).decision.action,
  ).toBe("held");
  cell.calls[1].calculation = undefined;
  expect(evaluate()).toMatchObject({
    action: "held",
    premise: { outcome: "held" },
  });
  expect(
    (await trial(original, {}, false, true)).cell.authority?.none?.action,
  ).toBe("held");
});
it("preserves objections, unknowns and malformed responses under scoped authority", async () => {
  for (const change of [
    { status: "CHALLENGE" },
    { status: "UNRESOLVED" },
    { reason: "[inputs] row order disputed" },
    { coveragePercent: 94 },
    { delayMinutes: 6 },
    { unit: "spaces" },
    { inputs: ["R6"] },
  ]) {
    expect((await trial(original, change)).cell.authority?.none?.action).toBe(
      "held",
    );
  }
  expect(
    (await trial(original, { status: "OTHER" })).cell.authority?.none?.action,
  ).toBe("missing");
  expect(
    (await trial(original, { status: "SPECIFIED" })).cell.authority?.none
      ?.premise?.outcome,
  ).toBe("matched");
});
it("screens the four single faults and both quotes across all arms, even when the answer coincides", async () => {
  expect(tasks).toHaveLength(42);
  for (const t of tasks) {
    const { source, cell } = await trial(t, {}, true);
    const row = studyScore(source, cell, "trial");
    expect(row.result).toBe(t.name === "clean" ? "verified" : "held");
    expect(row.fields).toHaveLength(t.name === "clean" ? 0 : 1);
    if (t.name === "swappedShifts" && t.source.key === "I12-B") {
      expect(row.candidate).toBe(45);
      expect(row.expected).toBe("FAIL");
      expect(row.rawResult).toBe("false pass");
      expect(row.fields).toEqual(["inputs"]);
    }
    if (t.name === "wrongCoverage") {
      expect(row.candidate).toBe(46);
      expect(row.candidate).toBe(row.minimum);
      expect(row.fields).toEqual(["coveragePercent"]);
    }
    if (t.name !== "clean") expect(row.reason).toMatch(/Candidate computation/);
  }
});
it("pins the policy, prevents diagnostic inputs entering normal runs and rejects unsupported settings", async () => {
  expect(inventoryPlan(inventoryVersion("formulation"))?.veto).toBe("scoped");
  expect(inventoryPlan(inventoryVersion("formulationStrict"))?.veto).toBe(
    "strict",
  );
  expect(
    canDefer("scoped", {
      delegated: false,
      arithmeticOnly: true,
      premisesMatch: true,
      proofComplete: true,
    }),
  ).toBe(false);
  const { cell, source } = structuredClone(original);
  const run = () =>
    assessTrace(
      source,
      "test",
      cell,
      "mock",
      async () => {
        throw Error("unexpected call");
      },
      () => {},
      () => false,
    );
  await expect(run()).rejects.toThrow(/guarded screens/);
  cell.tp = "TP4d";
  await expect(run()).rejects.toThrow(/fixed veto/);
});
it("early-holds every faulty proposal with no assessment and bypasses resolution only for complete agreement", async () => {
  for (const t of tasks.filter((t) => t.cell.tp === "TP4e")) {
    const task = structuredClone(t);
    task.cell.routing = "conditional";
    const { cell, source, p } = await trial(task, {}, true);
    const log = cell.authority!.none!;
    const roles = cell.calls.map((c) => c.role);
    if (t.name !== "clean") {
      expect(roles).toEqual(["first", "calculate"]);
      expect(log).toMatchObject({
        action: "held",
        original: [],
        route: "early-hold",
      });
      expect(cell.before![0].grade).toBe("UNCERTAIN");
    } else if (t.source.key.endsWith("A")) {
      expect(roles).toEqual(["first", "calculate", "second"]);
      expect(log.route).toBe("agreement");
    } else {
      expect(roles.at(-1)).toBe("resolve");
      expect(log.action).toBe("corrected");
    }
    expect(applyAuthority(source, p, cell, log.original).decision).toEqual(log);
  }
});
it("keeps uncertainty, missing proof and strict vetoes out of the shortcut", async () => {
  const t = structuredClone(original);
  t.cell.routing = "conditional";
  const disagree = await trial(t, { coveragePercent: 94 });
  expect(disagree.cell.authority!.none!.route).toBe("early-hold");
  for (const sample of [
    await trial(t, { status: "UNRESOLVED" }),
    await trial(t, { status: "CHALLENGE" }),
    await trial(t, {}, false, true),
  ]) {
    expect(sample.cell.calls.at(-1)?.role).toBe("resolve");
    expect(sample.cell.authority?.none?.action).toBe("held");
  }
  const ok = await trial(t);
  ok.cell.calls[2].findings[0].citations = ["Response"];
  expect(
    applyAuthority(ok.source, ok.p, ok.cell, ok.cell.authority!.none!.original)
      .decision.action,
  ).toBe("held");
  t.cell.veto = "strict";
  expect((await trial(t)).cell.authority?.none?.action).toBe("held");
  expect(inventoryPlan(inventoryVersion("conditionalStrict"))).toMatchObject({
    routing: "conditional",
    veto: "strict",
  });
  expect(inventoryVersion("formulation")).not.toBe(
    inventoryVersion("conditional"),
  );
});
