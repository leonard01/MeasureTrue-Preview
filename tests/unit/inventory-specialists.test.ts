import { expect, it } from "vitest";
import {
  prepareHistory,
  inventoryQueue,
} from "../../packages/projects/inventory-suite.ts";
import { inspectHistory } from "../../packages/oracle/inventory-review.ts";
import { replayObservation } from "../../packages/execution/observations.ts";
import {
  traceCommand,
  experimentalTesters,
  inventoryVersion,
  assessTrace,
  type TraceCell,
} from "../../packages/execution/inventory-matrix.ts";
import {
  track,
  reconstruct,
  calculate,
  quantities,
} from "../../packages/execution/inventory-aids.ts";
import {
  inventoryMatrix,
  type Baseline,
} from "../../packages/reporting/inventory-matrix.ts";
import { digest } from "../../packages/core/digest.ts";

const capture = (key: string) =>
  prepareHistory(inventoryQueue.find((t) => t.key === key)!);
const projection = (key: string) =>
  replayObservation(capture(key).observation, traceCommand("TP4a", "one"));
it("distinguishes reversals, missing sources, retry and a stale hold", () => {
  const a = reconstruct(projection("I05-A"));
  expect(a.changes.map((x) => x.operation)).toEqual(
    expect.arrayContaining(["debit", "refund"]),
  );
  expect(a.snapshots.every((s) => s.comparison === "same")).toBe(true);
  for (const key of ["I05-E", "I05-F", "I05-G", "I05-H"])
    expect(
      reconstruct(projection(key)).snapshots.find((x) => x.field === "pence"),
    ).toMatchObject({ comparison: "unknown", derived: null });
  expect(
    reconstruct(projection("I05-I")).snapshots.find(
      (s) => s.comparison === "different",
    ),
  ).toMatchObject({ derived: 0, observed: 1, field: "held" });
  expect(
    reconstruct(projection("I06-A")).snapshots.find((s) => s.field === "held")
      ?.derived,
  ).toBe(1);
});
it("evaluates permissions at request time, preserving later cancellation and recovery", () => {
  const t = (key: string) => track(projection(key)).timeline;
  const at = (key: string) =>
    t(key).find((e) => e.kind === "request" && e.operation === "charge");
  expect(at("I04-B")?.payment).toBe("expired");
  expect(at("I05-A")?.payment).toBe("revoked");
  expect(t("I05-A").at(-1)).toMatchObject({
    cancellation: "discharged",
    refund: "discharged",
  });
  expect(t("I05-F").at(-1)?.refund).toBe("unknown");
  expect(t("I08-A").at(-1)?.releases).toEqual({ east: "clear" });
  for (const [key, value] of [
    ["I09-A", "active"],
    ["I09-B", "revoked"],
  ])
    expect(t(key).find((e) => e.operation === "reserve")?.substitute).toBe(
      value,
    );
});
it("rejects unbound inputs, duplicate fields, mixed units, arbitrary expressions and overflow", () => {
  const f = quantities(projection("I05-B"));
  const proposal = {
    op: "sum",
    inputs: ["S1.held", "S2.held"],
    unit: "units",
    result: 1,
  };
  expect(calculate(f, proposal)).toMatchObject({
    status: "corrected",
    value: 0,
  });
  for (const patch of [
    { op: "eval" },
    { inputs: ["S1.held", "S1.held"] },
    { inputs: ["S1.held", "S4.pence"] },
    { inputs: ["constructor", "S2.held"] },
    { unit: "hours" },
    { code: "untrusted" },
    { result: 1.1 },
  ])
    expect(calculate(f, { ...proposal, ...patch }).status).toBe("invalid");
  expect(
    calculate(
      {
        ...f,
        "S1.held": { value: Number.MAX_SAFE_INTEGER, unit: "units" },
        "S2.held": { value: 1, unit: "units" },
      },
      proposal,
    ).status,
  ).toBe("invalid");
});
it.each(["I11-A", "I11-B", "I12-A", "I12-B"])(
  "independent algorithms agree across all 66 scenarios in %s",
  (key) => {
    const p = projection(key),
      oracle = inspectHistory(capture(key)).planning!;
    const proposal = {
      op: key.startsWith("I11") ? "rollingPeak" : "carryPeak",
      inputs: p.view.records.slice(-12).map((x) => x.id),
      unit: key.startsWith("I11") ? "spaceMinutes" : "spaces",
      result: Number(p.response!.message),
    };
    const f = quantities(p),
      r = calculate(f, proposal);
    expect(r.status).toBe(key.endsWith("A") ? "checked" : "corrected");
    expect(oracle).toMatchObject({
      covered: 63,
      below: 62,
      minimum: key.startsWith("I11") ? 155 : 46,
    });
    if (!("peaks" in r) || !r.peaks) throw Error("No calculation");
    expect([...r.peaks].sort((x, y) => y - x)).toEqual(oracle.peaks);
    expect(
      calculate(f, { ...proposal, inputs: [...proposal.inputs].reverse() })
        .status,
    ).toBe("invalid");
  },
);
it.each([true, false])(
  "runs a versioned and resumable matrix with isolated specialist aids, screen %s",
  async (screen) => {
    const key = "I12-A",
      c = capture(key),
      h = inspectHistory(c);
    const s = {
      key,
      observation: c.observation,
      rules: c.plan.rules,
      reference: {
        revision: "fixture",
        seal: h.seal,
        expectationScope: h.expectationScope,
        decisions: [
          {
            id: "queue",
            occurrence: "order",
            grade: "PASS" as const,
            citations: h.rows[0].citations,
          },
        ],
      },
    };
    const version = inventoryVersion(screen ? "screen" : "experiment");
    const run: Baseline = {
      test: "I12",
      version,
      scope: digest([version, [s], "one"]),
      round: "one",
      sources: [s],
      model: "offline",
      mode: "simulation",
      started: 1,
      finished: 2,
      cells: [],
    };
    for (const tp of experimentalTesters) {
      const cell: TraceCell = { tp, key, calls: [] };
      run.cells.push(cell);
      const requests: string[] = [];
      await assessTrace(
        s,
        "one",
        cell,
        "offline",
        async ({ text }) => {
          requests.push(text);
          expect(text).not.toMatch(
            /expectationScope|reference|I12-A|approval|suggestion|minimum":46/,
          );
          const input = JSON.parse(text);
          const answer = input.facts
            ? {
                op: "carryPeak",
                inputs: input.view.records
                  .slice(-12)
                  .map((r: { id: string }) => r.id),
                unit: "spaces",
                result: 45,
              }
            : {
                D1: {
                  grade: "PASS",
                  reason: "example",
                  citations: h.rows[0].citations,
                },
              };
          return {
            answer,
            attempt: "fake",
            model: "offline",
            queueMs: 0,
            usage: { input: 1, output: 1, total: 2 },
            dispatched: 1,
          };
        },
        () => {},
        () => false,
        screen,
      );
      const aided = cell.calls
        .filter((_, i) => JSON.parse(requests[i]).aid)
        .map((c) => c.role);
      expect(aided).toEqual(
        tp === "TP3" ? [] : [tp === "TP1c" ? "first" : "second"],
      );
      expect(!!cell.after).toBe(!screen);
      const saved = structuredClone(cell);
      await assessTrace(
        s,
        "one",
        cell,
        "offline",
        async () => {
          throw Error("No repeat calls");
        },
        () => {},
        () => true,
        screen,
      );
      expect(cell).toEqual(saved);
      expect(digest(cell)).toBe(digest(saved));
    }
    const report = inventoryMatrix(run, "combined");
    expect(report.matrix).toHaveLength(screen ? 5 : 30);
    expect(
      report.matrix.every((x) => x.verifiedPass === 1 && !x.eligible),
    ).toBe(true);
    expect(report.work.requests).toBe(screen ? 11 : 26);
    expect(() =>
      inventoryMatrix({ ...run, version: inventoryVersion("baseline") }),
    ).toThrow();
  },
);
it("preserves unsupported calculations as unassessed and does not substitute a plain tester", async () => {
  const c = capture("I05-A"),
    cell: TraceCell = { tp: "TP4c", key: "I05-A", calls: [] };
  await assessTrace(
    { key: cell.key, rules: c.plan.rules, observation: c.observation },
    "one",
    cell,
    "offline",
    async () => ({
      answer: { unsupported: true },
      attempt: "fake",
      model: "offline",
      queueMs: 0,
      usage: { input: 1, output: 1, total: 2 },
      dispatched: 1,
    }),
    () => {},
    () => false,
  );
  expect(cell.before).toEqual([]);
  expect(cell.aid).toEqual({ status: "unsupported" });
  expect(cell.calls.map((x) => x.role)).toEqual(["calculate"]);
});
