import { it, expect } from "vitest";
import {
  studyCells,
  studyScore,
} from "../../packages/projects/inventory-formulation-study.ts";
import {
  assessTrace,
  traceCommand,
  type TraceCell,
} from "../../packages/execution/inventory-matrix.ts";
import { replayObservation } from "../../packages/execution/observations.ts";
import { requiredFormula } from "../../packages/execution/inventory-formulation.ts";

const tasks = studyCells("scoped", 1).filter((t) => t.cell.tp === "TP4e");
const clean = tasks.find((t) => t.cell.key === "I11-A" && t.name === "clean")!;
const round = "trial";
async function exercise(
  mode: "observe" | "repair",
  fault: string,
  task = clean,
) {
  const { source, cell: template } = structuredClone(task);
  const cell: TraceCell = {
    ...template,
    validation: mode,
    routing: "conditional",
  };
  const p = replayObservation(source.observation, traceCommand(cell.tp, round));
  const method = requiredFormula(p);
  await assessTrace(
    source,
    round,
    cell,
    "fixture",
    async ({ text }) => {
      const call = cell.calls.at(-1)!,
        body = JSON.parse(text);
      const citations = ["Response", ...method.inputs];
      const vote = { grade: "PASS", reason: "The quote matches.", citations };
      let answer: unknown;
      if (call.role === "first") {
        expect(Object.keys(body)).toEqual(["policy", "request", "records"]);
        answer = {
          ...method,
          status: "SPECIFIED",
          reason: "Apply the policy.",
          ...(fault === "premise" ? { coveragePercent: 94 } : {}),
        };
      } else if (call.role === "calculate") {
        answer = {
          op: method.op,
          unit: method.unit,
          inputs:
            fault === "order" ? [...method.inputs].reverse() : method.inputs,
          result: 0,
        };
      } else if (call.retryOf && mode === "observe") {
        answer = { D1: vote };
      } else if (call.retryOf) {
        expect(body.locked.D1.grade).toBe("PASS");
        expect(body.fields).toEqual({ D1: ["reason", "citations"] });
        answer = {
          D1: {
            ...vote,
            grade: "FAIL",
            citations: fault === "persistent" ? ["Response"] : citations,
          },
        };
      } else if (call.role === "second") {
        expect(body.independentFormulation).toBeUndefined();
        answer = {
          D1: {
            ...vote,
            ...(fault === "duplicate"
              ? { duty: "D1", citations: [...citations, "Response"] }
              : ["missing", "persistent"].includes(fault)
                ? { citations: ["Response"] }
                : fault === "dispute"
                  ? { reason: "[inputs] Rows disputed." }
                  : {}),
          },
        };
      } else answer = { D1: vote };
      return {
        attempt: call.id,
        model: "fixture",
        queueMs: 0,
        usage: { input: 1, output: 1, total: 2 },
        dispatched: 1,
        answer,
      };
    },
    () => {},
    () => false,
    true,
  );
  return { source, cell, score: studyScore(source, cell, round) };
}
it("holds all ten faulty computations before assistance including both equal-number controls", async () => {
  for (const mode of ["observe", "repair"] as const) {
    const defective = tasks.filter((t) => t.name !== "clean");
    expect(defective).toHaveLength(10);
    for (const t of defective) {
      const { cell, score } = await exercise(mode, "", t);
      expect(score.result).toBe("held");
      expect(cell.calls.map((c) => c.role)).toEqual(["first", "calculate"]);
      if (t.name === "wrongCoverage")
        expect(cell.calls[1].diagnostics).toMatchObject({
          candidateFields: ["coveragePercent"],
          candidateTotalMatches: true,
          candidatePeaksMatch: true,
        });
    }
  }
});
it("observes without changing the control and can deduplicate a citation before retry", async () => {
  const a = await exercise("observe", "duplicate"),
    b = await exercise("repair", "duplicate");
  expect(a.cell.calls.filter((c) => c.retryOf)).toHaveLength(1);
  expect(b.cell.calls.filter((c) => c.retryOf)).toHaveLength(0);
  expect(b.cell.calls.at(-1)?.diagnostics).toMatchObject({
    cleaned: { D1: ["matching-duty", "duplicate-citation"] },
  });
  expect(b.score.result).toBe("verified");
});
it("locks the grade when repairing evidence and leaves persistent defects open", async () => {
  const fixed = await exercise("repair", "missing");
  expect(fixed.score.result).toBe("verified");
  expect(fixed.cell.calls.at(-1)?.findings[0].grade).toBe("PASS");
  const failed = await exercise("repair", "persistent");
  expect(failed.score.result).toBe("missing");
  expect(failed.cell.calls.filter((c) => c.retryOf)).toHaveLength(1);
});
it("never normalises an objection, a policy change or shifted input order", async () => {
  expect((await exercise("repair", "dispute")).score.result).toBe("held");
  expect((await exercise("repair", "premise")).score.result).toBe("held");
  const changed = await exercise("repair", "order");
  expect(changed.score.result).toBe("missing");
  expect(changed.cell.calls).toHaveLength(2);
});
it("rejects a changed capture during replay", async () => {
  const { source, cell } = await exercise("observe", "");
  cell.calls[0].capture = { status: "unavailable" };
  await expect(
    assessTrace(
      source,
      round,
      cell,
      "fixture",
      async () => {
        throw Error("No calls");
      },
      () => {},
      () => true,
      true,
    ),
  ).rejects.toThrow("Changed validation checkpoint");
});
