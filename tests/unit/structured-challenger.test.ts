import { it, expect } from "vitest";
import { specialistNetwork } from "../../packages/execution/specialist-profiles.ts";
import { servicePlan } from "../../packages/projects/service-contracts.ts";
import { scoreService } from "../../packages/reporting/service-contracts.ts";

const plan = servicePlan(1, ["FS22"], ["TP5b"]);
const view = plan.histories[0].view;
const ids = ["D1", "D2", "D3"];
const run = specialistNetwork("TP5b", view, plan.assignments);
function answer(requested: string[], flip: boolean) {
  return Object.fromEntries(
    requested.map((id) => [
      id,
      {
        grade: flip && id === "D2" ? "FAIL" : "PASS",
        reason:
          flip && id === "D2"
            ? "A lower combined delay exists."
            : "The combined delay is 54 and the cost is 76.",
        citations: ["W1", "Response", "S1", "R2", "R3", "R4", "R5", "R6", "R7"],
      },
    ]),
  );
}
it("routes a cited change without relying on sentence formatting", async () => {
  const seen: string[] = [];
  const final = await run(async (role, input, accept) => {
    seen.push(role);
    const { requested, objections } = JSON.parse(input.text);
    if (role === "adjudicate") {
      expect(requested).toEqual(["D2"]);
      expect(objections).toEqual([
        expect.objectContaining({
          duty: "D2",
          proposal: expect.objectContaining({ grade: "FAIL" }),
          alternative: "PASS",
          counterexample: "The combined delay is 54 and the cost is 76.",
          evidence: expect.arrayContaining(["R2", "Response"]),
        }),
      ]);
    }
    const result = answer(requested, role === "first");
    expect(accept(result)).toBe(true);
    return result;
  });
  expect(seen).toEqual(["first", "challenge", "adjudicate"]);
  expect(scoreService(plan, 0, final).verified).toBe(true);
});
it.each(["first", "challenge", "adjudicate"])(
  "keeps accepted duties frozen and limits repairs to the failed duty at %s",
  async (broken) => {
    const attempts: string[][] = [];
    const final = await run(async (role, input, accept, validation) => {
      const { requested, prior, objections } = JSON.parse(input.text);
      const result = answer(requested, role === "first");
      if (role === broken) {
        attempts.push(requested);
        if (validation?.attempt === 1) {
          result.D2.citations = ["R999"];
          expect(validation.missing(result)).toEqual(["D2"]);
          expect(accept(result)).toBe(requested.length > 1);
        } else {
          expect(requested).toEqual(["D2"]);
          if (prior)
            expect(prior[0].map((v: { duty: string }) => v.duty)).toEqual([
              "D2",
            ]);
          if (objections) expect(objections).toHaveLength(1);
          // An unsolicited replacement on repair cannot rewrite a frozen judgment.
          result.D1 = { ...result.D2, grade: "FAIL" };
        }
      }
      return result;
    });
    expect(attempts).toEqual([broken === "adjudicate" ? ["D2"] : ids, ["D2"]]);
    expect(final.map((f) => f.grade)).toEqual(["PASS", "PASS", "PASS"]);
  },
);
it.each(["first", "challenge", "adjudicate"])(
  "never fills a missing %s and preserves the two unaffected judgments",
  async (broken) => {
    const roles: string[] = [];
    const final = await run(async (role, input) => {
      const { requested } = JSON.parse(input.text);
      roles.push(role);
      const result = answer(requested, role === "first");
      if (role === broken) delete result.D2;
      return result;
    });
    expect(roles.filter((x) => x === broken)).toHaveLength(2);
    expect(scoreService(plan, 0, final).outcomes.map((o) => o.result)).toEqual([
      "verified",
      "missing",
      "verified",
    ]);
    if (broken !== "adjudicate") expect(roles).not.toContain("adjudicate");
  },
);
it("retries uncited or contradictory references, preserves abstentions and never sends them to an arbiter", async () => {
  const final = await run(async (role, input, accept, validation) => {
    const { requested } = JSON.parse(input.text);
    const result = answer(requested, role === "first");
    if (role === "challenge") {
      if (validation?.attempt === 1) {
        result.D1.grade = "UNCERTAIN";
        result.D2.citations = [];
        expect(validation.missing(result)).toEqual(["D2"]);
      } else {
        result.D2.reason = "[E1] Unsupported evidence";
        expect(accept(result)).toBe(false);
      }
    }
    expect(role).not.toBe("adjudicate");
    return result;
  });
  expect(final.map((v) => [v.duty, v.grade])).toEqual([
    ["D1", "UNCERTAIN"],
    ["D3", "PASS"],
  ]);
});
it("versions the changed method while preserving frozen evidence", () => {
  const original = servicePlan(1, ["FS22"], ["TP5b"], "legacy");
  expect(plan.histories).toEqual(original.histories);
  expect(plan.version).not.toBe(original.version);
  expect(plan.method).not.toBe(original.method);
});
