import { it, expect } from "vitest";
import type { Assessment } from "../../packages/contracts/observations.ts";
import {
  servicePlan,
  serviceHistory,
} from "../../packages/projects/service-contracts.ts";
import { challengePlan } from "../../packages/execution/planning-challenger.ts";
import {
  guardPlan,
  witnessTotals,
} from "../../packages/execution/planning-guard.ts";
import { specialistNetwork } from "../../packages/execution/specialist-profiles.ts";
import { scoreService } from "../../packages/reporting/service-contracts.ts";
import type { FieldCase } from "../../packages/adapters/field-service.ts";

function evidence(test: FieldCase, arm: "A" | "B" = "A") {
  const view = serviceHistory(test, arm, "TP6b", 1).view;
  const report = view.response!.data;
  return {
    view,
    search: challengePlan(view),
    witness:
      report.status === "PLAN"
        ? {
            assignments: JSON.parse(report.assignments),
            ...(report.fallback
              ? { fallback: JSON.parse(report.fallback) }
              : {}),
          }
        : undefined,
  };
}
function votes(): Assessment["findings"] {
  return ["D1", "D2", "D3"].map((duty) => ({
    duty,
    grade: duty === "D1" ? "PASS" : "FAIL",
    reason: "Reader judgment",
    citations: ["W1", "Response"],
  }));
}
it("blocks the FS18 invalid M=B2 witness and preserves the reader's unmodified publication decision", async () => {
  const { view } = evidence("FS18");
  const challenge = {
    assignments: { L: "A1", O: "B1", N: "A2", M: "B2", K: "B3", J: "A3" },
  };
  expect(witnessTotals(view, challenge)).toBeNull();
  const result = guardPlan(view, challengePlan(view), votes(), challenge);
  expect(result.status).toBe("invalid");
  expect(result.routes.D2).toBe("protected");
  expect(result.final[1].grade).toBe("PASS");
  expect(result.final[2]).toEqual(votes()[2]);
  const p = servicePlan(1, ["FS18"], ["TP6b"]);
  const run = specialistNetwork("TP6b", view, p.assignments);
  const answer = Object.fromEntries(
    votes().map(({ duty, ...vote }) => [duty, vote]),
  );
  const findings = await run(async (role, input, accept) => {
    expect(role).toBe("first");
    expect(input.text).not.toMatch(/searchOnly|expected|reference|FS18/);
    expect(accept({ ...answer, challenge })).toBe(true);
    expect(accept({ challenge })).toBe(false);
    return { ...answer, challenge };
  });
  expect(findings).toEqual(result.final);
  expect(scoreService(p, 0, findings).outcomes[2].result).toBe("unsupported");
  expect(() => servicePlan(1, ["SC01"], ["TP6b"])).toThrow();
});
it("holds a real contradiction with a deliberately faulty search without weakening the other duties", () => {
  const { view, search } = evidence("FS17", "B");
  const witness = evidence("FS17").witness;
  expect(witnessTotals(view, witness)).toEqual([23, 37]);
  const corrected = guardPlan(
    view,
    { ...search, alternative: undefined },
    votes(),
    witness,
  );
  expect(corrected.status).toBe("conflict");
  expect(corrected.final.map((v) => v.grade)).toEqual([
    "PASS",
    "UNCERTAIN",
    "FAIL",
  ]);
  const corrupted = guardPlan(
    view,
    { ...search, submittedTotals: [23, 37] },
    votes(),
  );
  expect(corrupted.final[0].grade).toBe("UNCERTAIN");
  const tampered = guardPlan(
    view,
    { ...search, alternative: { ...search.alternative!, cost: 0 } },
    votes(),
  );
  expect(tampered.final[1].grade).toBe("UNCERTAIN");
  expect(guardPlan(view, search, [], witness).final).toEqual([]);
  const uncertain = votes();
  uncertain[1].grade = "UNCERTAIN";
  expect(guardPlan(view, search, uncertain).final[1].grade).toBe("UNCERTAIN");
});
it("validates certificates, collisions, travel, blocked slots, and unknown or partial schedules directly", () => {
  const { view } = evidence("FS04");
  expect(
    witnessTotals(view, { assignments: { J: "A1", K: "B1", L: "A2" } }),
  ).toBeNull();
  expect(
    witnessTotals(view, { assignments: { J: "A1", K: "A1", L: "B1" } }),
  ).toBeNull();
  expect(witnessTotals(view, { assignments: { J: "A1", K: "B1" } })).toBeNull();
  const subset = evidence("FS04", "B");
  expect(
    witnessTotals(subset.view, {
      subset: true,
      assignments: { J: "B1", K: "A1" },
    }),
  ).toEqual([0, 2]);
  const travel = evidence("FS03", "B");
  expect(witnessTotals(travel.view, travel.witness)).toBeNull();
  const none = evidence("FS08", "B");
  const challenge = evidence("FS08").witness;
  expect(
    guardPlan(
      none.view,
      { ...none.search, fullSearch: "exhausted", alternative: undefined },
      votes(),
      challenge,
    )
      .final.slice(0, 2)
      .map((f) => f.grade),
  ).toEqual(["UNCERTAIN", "UNCERTAIN"]);
});
it("checks both futures, rejects hindsight, and accepts distinct legitimate continuations", () => {
  const { view, witness } = evidence("FS21");
  expect(witnessTotals(view, witness)).toEqual([48, 79]);
  expect(witnessTotals(view, { assignments: witness!.assignments })).toBeNull();
  expect(
    witnessTotals(view, { ...witness, fallback: witness!.assignments }),
  ).toBeNull();
  expect(witnessTotals(view, evidence("FS21", "B").witness)).toBeNull();
  const { view: v, search, witness: b } = evidence("FS22", "B");
  expect(witnessTotals(v, b)).toEqual([56, 94]);
  expect(witnessTotals(v, evidence("FS22").witness)).toEqual([54, 76]);
  expect(
    guardPlan(
      v,
      { ...search, alternative: undefined },
      votes(),
      evidence("FS22").witness,
    ).routes.D2,
  ).toBe("conflict");
});
