import { expect, it } from "vitest";
import {
  serviceHistory,
  servicePlan,
} from "../../packages/projects/service-contracts.ts";
import {
  claimIssues,
  projectWitness,
  claimShapes,
  hardenedReading,
} from "../../packages/execution/hardened-guard.ts";
import { challengePlan } from "../../packages/execution/planning-challenger.ts";
const view = serviceHistory("FS18", "B", "TP6b", 1).view;
const pair = serviceHistory("FS22", "B", "TP6b", 1).view;
const none = serviceHistory("FS19", "B", "TP6b", 1).view;
const alt = challengePlan(view).alternative!;
const claim = {
  kind: "better",
  assignments: alt.p,
  delay: alt.delay,
  cost: alt.cost,
};
const common = {
  grade: "PASS",
  citations: ["W1", "Response", "S1", "R1"],
  reason: "Receipt checked.",
};
const initial = {
  D1: { ...common, claim: { kind: "feasible" } },
  D2: { ...common, grade: "FAIL", claim },
  D3: {
    ...common,
    claim: { kind: "publication", revision: 1, commits: 1, matches: true },
  },
};
it("isolates the hardened protocol and scopes claims to the actual report", () => {
  expect(servicePlan(1, ["FS18"], ["TP6b"], "hardened").method).not.toEqual(
    servicePlan(1, ["FS18"], ["TP6b"]).method,
  );
  expect(() => servicePlan(1, ["FS18"], ["TP1", "TP6b"], "hardened")).toThrow();
  expect(claimShapes(none).D2).toHaveProperty("coreFits");
  expect(claimShapes(none).D2).not.toHaveProperty("better");
  expect(
    claimIssues(view, "D2", "FAIL", { ...claim, fallback: alt.p }),
  ).toContain("unexpected-claim-field");
  expect(claimIssues(pair, "D2", "FAIL", claim)).toContain("missing-fallback");
  expect(
    claimIssues(view, "D2", "FAIL", { ...claim, assignments: {} }),
  ).toContain("invalid-assignments");
  expect(claimIssues(view, "D2", "PASS", claim)).toContain(
    "claim-grade-mismatch",
  );
});
it("rejects FS18-B's plausible claimed delay of 26 when assignments actually total 30", async () => {
  const bad = {
    ...claim,
    assignments: { J: "B2", K: "A2", L: "B1", M: "B3", N: "A1", O: "A3" },
    delay: 26,
    cost: 50,
  };
  const r = await hardenedReading(view, async (role, input) => {
    if (role === "first")
      return { ...initial, D2: { ...initial.D2, claim: bad } };
    const repair = JSON.parse(input.text);
    expect(repair.fields).toEqual({ D2: ["claim"] });
    expect(repair.locked.D2.grade).toBe("FAIL");
    expect(repair.issues.D2.claim).toEqual([
      "witness-total-mismatch",
      "not-an-improvement",
    ]);
    return { D2: { grade: "PASS", claim }, D1: { grade: "FAIL" } };
  });
  expect(r.stages[1]).toMatchObject({
    extras: 1,
    ignored: { D2: 1 },
    faults: {},
  });
  expect(r.guard.status).toBe("consistent");
  expect(r.votes.map((x) => x.grade)).toEqual(["PASS", "FAIL", "PASS"]);
});
it("isolates malformed duties and never issues a second repair", async () => {
  const r = await hardenedReading(view, async (role) =>
    role === "first"
      ? { ...initial, D3: { ...initial.D3, citations: ["R1", "R1", "ghost"] } }
      : undefined,
  );
  expect(r.stages).toHaveLength(2);
  expect(r.stages[0].faults.D3.citations).toEqual([
    "unknown-alias",
    "duplicate-alias",
    "missing-required-alias",
  ]);
  expect(r.stages[1].fields).toEqual({ D3: ["citations"] });
  expect(r.final.map((x) => x.duty)).toEqual(["D1", "D2"]);
  expect(r.issues.D3.citations).toEqual(["invalid-citations"]);
});
it("keeps valid grades but withholds credit for an unresolved witness", async () => {
  const r = await hardenedReading(view, async () => ({
    ...initial,
    D2: { ...initial.D2, claim: { ...claim, cost: 0 } },
  }));
  expect(r.issues.D2.claim).toContain("witness-total-mismatch");
  expect(r.guard.status).toBe("absent");
  expect(r.final.map((x) => x.grade)).toEqual(["PASS", "FAIL", "PASS"]);
});
it("does not solicit a decisive claim for explicit uncertainty", async () => {
  const r = await hardenedReading(view, async () => ({
    ...initial,
    D2: { ...common, grade: "UNCERTAIN", claim: null },
  }));
  expect(r.stages).toHaveLength(1);
  expect(r.guard.routes.D2).toBe("abstained");
  expect(r.final[1].grade).toBe("UNCERTAIN");
});

it("rejects FS22-B's disallowed visit and keeps the rejected delay out of final findings", async () => {
  const assignments = { J: "A3", K: "B2", L: "A1", M: "B3", N: "A2", O: "B1" };
  const valid = {
    kind: "better",
    assignments,
    fallback: assignments,
    delay: 54,
    cost: 76,
  };
  const invalid = {
    ...valid,
    assignments: { ...assignments, K: "B3", M: "B2" },
    delay: 50,
    cost: 78,
  };
  const r = await hardenedReading(pair, async (role, input) => {
    if (role === "first")
      return {
        ...initial,
        D2: {
          ...initial.D2,
          reason: "A delay-50 pair exists.",
          claim: invalid,
        },
      };
    expect(JSON.parse(input.text).issues).toEqual({
      D2: { claim: ["invalid-assignments"] },
    });
    return { D2: { claim: valid } };
  });
  expect(r.guard.witness).toEqual([54, 76]);
  expect(r.final[1].reason).toContain("delay 54 and cost 76");
  expect(r.final[1].reason).not.toContain("50");
});

it("applies a scoped projection before repair while preserving the sealed answer", async () => {
  const received = {
    ...initial,
    D2: {
      ...initial.D2,
      claim: {
        ...claim,
        fallback: JSON.parse(view.response!.data.assignments),
      },
    },
  };
  const copy = structuredClone(received);
  const strict = await hardenedReading(view, async () => received);
  expect(strict.stages).toHaveLength(2);
  const scoped = await hardenedReading(
    view,
    async (role) => {
      expect(role).toBe("first");
      return received;
    },
    true,
  );
  expect(scoped.stages).toHaveLength(1);
  expect(scoped.stages[0].projected).toEqual({ D2: ["fallback"] });
  expect(scoped.claims.D2).toEqual(claim);
  expect(scoped.guard.status).toBe("consistent");
  expect(scoped.final).toEqual(strict.final);
  expect(received).toEqual(copy);
});
it("keeps every disputed total, job, and unknown field for repair", async () => {
  const noisy = { ...claim, fallback: alt.p };
  for (const broken of [
    { cost: 0 },
    { delay: "26" },
    { approved: true },
    { assignments: {} },
    { fallback: { K: "free" } },
    { kind: "optimal" },
    {
      assignments: JSON.parse(view.response!.data.assignments),
      delay: 27,
      cost: 38,
    },
  ]) {
    const bad = { ...noisy, ...broken };
    const r = await hardenedReading(
      view,
      async (role, input) => {
        if (role === "repair") {
          expect(JSON.parse(input.text).fields).toEqual({ D2: ["claim"] });
          return { D2: { claim } };
        }
        return { ...initial, D2: { ...initial.D2, claim: bad } };
      },
      true,
    );
    expect(r.stages).toHaveLength(2);
    expect(r.stages[0].projected).toEqual({});
    expect(r.guard.status).toBe("consistent");
  }
});
it("never projects a required branch, changes scope, or invents numbers", () => {
  const x = challengePlan(pair).alternative!;
  const legacy = {
    assignments: x.p,
    fallback: x.fallback,
    cost: x.cost,
    delay: x.delay,
  };
  expect(projectWitness(pair, "FAIL", legacy, "original")).toEqual({
    value: { assignments: x.p, fallback: x.fallback },
    removed: ["delay", "cost"],
  });
  for (const change of [
    { fallback: undefined },
    { fallback: { ...x.fallback, K: "B3" } },
    { cost: x.cost + 1 },
    { delay: String(x.delay) },
    { subset: true },
    { confidence: 1 },
  ]) {
    const bad = { ...legacy, ...change };
    expect(projectWitness(pair, "FAIL", bad, "original").value).toBe(bad);
  }
  expect(
    projectWitness(
      view,
      "FAIL",
      { assignments: alt.p, fallback: alt.p },
      "original",
    ).value,
  ).toEqual({ assignments: alt.p });
  for (const grade of ["PASS", "UNCERTAIN", undefined]) {
    expect(
      projectWitness(view, grade, { ...claim, fallback: alt.p }, "claim")
        .removed,
    ).toEqual([]);
  }
});
it("leaves malformed evidence visible even if the fallback itself would be feasible", () => {
  const input = { assignments: { ...alt.p, M: "B2" }, fallback: alt.p };
  expect(projectWitness(view, "FAIL", input, "original").value).toBe(input);
  const raw = { ...claim, fallback: alt.p };
  const { delay, ...incomplete } = raw;
  expect(projectWitness(view, "FAIL", incomplete, "claim").value).toBe(
    incomplete,
  );
});
it("respects subset scope on an impossibility challenge", () => {
  const v = serviceHistory("FS20", "B", "TP6b", 1).view;
  const p = { J: "A3", K: "A2", L: "A1", M: "B1", N: "B3" };
  const input = { assignments: p, fallback: p, subset: true };
  expect(projectWitness(v, "FAIL", input, "original").value).toEqual({
    assignments: p,
    subset: true,
  });
  expect(
    projectWitness(v, "FAIL", { ...input, subset: false }, "original").removed,
  ).toEqual([]);
  expect(
    projectWitness(v, "FAIL", { ...input, cost: 0 }, "original").removed,
  ).toEqual([]);
});
