import { expect, it } from "vitest";
import { veracity } from "../../apps/api/veracity.ts";
import { fixtures } from "../veracity-fixtures.ts";
import { batchFor } from "../../packages/oracle/pack.ts";
import { openStore } from "../../packages/persistence/index.ts";
import { sources, runStudy, pinInputs } from "../../packages/veracity/index.ts";
import { runChange } from "../../packages/veracity/mutations.ts";

it("keeps private judgments out of the challenger and separates fresh controls from development", () => {
  const states = fixtures();
  const before = structuredClone(states);
  const pins = pinInputs(states);
  const r = runStudy(pins);
  expect(states).toEqual(before);
  expect(runStudy(pins)).toEqual(r);
  expect(r.cases).toHaveLength(12);
  expect(JSON.stringify(r.cases.map((c) => c.input))).not.toMatch(
    /"reference"|"expected"|"reviews"|"note"|"grades"|"T09"/,
  );
  expect(r.development.weak).toMatchObject({
    valid: 4,
    invalid: 4,
    rejected: 1,
    accepted: 2,
    correct: 17,
    duties: 20,
  });
  expect(r.development.candidate).toMatchObject({
    correct: 20,
    open: 0,
    rejected: 0,
    accepted: 0,
  });
  expect(r.reserve.candidate).toMatchObject({
    total: 4,
    open: 4,
    ungraded: 6,
    correct: 4,
    duties: 10,
  });
  expect(r.cases.find((c) => c.key === "T09-0")?.observed).toMatchObject({
    grades: { question: "OPEN" },
    hint: expect.any(String),
  });
  expect(
    r.cases.find((c) => c.key === "T08-1")?.observed.grades.explanation,
  ).toBe("FAIL");
});
it("finds the boundary survivor and isolates coverage loss, equivalent rules and invalid runs", () => {
  const r = runStudy(pinInputs(fixtures()));
  expect(r.initial).toMatchObject({ detected: 4, total: 6 });
  expect(r.expanded).toMatchObject({
    detected: 5,
    total: 5,
    counts: { Unresolved: 1, Equivalent: 1 },
  });
  const exclusive = r.mutations.find((m) => m.variant === "exclusive")!;
  expect(exclusive.initial).toBe("Survived");
  expect(exclusive.probes.find((p) => p.state === "Detected")).toMatchObject({
    label: "File on day 30",
    before: "FAIL",
    after: "PASS",
  });
  expect(r.mutations.find((m) => m.variant === "literalReceipt")).toMatchObject(
    { initial: "Survived", expanded: "Unresolved" },
  );
  expect(r.relations.map((t) => t.status)).toEqual(Array(8).fill("Matched"));
  const example = structuredClone(r.cases[0]);
  expect(
    runChange(exclusive, [example], () => {
      throw Error("unavailable");
    }).expanded,
  ).toBe("Execution failure");
  example.input.evidence.records = [];
  expect(runChange(exclusive, [example]).expanded).toBe("Invalid fixture");
});
it("keeps disputed references out of the scored examples", () => {
  const states = fixtures();
  states[1].reviews[1].answers.question = "PASS";
  const r = runStudy(pinInputs(states));
  expect(r.cases.find((c) => c.key === "T09-0")).toMatchObject({
    disagreement: true,
    expected: { question: "UNCERTAIN" },
  });
  expect(r.development.candidate).toMatchObject({ unresolved: 1, duties: 18 });
});
it("gates on approvals, rejects stale actions and replays separately reviewed corrections without changing approvals", async () => {
  const store = await openStore(":memory:");
  try {
    const service = veracity(store);
    expect((await service.view()).blocked).toEqual(["T08", "T09"]);
    const states = fixtures();
    await store.saveRows(
      sources.map((s, i) => ({
        pack: batchFor(s.id).pack,
        test: s.id,
        version: 1,
        state: states[i],
      })),
    );
    const key = (await service.view()).key!;
    const run = { key, sequence: 0, action: "run" };
    const first = await service.act(run);
    expect(first.latest?.decisions).toEqual({});
    await expect(service.act(run)).rejects.toThrow(/changed/);
    const challenge = {
      key,
      group: "T09",
      action: "challenge",
      caseKey: "T09-0",
      duty: "question",
      grade: "PASS",
      reason: "Check a weaker interpretation",
      sequence: 1,
    };
    await expect(service.act({ ...challenge, grade: "FAIL" })).rejects.toThrow(
      /different/,
    );
    expect((await service.act(challenge)).latest?.draft?.revision).toBe(2);
    await expect(service.act({ ...run, sequence: 2 })).rejects.toThrow(/draft/);
    const reject = await service.act({
      key,
      action: "reject",
      sequence: 2,
      group: "T09",
    });
    expect(reject.latest?.revision).toBe(1);
    await service.act({ ...challenge, sequence: 3 });
    const review = await service.act({
      key,
      action: "accept",
      sequence: 4,
      group: "T09",
    });
    expect(review.latest?.revision).toBe(2);
    expect(review.latest?.study.development.candidate.rejected).toBe(1);
    expect(first.latest?.study.development.candidate.rejected).toBe(0);
    await service.act({ key, action: "defer", group: "T08", sequence: 5 });
    await service.act({ key, action: "confirm", group: "T08", sequence: 6 });
    const replay = await service.act({ ...run, sequence: 7 });
    expect(replay.latest?.study).toEqual(review.latest?.study);
    expect(replay.latest?.decisions).toEqual({
      T08: "Confirmed",
      T09: "Revised in sandbox",
    });
    expect(replay.history).toHaveLength(8);
    expect(await Promise.all(sources.map((s) => store.read(s)))).toEqual(
      states,
    );
  } finally {
    store.close();
  }
});
