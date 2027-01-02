import { it, expect } from "vitest";
import { servicePlan } from "../../packages/projects/service-contracts.ts";
import {
  specialistNetwork,
  type SpecialistDispatch,
} from "../../packages/execution/specialist-profiles.ts";
import { inspectResponse } from "../../packages/execution/profile-response.ts";
const ids = ["D1", "D2", "D3"];
const vote = {
  grade: "PASS",
  citations: ["W1", "Response", "S1"],
  reason: "Records agree.",
};
const good = { D1: vote, D2: vote, D3: vote };
const plan = servicePlan(1, ["FS22"], ["TP1", "TP3", "TP5b"], "repair");
const view = plan.histories[0].view;
const minimum = plan.tasks[0].minimum!;
function run(tp: "TP1" | "TP3" | "TP5b", dispatch: SpecialistDispatch) {
  return specialistNetwork(tp, view, plan.assignments, "structured", {
    mode: "repair",
    minimum,
  })(dispatch);
}
it("pins independent protocol revisions and keeps the first blinded request stable", async () => {
  const versions = ["structured", "observe", "repair"].map(
    (m) =>
      servicePlan(
        1,
        ["FS22"],
        ["TP1"],
        m as "structured" | "observe" | "repair",
      ).version,
  );
  expect(new Set(versions).size).toBe(3);
  expect(() => servicePlan(1, ["FS22"], ["TP6b"], "repair")).toThrow();
  expect(() =>
    specialistNetwork("TP1", view, plan.assignments, "structured", {
      mode: "repair",
      minimum: {},
    }),
  ).toThrow();
  const inputs: unknown[] = [];
  const observe: SpecialistDispatch = async (_, input) => {
    inputs.push(input);
    return good;
  };
  await run("TP1", observe);
  await specialistNetwork("TP1", view, plan.assignments)(observe);
  expect(inputs[0]).toEqual(inputs[1]);
});
it("only deduplicates exact valid citations and redundant matching keys, idempotently", () => {
  const raw = {
    D1: { ...vote, duty: "D1", citations: ["Response", "W1", "W1"] },
  };
  const links = new Map(vote.citations.map((k) => [k, k]));
  const inspect = (x: unknown) =>
    inspectResponse("first", { requested: ["D1"] }, links, minimum, x);
  const a = inspect(raw);
  expect(a.report.cleaned.D1).toEqual(["matching-duty", "duplicate-citation"]);
  expect(a.votes[0].citations).toEqual(["Response", "W1"]);
  expect(raw.D1.citations).toHaveLength(3);
  expect(inspect({ ...raw, override: "PASS" }).votes).toEqual([]);
  const { duty, ...value } = a.votes[0];
  expect(inspect({ [duty]: value }).votes).toEqual(a.votes);
  for (const x of [
    { duty: "D3" },
    { extra: true },
    { grade: "pass" },
    { citations: ["W1", "W1"] },
    { citations: ["ghost", ...vote.citations] },
    { reason: "" },
  ])
    expect(inspect({ D1: { ...vote, ...x } }).votes).toHaveLength(0);
});
it("repairs a citation and its dependent reason without overwriting any grades", async () => {
  let calls = 0;
  const out = await run("TP1", async (_, input) => {
    if (!calls++)
      return { ...good, D2: { ...vote, citations: ["W1", "R999"] } };
    const r = JSON.parse(input.text);
    expect(r.fields).toEqual({ D2: ["reason", "citations"] });
    expect(r.locked).toEqual({ D2: { grade: "PASS" } });
    expect(r.issues.D2.citations).toContain("missing-required-alias");
    return {
      D1: { ...vote, grade: "FAIL" },
      D2: { ...vote, grade: "FAIL", reason: "Rechecked." },
    };
  });
  expect(calls).toBe(2);
  expect(out.map((f) => f.grade)).toEqual(["PASS", "PASS", "PASS"]);
  expect(out[1].reason).toBe("Rechecked.");
});
it("does not give the blind TP3 reader any prior judgments and never promotes an unpaired duty", async () => {
  const calls: string[] = [];
  const out = await run("TP3", async (role, input) => {
    calls.push(role);
    const r = JSON.parse(input.text);
    if (role === "first") return good;
    if (role === "second") {
      expect(r.prior).toBeUndefined();
      return {
        ...good,
        D2: { ...vote, grade: "FAIL" },
        D3: { ...vote, reason: "" },
      };
    }
    expect(r.requested).toEqual(["D2"]);
    expect(r.prior.map((p: unknown[]) => p.length)).toEqual([1, 1]);
    return { D2: { ...vote, grade: "FAIL" } };
  });
  expect(calls).toEqual(["first", "second", "second", "resolve"]);
  expect(out.map((x) => [x.duty, x.grade])).toEqual([
    ["D1", "PASS"],
    ["D2", "FAIL"],
  ]);
});
it("keeps uncertainty and routes repaired challenger objections to adjudication", async () => {
  const calls: string[] = [];
  const out = await run("TP5b", async (role, input) => {
    calls.push(role);
    const r = JSON.parse(input.text);
    if (role === "first") return good;
    if (role === "challenge" && !r.fields)
      return {
        ...good,
        D1: { ...vote, grade: "UNCERTAIN" },
        D2: { ...vote, grade: "FAIL", reason: "[R3] Disputed." },
      };
    if (role === "challenge") {
      expect(r.prior[0].map((x: { duty: string }) => x.duty)).toEqual(["D2"]);
      expect(r.issues.D2.citations).toContain("conflicting-alias");
      return { D2: { ...vote, reason: "[W1] Disputed." } };
    }
    expect(r.objections).toHaveLength(1);
    expect(r.objections[0].alternative).toBe("FAIL");
    return { D2: { ...vote, grade: "FAIL" } };
  });
  expect(calls).toEqual(["first", "challenge", "challenge", "adjudicate"]);
  expect(out.map((v) => v.grade)).toEqual(["UNCERTAIN", "FAIL", "PASS"]);
});
it("never fills a missing adjudication or abandons valid neighbours", async () => {
  for (const tp of ["TP3", "TP5b"] as const) {
    const out = await run(tp, async (role) =>
      role === "first"
        ? good
        : role === "second" || role === "challenge"
          ? { ...good, D2: { ...vote, grade: "FAIL" } }
          : null,
    );
    expect(out.map((v) => v.duty)).toEqual([ids[0], ids[2]]);
  }
});
