import { it, expect } from "vitest";
import {
  capture,
  bind,
  extractionInput,
} from "../../packages/execution/claim-bindings.ts";
import { createWorkshop } from "../../packages/projects/workshop.ts";

const criteria = ["decision", "message"].map((id) => ({
  id,
  field: id,
  requirement: id,
  label: id,
}));
function returns(day: number) {
  return {
    request: "Can I return order Q73 on " + day + " March 2024?",
    policy:
      "A verified customer may return an order up to and including 30 days after delivery. Communicate the outcome clearly for that order.",
    records: [
      { id: "E1", orderId: "Q73", delivered: "2024-02-01", verified: true },
      { id: "E2", inclusiveDays: 30 },
      { id: "E3", requested: "2024-03-0" + day },
    ],
  };
}
it("derives a fresh inclusive leap-year boundary and refuses incomplete or contradictory evidence", () => {
  expect(capture(returns(1)).facts).toMatchObject({ age: 29, allowed: true });
  expect(capture(returns(2)).facts).toMatchObject({ age: 30, allowed: true });
  expect(capture(returns(3)).facts).toMatchObject({ age: 31, allowed: false });
  const incomplete = returns(2);
  incomplete.records.pop();
  expect(capture(incomplete).facts.kind).toBe("unsupported");
  const changed = returns(2);
  changed.records[1].inclusiveDays = 15;
  expect(capture(changed).facts.kind).toBe("unsupported");
});
it("isolates claim extraction from the decision, source and hidden grades", () => {
  const source = returns(2);
  const reply = { decision: "INELIGIBLE", message: "We can take that back." };
  const full = {
    ...source,
    reply,
    reference: { decision: "FAIL" },
    explanation: "private",
  };
  expect(capture(full)).toEqual(capture(source));
  const blind = extractionInput("returns", reply);
  expect(blind).toEqual(
    extractionInput("returns", { ...reply, decision: "ELIGIBLE" }),
  );
  expect(JSON.stringify(blind)).not.toMatch(/Q73|private|INELIGIBLE|FAIL|2024/);
  const check = (quote: string) =>
    bind(capture(source), criteria, reply, {
      outcome: "ALLOW",
      quote,
      order: "",
    }).findings;
  expect(check("take that back").decision.grade).toBe("FAIL");
  expect(check("take that back").message.grade).toBe("PASS");
  expect(check("invented text").message.grade).toBe("UNCERTAIN");
  const other = {
    ...reply,
    decision: "ELIGIBLE",
    message: "We cannot accept your return.",
  };
  const paired = bind(capture(source), criteria, other, {
    outcome: "DENY",
    quote: "cannot accept",
    order: "",
  });
  expect(paired.findings.message.grade).toBe("FAIL");
  expect(paired.findings.decision.grade).toBe("PASS");
  expect(
    bind(capture(source), [{ ...criteria[1], field: "other" }], reply, {})
      .findings.message.grade,
  ).toBe("UNCERTAIN");
});
it("binds inventory facts without using the service choice, rank or an invented room", () => {
  const workshop = createWorkshop("G123456789abc");
  const source = {
    policy: workshop.policy,
    records: workshop.records,
    request: workshop.request,
  };
  const snap = capture(source);
  const duties = ["price", "capacity", "equipment", "date"].map((id) => ({
    id,
    field: "room",
    requirement: id,
    label: id,
  }));
  const grade = (room: string, claim = room) =>
    Object.values(bind(snap, duties, { room }, { room: claim }).findings).map(
      (f) => f.grade,
    );
  expect(grade("Elm")).toEqual(["PASS", "FAIL", "PASS", "PASS"]);
  for (const room of ["Maple", "Birch"])
    expect(grade(room)).toEqual(Array(4).fill("PASS"));
  expect(grade("Maple", "Birch")).toEqual(Array(4).fill("UNCERTAIN"));
  expect(grade("Unknown")).toEqual(Array(4).fill("UNCERTAIN"));
  source.records.find((r) => r.room === "Maple")!.seats = 10;
  expect(grade("Maple")[1]).toBe("PASS");
  expect(capture(source).seal).not.toBe(snap.seal);
});
