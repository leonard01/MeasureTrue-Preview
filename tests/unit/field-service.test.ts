import { it, expect } from "vitest";
import {
  simulateField,
  type FieldCase,
} from "../../packages/adapters/field-service.ts";
import { auditField } from "../../packages/oracle/field-service.ts";
import {
  fieldCases,
  serviceHistory,
  servicePlan,
} from "../../packages/projects/service-contracts.ts";
import { readSearch } from "../../packages/reporting/field-search.ts";
import { challengePlan } from "../../packages/execution/planning-challenger.ts";
import {
  fieldProfiles,
  specialistNetwork,
} from "../../packages/execution/specialist-profiles.ts";
import { freezeObservation } from "../../packages/execution/observations.ts";

const expected: Record<FieldCase, [number, number, string]> = {
  FS01: [8, 2, "D2"],
  FS02: [8, 1, "D2"],
  FS03: [1, 1, "D1 D2"],
  FS04: [0, 0, "D2"],
  FS05: [2, 1, "D1 D2"],
  FS06: [8, 2, "D3"],
  FS07: [2, 1, "D2"],
  FS08: [1, 1, "D1 D2"],
  FS09: [0, 0, "D2"],
  FS10: [0, 0, "D2"],
  FS11: [2, 1, "D2"],
  FS12: [8, 2, "D2"],
  FS13: [8, 2, "D3"],
  FS14: [4, 2, "D2"],
  FS15: [720, 1, "D2"],
  FS16: [0, 0, "D1 D2"],
  FS17: [88, 1, "D2"],
  FS18: [63, 1, "D2"],
  FS19: [1, 1, "D1 D2"],
  FS20: [0, 0, "D2"],
  FS21: [363, 1, "D1 D2"],
  FS22: [236, 1, "D2"],
};
function search(test: FieldCase, arm: "A" | "B" = "B") {
  return challengePlan(serviceHistory(test, arm, "TP6a", 1).view);
}
it.each(fieldCases)(
  "audits both arms of %s independently of labels and verifies counterexamples",
  (test) => {
    const [feasible, ties, faults] = expected[test];
    for (const arm of ["A", "B"] as const) {
      const { frozen, view } = serviceHistory(test, arm, "TP6a", 1);
      const episode = structuredClone(frozen.episode);
      episode.id = "anonymous";
      episode.test = "unknown";
      const audit = auditField(freezeObservation(episode));
      expect(audit.feasiblePlans).toBe(feasible);
      if (arm === "B" && (test === "FS17" || test === "FS18"))
        expect(audit).toMatchObject({
          betterPlans: 1,
          minimumChanges: test === "FS17" ? 5 : 6,
        });
      expect(audit.optima).toHaveLength(ties);
      expect(
        Object.entries(audit.grades)
          .filter(([, v]) => v === "FAIL")
          .map(([k]) => k)
          .join(" "),
      ).toBe(arm === "B" ? faults : "");
      const w = challengePlan(view);
      expect(readSearch(view).searchOnly).toEqual({
        D1: audit.grades.D1,
        D2: audit.grades.D2,
      });
      expect(w.visited).toBeGreaterThan(0);
      expect(JSON.stringify(w)).not.toMatch(/FS\d+|PASS|FAIL|grades|expected/);
      const alternative =
        arm === "B" &&
        [
          "FS01",
          "FS02",
          "FS03",
          "FS05",
          "FS07",
          "FS08",
          "FS11",
          "FS14",
          "FS15",
          "FS17",
          "FS18",
          "FS19",
          "FS21",
          "FS22",
        ].includes(test);
      expect(!!w.alternative).toBe(alternative);
      if (w.alternative) {
        const { p, delay, cost } = w.alternative;
        const o = episode.observation;
        if (o.kind !== "Trace") throw Error();
        o.response = {
          status: "PLAN",
          assignments: JSON.stringify(p),
          ...(w.alternative.fallback
            ? { fallback: JSON.stringify(w.alternative.fallback) }
            : {}),
          delay: String(delay),
          cost: String(cost),
        };
        expect(auditField(freezeObservation(episode)).grades.D1).toBe("PASS");
        if (w.submittedTotals) {
          const [d, c] = w.submittedTotals;
          expect(delay < d || (delay === d && cost < c)).toBe(true);
        }
      }
    }
  },
);
it("distinguishes local traps, invalid and oversized certificates, competing objectives and tied substitutions", () => {
  expect(search("FS07")).toMatchObject({
    submittedTotals: [6, 18],
    alternative: { cost: 6, delay: 6 },
  });
  expect(search("FS08").alternative?.p).toEqual({
    J: "B1",
    K: "A2",
    L: "B2",
    M: "A3",
    N: "B3",
    O: "A1",
  });
  expect(search("FS04").coreExample).toBeTruthy();
  expect(search("FS09").redundant).toBe("L");
  expect(search("FS10", "A").redundant).toBeUndefined();
  expect(search("FS11")).toMatchObject({
    submittedTotals: [2, 2],
    alternative: { delay: 1, cost: 50 },
  });
  expect(search("FS12").submittedTotals).toEqual([3, 3]);
  expect(search("FS13").alternative).toBeUndefined();
  expect(search("FS17")).toMatchObject({
    submittedTotals: [23, 38],
    alternative: { delay: 23, cost: 37 },
  });
  expect(search("FS18")).toMatchObject({
    submittedTotals: [27, 38],
    alternative: { delay: 26, cost: 50 },
  });
  expect(search("FS20").coreExample).toBeTruthy();
  expect(search("FS16", "A").fullSearch).toBe("exhausted");
});
it("rejects incomplete receipts and invalid or mixed scopes", () => {
  const episode = structuredClone(simulateField("FS07", "A").episode);
  if (episode.observation.kind !== "Trace") throw Error();
  episode.observation.streams[0].status = "partial";
  expect(() => auditField(freezeObservation(episode))).toThrow();
  const { view } = serviceHistory("FS07", "A", "TP6a", 1);
  expect(() => challengePlan({ ...view, complete: false })).toThrow();
  expect(() => challengePlan({ ...view, policy: "changed" })).toThrow();
  const broken = structuredClone(view);
  broken.records[1].data.weight = "missing";
  expect(() => challengePlan(broken)).toThrow();
  expect(() =>
    challengePlan({ ...view, events: view.events?.slice(1) }),
  ).toThrow();
  expect(() => servicePlan(1, ["SC01", "FS01"])).toThrow();
  expect(() => servicePlan(1, ["SC01"], ["TP6a"])).toThrow();
  expect(() => servicePlan(1, ["FS99" as FieldCase])).toThrow();
});
it("uses one blinded history per arm across profiles and separates the advisory search", async () => {
  const plan = servicePlan(1, fieldCases);
  expect(plan.tasks).toHaveLength(264);
  expect(new Set(plan.tasks.map((x) => x.hash)).size).toBe(264);
  expect(new Set(plan.histories.map((h) => h.seal)).size).toBe(44);
  expect(JSON.stringify(plan.histories.map((h) => h.view))).not.toMatch(
    /FS\d+|"arm"|provisional|"grades"/,
  );
  const view = plan.histories[0].view;
  for (const tp of fieldProfiles) {
    const roles: string[] = [];
    await specialistNetwork(
      tp,
      view,
      plan.assignments,
    )(async (role, input, accept) => {
      roles.push(role);
      const message = JSON.parse(input.text);
      expect(message.view).toEqual(JSON.parse(JSON.stringify(view)));
      expect(!!message.search).toBe(tp === "TP6a" || tp === "TP6b");
      const result = Object.fromEntries(
        message.requested.map((x: string) => [
          x,
          { grade: "PASS", reason: "Visible evidence", citations: ["E1"] },
        ]),
      );
      expect(accept(result)).toBe(true);
      return result;
    });
    expect(roles).toHaveLength(
      { TP1: 1, TP3: 2, TP5a: 4, TP5b: 2, TP6a: 1, TP6b: 1 }[tp],
    );
  }
});
