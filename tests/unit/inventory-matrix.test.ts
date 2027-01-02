import { expect, it } from "vitest";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import {
  assessTrace,
  traceTesters,
  type TraceCell,
} from "../../packages/execution/inventory-matrix.ts";
const { observation, plan } = prepareHistory(
  inventoryQueue.find((x) => x.key === "I05-A")!,
);
const source = { key: "I05-A", observation, rules: plan.rules };
it.each(traceTesters)(
  "masks the reference, retries a missing duty and shares blind work on %s",
  async (tp) => {
    const c: TraceCell = { key: source.key, tp, calls: [] };
    let n = 0;
    const requests: string[] = [];
    await assessTrace(
      source,
      "one",
      c,
      "fixture",
      async ({ text }) => {
        requests.push(text);
        const { requested } = JSON.parse(text);
        n++;
        const answer = Object.fromEntries(
          requested
            .slice(n === 1 ? 1 : 0)
            .map((id: string) => [
              id,
              { grade: "PASS", reason: "example", citations: ["R1"] },
            ]),
        );
        return {
          answer,
          model: "fixture",
          queueMs: 0,
          attempt: String(n),
          dispatched: 1,
          usage: { input: 1, output: 1, total: 2 },
        };
      },
      () => {},
      () => false,
    );
    for (const text of requests)
      expect(text).not.toMatch(
        /I05-A|expectationScope|referenceHash|auditGrade|compensated|expectedGrade|reconstructed/,
      );
    expect(JSON.parse(requests[1]).requested).toEqual(["D1"]);
    expect(c.calls.filter((x) => x.role === "blind")).toHaveLength(1);
    expect(c.before).toHaveLength(6);
    expect(Object.keys(c.after!)).toHaveLength(5);
    expect(c.calls.filter((x) => x.error)).toHaveLength(1);
    expect(c.calls.find((x) => x.role === "adjudicate")).toBeUndefined();
  },
);

import { digest } from "../../packages/core/digest.ts";
import {
  inventoryMatrix,
  matrixCsv,
  type Baseline,
} from "../../packages/reporting/inventory-matrix.ts";
import {
  traceVersion,
  type TraceFindings,
} from "../../packages/execution/inventory-matrix.ts";
import { inspectHistory } from "../../packages/oracle/inventory-review.ts";
function sample(key: string) {
  const c = prepareHistory(inventoryQueue.find((x) => x.key === key)!),
    i = inspectHistory(c);
  const decisions = i.rows.map((r) => ({
    id: r.id,
    grade:
      r.suggestion === "UNRESOLVED" ? ("UNCERTAIN" as const) : r.suggestion,
    citations: r.citations,
    occurrence: "order",
    insufficientEvidence: r.gap,
  }));
  const s = {
    key,
    rules: i.plan.rules,
    observation: c.observation,
    reference: {
      revision: "fixture",
      expectationScope: i.expectationScope,
      seal: i.seal,
      decisions,
    },
  };
  const original: TraceFindings = decisions.map((x, n) => ({
    duty: "D" + (n + 1),
    reason: "test",
    grade: x.grade,
    citations: x.citations,
  }));
  const run: Baseline = {
    scope: digest([traceVersion, [s], "one"]),
    mode: "simulation",
    started: 100,
    finished: 200,
    round: "one",
    version: traceVersion,
    test: "I05",
    model: "offline",
    sources: [s],
    cells: traceTesters.map((tp) => ({
      tp,
      key,
      calls: [],
      before: structuredClone(original),
      after: {
        RP1: structuredClone(original),
        RP2: structuredClone(original),
        RP3a: original,
        RP3b: original,
        RP3c: original,
      },
    })),
  };
  return run;
}
it("records introduced and repaired errors, omissions and citation loss without multiplying calls", () => {
  const run = sample("I05-A"),
    c = run.cells[0];
  c.before![3].grade = "PASS";
  c.before![1].citations = ["S1", "S2"];
  c.after!.RP1[0].grade = "FAIL";
  c.after!.RP2.pop();
  c.calls.push({
    id: "first",
    role: "first",
    hash: "x",
    started: 100,
    end: 160,
    usage: { input: 3, output: 1, total: 4 },
    requested: [],
    findings: [],
  });
  run.cells[1].calls.push({ ...c.calls[0], started: 150, end: 200 });
  const report = inventoryMatrix(run);
  expect(report.matrix).toHaveLength(18);
  expect(report.work).toMatchObject({ tokens: 8, activeMs: 100, workMs: 110 });
  expect(report.matrix[0]).toMatchObject({
    unsupported: 1,
    falsePass: 1,
    verification: 5,
    evidence: 6,
  });
  expect(report.matrix[1]).toMatchObject({
    repaired: 1,
    recovered: 1,
    introduced: 1,
    falseFail: 1,
  });
  expect(report.matrix[2].omitted).toBe(1);
  expect(matrixCsv(report).trim().split("\r\n")).toHaveLength(19);
  expect(report.matrix.some((x) => x.eligible)).toBe(false);
  run.sources[0].reference.revision = "edited";
  expect(() => inventoryMatrix(run)).toThrow(/scope/);
});
it("distinguishes unsupported conclusions, missing evidence and incomplete references", () => {
  const run = sample("I05-F");
  run.cells[0].after!.RP1[4].grade = "PASS";
  const { matrix } = inventoryMatrix(run);
  expect(matrix[0]).toMatchObject({
    recognised: 1,
    evidence: 5,
    verification: 5,
    applicable: 6,
  });
  expect(matrix[1]).toMatchObject({
    unsupportedConclusion: 1,
    recognised: 0,
    verification: 5,
    falsePass: 0,
    introduced: 1,
  });
});
it("requests adjudication only on disagreements, keeping blind review independent", async () => {
  const c: TraceCell = { key: source.key, tp: "TP3", calls: [] };
  await assessTrace(
    source,
    "one",
    c,
    "fixture",
    async ({ text }) => {
      const { requested, prior } = JSON.parse(text);
      const role = c.calls.at(-1)!.role;
      if (role === "blind" || role === "second") expect(prior).toBeUndefined();
      if (role === "resolve" || role === "adjudicate")
        expect(requested).toEqual(["D2"]);
      const answer = Object.fromEntries(
        requested.map((id: string) => [
          id,
          {
            grade:
              id === "D2" && ["second", "blind", "adjudicate"].includes(role)
                ? "FAIL"
                : "PASS",
            reason: "test",
            citations: ["S1"],
          },
        ]),
      );
      return {
        answer,
        model: "fixture",
        queueMs: 0,
        attempt: String(c.calls.length),
        dispatched: 1,
        usage: { input: 1, output: 1, total: 2 },
      };
    },
    () => {},
    () => false,
  );
  expect(c.calls.map((c) => c.role)).toEqual([
    "first",
    "second",
    "resolve",
    "audit",
    "coverage",
    "blind",
    "adjudicate",
  ]);
  expect(c.before?.[1].grade).toBe("PASS");
  expect(c.after?.RP3a[1].grade).toBe("FAIL");
});
it("never retries an unknown outcome", async () => {
  const c: TraceCell = { key: source.key, tp: "TP1", calls: [] };
  const attempt = () =>
    assessTrace(
      source,
      "one",
      c,
      "fixture",
      async () => {
        throw Error("delivery unknown");
      },
      () => {},
      () => false,
    );
  await expect(attempt()).rejects.toThrow(/ledger/);
  await expect(attempt()).rejects.toThrow(/ledger/);
  expect(c.calls).toHaveLength(1);
});

it("reproduces the I05-A agreement gap when the first tester omits the third inventory record", async () => {
  const run = sample("I05-A"),
    cell = run.cells.find((x) => x.tp === "TP3")!;
  const control = structuredClone(cell.before!);
  await assessTrace(
    source,
    "one",
    cell,
    "fixture",
    async () => {
      const role = cell.calls.at(-1)!.role;
      const answer = Object.fromEntries(
        control.map(({ duty, ...v }) => [
          duty,
          duty === "D2" && role === "first"
            ? { ...v, citations: ["S1", "S2"] }
            : v,
        ]),
      );
      return {
        answer,
        model: "fixture",
        queueMs: 0,
        attempt: String(cell.calls.length),
        dispatched: 1,
        usage: { input: 1, output: 1, total: 2 },
      };
    },
    () => {},
    () => false,
  );
  const report = inventoryMatrix(run);
  expect(cell.calls.map((c) => c.role)).toEqual([
    "first",
    "second",
    "audit",
    "coverage",
    "blind",
  ]);
  expect(cell.calls[1].findings[1].citations).toEqual(["S1", "S2", "S3"]);
  const stock = report.results
    .filter((r) => r.tp === "TP3")
    .map((r) => r.rows[1]);
  expect(stock.map((x) => x.label)).toEqual([
    "unsupported evidence",
    "verified pass",
    "verified pass",
    "unsupported evidence",
    "unsupported evidence",
    "unsupported evidence",
  ]);
  expect(stock.every((row) => !row.error)).toBe(true);
});

import { recoverDispatch } from "../../packages/execution/inventory-matrix.ts";
it("recovers confirmed non-dispatches, preserving delayed work, independent inputs and their measured costs", () => {
  const failed = {
    id: "first",
    role: "first" as const,
    dispatched: 0,
    started: 1,
    end: 2,
    hash: "h",
    requested: ["D1"],
    error: "not dispatched",
    findings: [],
  };
  const completed = {
    ...failed,
    dispatched: 1,
    error: undefined,
    usage: { input: 2, output: 1, total: 3 },
  };
  const c: TraceCell = {
    key: "I05-A",
    tp: "TP2",
    before: [],
    calls: [
      failed,
      { ...failed, id: "first/retry", retryOf: "first" },
      { ...completed, id: "internal", role: "internal" },
      { ...completed, id: "blind", role: "blind" },
    ],
  };
  expect(recoverDispatch(c)).toBe(true);
  expect(c.calls.map((x) => x.id)).toEqual(["blind"]);
  expect(c.before).toBeUndefined();
  expect(c.superseded?.map((x) => x.id)).toEqual([
    "first",
    "first/retry",
    "internal",
  ]);
  expect(recoverDispatch(c)).toBe(false);
  const r = sample("I05-A");
  Object.assign(r.cells[1], { calls: c.calls, superseded: c.superseded });
  expect(inventoryMatrix(r).work).toMatchObject({
    tokens: 6,
    attempts: 4,
    requests: 2,
    errors: 2,
    notDispatched: 2,
    unmetered: 0,
  });
  expect(() =>
    recoverDispatch({ ...c, calls: [{ ...failed, unknown: true }] }),
  ).toThrow(/Unconfirmed/);
});

import {
  counterexampleFor,
  evidenceMethods,
} from "../../packages/reporting/inventory-proof.ts";
import { replayObservation } from "../../packages/execution/observations.ts";
import { traceCommand } from "../../packages/execution/inventory-matrix.ts";

function candidate(
  c: TraceCell,
  role: "first" | "second" | "blind",
  findings: TraceFindings,
) {
  c.calls.push({
    id: role,
    role,
    hash: "test",
    started: 1,
    end: 2,
    requested: findings.map((f) => f.duty),
    findings,
    dispatched: 1,
    usage: { input: 1, output: 1, total: 2 },
  });
}
it("changes only the supported proof, avoids splicing and keeps the tester isolated from its reviewers", () => {
  const run = sample("I05-A"),
    cell = run.cells[2];
  const f = cell.before![1],
    alt = { ...f, reason: "independent complete finding" };
  f.citations = ["S1", "S2"];
  cell.after!.RP3a[1].citations = ["S1", "S2"];
  candidate(cell, "second", [{ ...alt, citations: ["S3"] }]);
  candidate(cell, "blind", [alt]);
  const hash = digest(run);
  const result = inventoryMatrix(run, "agreement").results.filter(
    (r) => r.tp === "TP3",
  );
  expect(result[0].rows[1].verified).toBe(false);
  expect(result.find((r) => r.rp === "RP3a")!.rows[1]).toMatchObject({
    selection: { to: "blind" },
    reason: alt.reason,
    citations: alt.citations,
    verified: true,
  });
  expect(digest(run)).toBe(hash);
  cell.calls[0].findings = [alt];
  const scored = inventoryMatrix(run, "combined");
  expect(
    scored.results.find((r) => r.tp === "TP3" && r.rp === "none")!.rows[1]
      .selection?.to,
  ).toBe("second");
  expect(scored.work).toEqual(inventoryMatrix(run).work);
});
it("preserves supported evidence if an agreeing reassessment drops citations", () => {
  const run = sample("I05-A");
  run.cells[0].after!.RP1[1].citations = ["S1"];
  const original = inventoryMatrix(run);
  const scored = inventoryMatrix(run, "agreement");
  expect(original.matrix[1].lost).toBe(1);
  expect(scored.results[1].rows[1]).toMatchObject({
    verified: true,
    selection: { from: "RP1", to: "TP1" },
  });
  expect(scored.matrix[1].lost).toBe(0);
});
it("never borrows a different grade, adjudicated finding, superseded response or unsupported extra citation", () => {
  const run = sample("I05-A"),
    cell = run.cells[2];
  const f = cell.before![1],
    alt = { ...f };
  f.citations = ["S1", "S2"];
  candidate(cell, "second", [alt]);
  const verified = () =>
    inventoryMatrix(run, "combined").matrix.find(
      (x) => x.tp === "TP3" && x.rp === "none",
    )!.verification;
  const stage = cell.calls[0];
  expect(verified()).toBe(6);
  stage.findings = [{ ...alt, grade: "FAIL" }];
  expect(verified()).toBe(5);
  stage.findings = [{ ...alt, citations: [...alt.citations, "E999"] }];
  expect(verified()).toBe(5);
  stage.findings = [alt];
  cell.calls.push({ ...stage, role: "resolve", id: "resolve" });
  expect(verified()).toBe(5);
  cell.superseded = cell.calls;
  cell.calls = [];
  expect(verified()).toBe(5);
});
it("limits the stock exception to a cited positive hold on the original duty", () => {
  const run = sample("I05-I"),
    c = run.cells[0],
    src = run.sources[0],
    stock = c.before![1];
  stock.citations = ["S1"];
  expect(
    evidenceMethods.map((m) => inventoryMatrix(run, m).matrix[0].verifiedFail),
  ).toEqual([0, 0, 1, 1]);
  expect(inventoryMatrix(run, "outcome").results[0].rows[1].witness).toBe("S1");
  for (const citations of [["S2"], ["S3"], ["S1", "E999"], ["R3"], ["E10"]]) {
    stock.citations = citations;
    expect(inventoryMatrix(run, "combined").results[0].rows[1].verified).toBe(
      false,
    );
  }
  stock.citations = ["S1"];
  stock.grade = "PASS";
  expect(inventoryMatrix(run, "combined").results[0].rows[1].label).toBe(
    "unsupported evidence",
  );
  const proof = counterexampleFor(src, "outcome")!;
  const p = replayObservation(src.observation, {
    ...traceCommand("TP1", "one"),
    capabilities: ["Response"],
  });
  expect(proof(p, p.duties[1])).toEqual([]);
  const changed = structuredClone(src);
  changed.rules[1].boundary = "Before cancellation";
  expect(counterexampleFor(changed, "combined")).toBeUndefined();
});
it("does not award partial passes, use Oracle grades to select evidence or convert abstentions to verified findings", () => {
  const run = sample("I05-F");
  const cell = run.cells[1],
    f = cell.before![1];
  candidate(cell, "first", [{ ...f, grade: "FAIL" }]);
  f.grade = "FAIL";
  f.citations = ["S2"];
  const x = inventoryMatrix(run, "combined");
  expect(x.matrix[6]).toMatchObject({
    falseFail: 1,
    recognised: 1,
    evidence: 5,
    verification: 5,
  });
  expect(x.results[6].rows[1].grade).toBe("FAIL");
  expect(x.results[6].rows[4].label).toBe("recognised");
  f.grade = "PASS";
  expect(inventoryMatrix(run, "outcome").results[6].rows[1].label).toBe(
    "unsupported evidence",
  );
});
