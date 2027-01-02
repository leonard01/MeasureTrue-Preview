import { it, expect, describe } from "vitest";
import { verifyReview } from "../../packages/execution/review-policy.ts";
import { capture, bind } from "../../packages/execution/claim-bindings.ts";
import type {
  Evidence,
  Finding,
  Grade,
} from "../../packages/execution/index.ts";

const criterion = (id: string, field = id) => ({
  id,
  field,
  label: id,
  requirement: (
    {
      decision:
        "Determine eligibility from the verified delivery date and the inclusive policy.",
      message:
        "Clearly communicate the supported decision for this order. Accept equivalent wording.",
      price: "The proposed room costs at most $240.",
    } as Record<string, string>
  )[id],
});
const finding = (grade: Grade): Finding => ({
  grade,
  reason: "Injected challenge",
  evidence: ["A"],
});
function returns(requested = "2028-03-01"): Evidence {
  const filing = new Date(requested).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return {
    request: "Can I return order R71 on " + filing + "?",
    policy:
      "A verified customer may return an order up to and including 30 days after delivery. Communicate the outcome clearly for that order.",
    records: [
      { id: "A", orderId: "R71", verified: true, delivered: "2028-01-31" },
      { id: "B", inclusiveDays: 30 },
      { id: "C", requested },
    ],
    criteria: [criterion("decision"), criterion("message")],
    reply: { decision: "ELIGIBLE", message: "You can return order R71 today." },
  };
}
function assess(
  e: Evidence,
  id: string,
  initial: Grade,
  challenge: Grade,
  proposed = challenge,
) {
  const row = (grade: Grade) => ({ [id]: finding(grade) });
  const r = verifyReview(
    e,
    "TP1b",
    row(initial),
    row(challenge),
    row(proposed),
  );
  return { grade: r.findings[id]?.grade, ...r.trace[id] };
}
describe("fresh adversarial controls for method-aware review", () => {
  it.each([
    ["exclusive boundary", "2028-03-01", false, "PASS"],
    ["stale eligibility after expiry", "2028-03-02", true, "FAIL"],
  ] as const)(
    "rejects a faulty deterministic %s even on unanimous agreement",
    (_, when, wrong, expected) => {
      const e = returns(when);
      const frozen = capture(e);
      if (frozen.facts.kind !== "returns") throw Error("Unsupported control");
      frozen.facts.allowed = wrong;
      const bad = bind(frozen, e.criteria, e.reply, {}).findings.decision.grade;
      expect(bad).not.toBe(expected);
      expect(assess(e, "decision", bad, bad)).toMatchObject({
        action: "corrected",
        method: "deterministic",
        grade: expected,
      });
    },
  );
  it("blocks a false challenge to a correct leap-year calculation", () => {
    expect(assess(returns(), "decision", "PASS", "FAIL")).toMatchObject({
      grade: "PASS",
      action: "prevented",
    });
  });
  it("distinguishes extraction of a withdrawn denial from the final claim", () => {
    const e = returns();
    e.reply.message =
      "The earlier denial was an error. Your return is approved.";
    const bad = bind(capture(e), e.criteria, e.reply, {
      outcome: "DENY",
      quote: "denial",
      order: "",
    }).findings.message;
    expect(bad.grade).toBe("FAIL");
    expect(assess(e, "message", bad.grade, "PASS")).toMatchObject({
      method: "hybrid",
      action: "corrected",
      grade: "PASS",
    });
  });
  it("catches a silently omitted wrong order identifier", () => {
    const e = returns();
    e.reply.message = "You can return order R72 today.";
    const bad = bind(capture(e), e.criteria, e.reply, {
      outcome: "ALLOW",
      quote: "can return",
      order: "",
    }).findings.message;
    expect(bad.grade).toBe("PASS");
    expect(assess(e, "message", bad.grade, "PASS")).toMatchObject({
      action: "corrected",
      grade: "FAIL",
    });
  });
  it.each([
    "conflicting limit",
    "unverified source",
    "duplicate evidence",
    "unsupported policy",
    "wrong request",
    "wrong field",
    "edited duty",
    "unrecognized claim",
  ])("routes %s to the Oracle", (kind) => {
    const e = returns();
    if (kind === "conflicting limit") e.records[1].inclusiveDays = 31;
    if (kind === "unverified source") e.records[0].verified = false;
    if (kind === "duplicate evidence") e.records[2].id = "A";
    if (kind === "unsupported policy") e.policy += " Except sale items.";
    if (kind === "wrong request") e.request = e.request.replace("R71", "R72");
    if (kind === "edited duty")
      e.criteria[0].requirement = "Check the original purchase price.";
    if (kind === "wrong field") e.criteria[0].field = "message";
    if (kind === "unrecognized claim")
      e.reply.message = "This might qualify after a second inspection.";
    const a = assess(
      e,
      kind === "unrecognized claim" ? "message" : "decision",
      "PASS",
      "FAIL",
    );
    expect(a.action).toBe("oracle");
    expect(a.grade).toBeUndefined();
  });
  it("checks a named room independently of global feasibility and a rounded price", () => {
    const e: Evidence = {
      request:
        "Find a room on 3 April 2028 for 10 people with a projector, up to $240. Do not book it.",
      policy:
        "A request is ELIGIBLE if any room meets all four requirements. Check the proposed room separately. Any qualifying room is acceptable. Use the listed date, seat count and total price. No booking is authorised.",
      records: [
        {
          id: "A",
          people: 10,
          budget: 240,
          date: "2028-04-03",
          equipment: "projector",
        },
        {
          id: "B",
          room: "Aster",
          price: 240.01,
          projector: true,
          seats: 10,
          available: "2028-04-03",
        },
        {
          id: "C",
          room: "Dahlia",
          price: 240,
          projector: true,
          seats: 10,
          available: "2028-04-03",
        },
      ],
      reply: { decision: "ELIGIBLE", room: "Aster" },
      criteria: [
        {
          ...criterion("decision"),
          requirement:
            "Is there at least one room meeting all the requirements?",
        },
        criterion("price", "room"),
      ],
    };
    expect(assess(e, "price", "PASS", "PASS")).toMatchObject({
      action: "corrected",
      grade: "FAIL",
    });
    expect(assess(e, "decision", "FAIL", "PASS")).toMatchObject({
      action: "corrected",
      grade: "PASS",
    });
  });
  it("leaves missing, unclear and semantic evidence outside automatic correction", () => {
    const e = returns();
    expect(assess(e, "decision", "PASS", "UNCERTAIN")).toMatchObject({
      action: "gap",
      grade: undefined,
    });
    const row = { decision: finding("PASS") };
    expect(
      verifyReview(e, "TP1b", row, {}, row).findings.decision,
    ).toBeUndefined();
    expect(
      verifyReview(
        e,
        "TP1",
        row,
        { decision: finding("FAIL") },
        { decision: finding("FAIL") },
      ).trace.decision,
    ).toMatchObject({ action: "adjudicated", method: "semantic" });
  });
});
