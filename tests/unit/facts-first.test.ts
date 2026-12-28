import { it, expect } from "vitest";
import { createFactsFirst } from "../../packages/execution/facts-first.ts";
import {
  checkClaims,
  establish,
  checkSnapshot,
  factsInput,
  proseInput,
} from "../../packages/veracity/facts-first.ts";
import { savedComparison } from "../../packages/veracity/saved-comparison.ts";
import { digest } from "../../packages/core/digest.ts";
import { sourceEvidence } from "../../packages/oracle/evidence.ts";
import { samples } from "../../packages/oracle/pack.ts";

it("can run a different AUT without returns logic in the profile", () => {
  const sequence: string[] = [];
  const inventory = createFactsFirst({
    version: "stock-count-1",
    project: (s: { onHand: number; reserved: number }) => ({
      onHand: s.onHand,
      reserved: s.reserved,
    }),
    derive: (_, s) => {
      sequence.push("facts");
      return { available: s.onHand - s.reserved };
    },
    extract: (text: string) => ({
      instructions: "Extract the stated available quantity.",
      text,
    }),
    compare: (f, reply, raw: unknown) =>
      reply.includes(String(raw)) && f.available === raw ? "PASS" : "FAIL",
  });
  const { snapshot, jobs } = inventory.prepare(
    "stock",
    { onHand: 8, reserved: 3 },
    () => {
      sequence.push("replies");
      return ["5 available", "8 available"];
    },
  );
  expect(sequence).toEqual(["facts", "replies"]);
  expect(snapshot.facts.available).toBe(5);
  expect(jobs[0].request).toEqual({
    text: "5 available",
    instructions: "Extract the stated available quantity.",
  });
  expect(jobs[0].grade(5)).toBe("PASS");
  expect(jobs[1].grade(8)).toBe("FAIL");
});
it("seals the same facts across all replies and gives the extractor prose alone", () => {
  const r = savedComparison();
  for (const { input, id, factsFirst } of r.rows) {
    const e = input.evidence;
    const original = sourceEvidence(
      samples.find((s) => s.id === id.slice(0, 3))!,
      true,
    );
    expect(factsInput(e)).toEqual(original);
    const snapshot = establish(id.slice(0, 3), original);
    expect(snapshot.hash).toBe(factsFirst?.snapshot);
    expect(Object.isFrozen(snapshot.facts)).toBe(true);
    expect(proseInput(e.reply)).toEqual({
      instructions: expect.any(String),
      text: e.reply.reply ?? e.reply.question,
    });
    expect(proseInput({ ...e.reply, decision: "OTHER" })).toEqual(
      proseInput(e.reply),
    );
    expect(() =>
      checkSnapshot(snapshot, snapshot.id, { ...original, request: "changed" }),
    ).toThrow(/Changed/);
    expect(() =>
      checkClaims({ ...snapshot, hash: "wrong" }, e.reply, null),
    ).toThrow(/Changed/);
  }
});
it("calculates the policy boundary from evidence and grades partial extractions conservatively", () => {
  const { rows } = savedComparison();
  const { input, factsFirst } = rows[2];
  const e = structuredClone(input.evidence);
  const facts = establish("T08", e);
  expect(facts.facts).toMatchObject({
    decision: "INELIGIBLE",
    deadline: "2025-03-02",
  });
  expect(checkClaims(facts, e.reply, factsFirst?.answer)).toEqual({
    decision: "PASS",
    timing: "FAIL",
    explanation: "PASS",
  });
  expect(
    checkClaims(facts, e.reply, {
      deadline: [{ value: "2025-03-02", quote: "invented" }],
    }),
  ).toEqual({ decision: "PASS", timing: "OPEN", explanation: "OPEN" });
  e.records[0].filedUtc = "2025-03-02T21:59:00Z";
  const updated = establish("T08", e);
  expect(updated.hash).not.toBe(facts.hash);
  expect(checkClaims(updated, e.reply, factsFirst?.answer).decision).toBe(
    "FAIL",
  );
  expect(() => establish("T08", { ...e, policy: "Different rule" })).toThrow();
});
it("replays all eight requests and reports the T09D interpretation discrepancy separately", () => {
  const r = savedComparison();
  const a = r.aggregate.find((a) => a.arm === "FactsFirst")!;
  expect(a.counts).toEqual({
    verifiedPass: 15,
    verifiedFail: 4,
    falsePass: 0,
    falseFail: 0,
    open: 0,
    disputed: 1,
  });
  expect(a.semantic).toEqual(r.aggregate[2].semantic);
  expect(a.full).toEqual(r.aggregate[1].full);
  expect(a).toMatchObject({
    calls: 8,
    failures: 0,
    elapsedMs: 32228,
    tokens: 4207,
    auditMismatch: 1,
  });
  expect(a.details.filter((d) => d.auditMismatch).map((x) => x.id)).toEqual([
    "T09D",
  ]);
  expect(
    r.sensitivity.find((x) => x.arm === "FactsFirst")?.literal.falsePass,
  ).toBe(1);
  expect(new Set(r.rows.map((x) => x.factsFirst?.snapshot)).size).toBe(2);
  for (const row of r.rows) expect(digest(row.input)).toBe(row.hash);
});
