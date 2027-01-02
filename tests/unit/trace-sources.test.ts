import { capabilities } from "../../packages/contracts/observations.ts";
import { it, expect } from "vitest";
import { digest } from "../../packages/core/digest.ts";
import { tracePlan, type Judgment } from "../../packages/oracle/live-trace.ts";
import {
  traceComparison,
  verifyTraceRun,
} from "../../packages/reporting/trace-oracles.ts";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import {
  inspectHistory,
  attachComparison,
  currentReview,
} from "../../packages/oracle/inventory-review.ts";
import { exampleRun } from "../trace-fixture.ts";
import { withTraceSources } from "../../packages/execution/trace-sources.ts";
import { replayObservation } from "../../packages/execution/observations.ts";
import { descriptions } from "../../packages/adapters/inventory.ts";
const capture = (key: string) =>
  prepareHistory(inventoryQueue.find((i) => i.key === "I05-" + key)!);
const plan = tracePlan(2);
const input = (key: string) =>
  JSON.parse(
    plan.jobs.find((j) => j.key === "I05-" + key)!.input.text,
  ) as ReturnType<typeof withTraceSources>;
it("reconstructs the original protocol and adds labels without changing trace content, setup or order", () => {
  const before = tracePlan(1);
  expect(before.protocol).toBe(
    "318b2f60b3b49d8046878ffeafa15e7d7cd8ed9b9f7918649adb6672a1c3d78e",
  );
  expect(before.seals).toEqual(plan.seals);
  expect(before.jobs.slice(0, 5)).toEqual(plan.jobs.slice(0, 5));
  for (const [i, job] of plan.jobs.entries()) {
    if (job.stage !== "trace") continue;
    const { sourceGuide, eventSources, events, ...rest } = JSON.parse(
      job.input.text,
    ) as ReturnType<typeof withTraceSources>;
    expect(sourceGuide).toBeTruthy();
    expect(eventSources.map((s) => s.description)).toEqual(
      Object.values(descriptions),
    );
    const original = before.jobs[i];
    expect({
      ...job,
      input: { ...job.input, text: original.input.text },
    }).toEqual(original);
    expect({
      ...rest,
      events: events.map(
        ({ reliability, windowStatus, sourceWindow, ...event }) => event,
      ),
    }).toEqual(JSON.parse(original.input.text));
  }
});
it("distinguishes F's absent posting stream, E's partial ledger, G's reliable occurrence and H's disputed receipts", () => {
  const ledger = (id: string) =>
    input(id).eventSources.find((s) => s.description === descriptions.ledger)!;
  expect(ledger("F").intervals).toEqual([
    { from: 0, to: 8000, status: "unavailable" },
  ]);
  expect(input("F").windows?.find((w) => w.id === "W2")?.source).not.toBe(
    ledger("F").source,
  );
  expect(ledger("E").intervals[0].status).toBe("partial");
  expect(input("G").events[9]).toMatchObject({
    id: "E10",
    sourceWindow: "W5",
    windowStatus: "partial",
    reliability: "witnessed",
  });
  expect(
    input("H")
      .events.filter((e) => e.reliability === "disputed")
      .map((e) => [e.id, e.sourceWindow]),
  ).toEqual([
    ["E10", "W5"],
    ["E13", "W5"],
  ]);
});
it("marks uncovered intervals without invalidating the rest of the source", () => {
  const p = structuredClone(
    replayObservation(capture("H").observation, {
      evaluator: "blind",
      round: "one",
      through: "full",
      capabilities: [...capabilities],
    }),
  );
  const w = p.view.windows!.find((w) => w.id === "W5")!;
  const t = p.view.events![9].recordedAt;
  w.from = t;
  w.to = t;
  const view = withTraceSources(p, descriptions, "guide");
  expect(view.events[9].reliability).toBe("disputed");
  expect(view.events[12].reliability).toBe("unverified");
  expect(
    view.eventSources
      .find((s) => s.source === w.source)
      ?.intervals.map((i) => i.status),
  ).toEqual(["unavailable", "conflicting", "unavailable"]);
  expect(() =>
    withTraceSources({ ...p, full: false }, descriptions, "guide"),
  ).toThrow();
});
it("links only the pinned original, keeps old disagreements out of current votes and maintains evidence holds", async () => {
  const original = await exampleRun(1);
  delete original.version;
  for (const c of original.calls.filter((c) => c.key === "I05-F"))
    (c.answer as Judgment).post.grade = "PASS";
  expect(verifyTraceRun(original)).toBeUndefined();
  const run = await exampleRun(2);
  run.baseline = { id: original.id, pin: digest(original) };
  const compare = traceComparison(run, original);
  for (const id of ["E", "F", "H"]) {
    const i = inspectHistory(capture(id));
    const live = compare("I05-" + id, i)!;
    const active = attachComparison(i, live);
    expect(currentReview(active, []).blocked).toBe(true);
    if (id === "F") {
      expect(
        live.original?.comparison.rows.find((r) => r.id === "post")?.disputed,
      ).toBe(true);
      expect(live.comparison?.rows.find((r) => r.id === "post")?.disputed).toBe(
        false,
      );
      const altered = traceComparison(run, {
        ...original,
        started: original.started - 1,
      })("I05-F", i)!;
      expect(altered.original).toBeUndefined();
      expect(altered.comparisonProblem).toBeTruthy();
      expect(attachComparison(i, altered).scope).toBe(active.scope);
    }
  }
});

it("recognises a cited source alias but never uses it as proof of an event", async () => {
  const run = await exampleRun();
  for (const call of run.calls.filter((c) => c.key === "I05-G"))
    (call.answer as Judgment).post.citations = ["E8", "Source2"];
  const live = traceComparison(run)("I05-G", inspectHistory(capture("G")))!;
  const posting = live.comparison!.rows.find((row) => row.id === "post")!;
  expect(posting.citationGap).toBe(true);
  expect(posting.profiles[0].checks[0].unknown).toEqual([]);
  expect(posting.profiles[0].checks[0].missing).toContain("E10");
});
