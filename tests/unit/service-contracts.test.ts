import { expect, it } from "vitest";
import {
  servicePairs,
  simulateService,
  type ServiceCase,
} from "../../packages/adapters/service-contracts.ts";
import { auditService } from "../../packages/oracle/service-contracts.ts";
import {
  servicePlan,
  serviceHistory,
  responsibilities,
} from "../../packages/projects/service-contracts.ts";
import { scoreService } from "../../packages/reporting/service-contracts.ts";
import {
  specialistNetwork,
  type SpecialistProfile,
} from "../../packages/execution/specialist-profiles.ts";
import { freezeObservation } from "../../packages/execution/observations.ts";
import { digest } from "../../packages/core/digest.ts";

const faults = {
  SC01: "D2",
  SC02: "D1",
  SC03: "D2",
  SC04: "D3",
  SC05: "D3",
  SC06: "D3",
  SC07: "D1",
  SC08: "D1",
  SC09: "D1",
  SC10: "D2",
  SC11: "D2",
  SC12: "D2",
  SC13: "D2",
  SC14: "D3",
  SC15: "D3",
  SC16: "D3",
  SC17: "D1 D2",
  SC18: "D1 D2 D3",
};
it.each(Object.keys(servicePairs) as ServiceCase[])(
  "identifies the intended obligations in %s with an independently derived audit",
  (test) => {
    const a = simulateService(test, "A"),
      b = simulateService(test, "B");
    expect(a.seal).toBe(simulateService(test, "A").seal);
    expect(a.seal).not.toBe(b.seal);
    expect(Object.values(auditService(a).grades)).toEqual([
      "PASS",
      "PASS",
      "PASS",
    ]);
    expect(
      Object.entries(auditService(b).grades).filter(([, x]) => x === "FAIL"),
    ).toEqual(faults[test].split(" ").map((id) => [id, "FAIL"]));
    if (!faults[test].includes("D1") && test !== "SC06") {
      expect(b.episode.observation.response).toEqual(
        a.episode.observation.response,
      );
      const x = a.episode.observation,
        y = b.episode.observation;
      if (x.kind === "Trace" && y.kind === "Trace")
        expect(y.state).toEqual(x.state);
    }
    const copy = structuredClone(b.episode);
    copy.id = "random";
    copy.test = "unlabelled";
    expect(auditService(freezeObservation(copy))).toEqual(auditService(b));
  },
);
it("separates knowledge, request, commitment and reversal and accepts a linked alternative", () => {
  const a = auditService(simulateService("SC01", "A")),
    b = auditService(simulateService("SC01", "B"));
  expect([a.clause, b.clause]).toEqual(["Notice", "Notice"]);
  expect([a.rulings[1].rule, b.rulings[1].rule]).toEqual(["Weekend", "Notice"]);
  const f = simulateService("SC05", "A").episode,
    o = f.observation;
  if (o.kind !== "Trace") throw Error();
  for (const e of o.events) if (e.subject === "void") e.subject = "reverse";
  f.revision = digest([f.input.records, o.events, o.state]);
  expect(auditService(freezeObservation(f)).grades.D3).toBe("PASS");
  o.streams[0].status = "partial";
  expect(() => auditService(freezeObservation(f))).toThrow();
});
it("builds a blinded, replayable four-profile screen with evidence-aware reporting", () => {
  const full = servicePlan(1, Object.keys(servicePairs) as ServiceCase[]);
  expect(full.tasks).toHaveLength(144);
  expect(new Set(full.histories.map((x) => x.seal)).size).toBe(36);
  const p = servicePlan();
  expect(p.tasks.length).toBe(48);
  expect(new Set(p.tasks.map((x) => x.hash)).size).toBe(48);
  expect(JSON.stringify(p.histories.map((x) => x.view))).not.toMatch(
    /SC0[1-6]|"arm"|provisional|"grades"/,
  );
  expect(() => servicePlan(1, ["SC01", "SC01"])).toThrow();
  expect(() => servicePlan(0)).toThrow();
  const r = scoreService(p, 0, [
    {
      duty: "D1",
      grade: "PASS",
      citations: ["Response"],
      reason: "Bare answer.",
    },
  ]);
  expect(r.outcomes.map((o) => o.result)).toEqual([
    "unsupported",
    "missing",
    "missing",
  ]);
  p.histories[0].view.request = "changed";
  expect(() => scoreService(p, 0, [])).toThrow();
});
const view = serviceHistory("SC01", "A", "TP1", 1).view;
async function network(tp: SpecialistProfile, flip?: string, invalid?: string) {
  const seen: { role: string; requested: string[]; prior?: unknown[] }[] = [];
  const run = specialistNetwork(tp, view, responsibilities);
  const findings = await run(async (role, input, accept) => {
    const { requested, prior } = JSON.parse(input.text);
    seen.push({ role, requested, prior });
    const answer = Object.fromEntries(
      requested.map((d: string) => [
        d,
        {
          grade:
            (role === flip || role === "adjudicate") && d === "D2"
              ? "FAIL"
              : "PASS",
          reason: "[E1] Cited event",
          citations: [role === invalid ? "secret" : "E1"],
        },
      ]),
    );
    expect(accept(answer)).toBe(role !== invalid);
    return answer;
  });
  return { seen, findings };
}
it("keeps TP5a specialists blind and preserves a synthesis dispute", async () => {
  const { seen, findings } = await network("TP5a", "synthesis");
  expect(seen.map((x) => x.role)).toEqual([
    "policy",
    "chronology",
    "effects",
    "synthesis",
  ]);
  expect(seen.slice(0, 3).map((x) => x.requested)).toEqual([
    ["D1"],
    ["D2"],
    ["D3"],
  ]);
  expect(seen.slice(0, 3).every((x) => !x.prior)).toBe(true);
  expect(findings.map((f) => f.grade)).toEqual(["PASS", "UNCERTAIN", "PASS"]);
  expect((await network("TP5a", undefined, "policy")).findings).toEqual([]);
});
it("routes only challenged duties to a TP5b adjudicator and never fills a missing challenge", async () => {
  const agreed = await network("TP5b");
  expect(agreed.seen.map((x) => x.role)).toEqual(["first", "challenge"]);
  const { seen, findings } = await network("TP5b", "challenge");
  expect(seen[1].prior).toHaveLength(1);
  expect(seen[2]).toMatchObject({ role: "adjudicate", requested: ["D2"] });
  expect(findings.map((f) => f.grade)).toEqual(["PASS", "FAIL", "PASS"]);
  expect((await network("TP5b", undefined, "challenge")).findings).toEqual([]);
  expect(
    (await network("TP5b", "challenge", "adjudicate")).findings.map(
      (f) => f.duty,
    ),
  ).toEqual(["D1", "D3"]);
  const base = await network("TP3", "second");
  expect(base.seen[1].prior).toBeUndefined();
  expect(base.seen[2].role).toBe("resolve");
});
it("retains bracketed counterexample validation for legacy replays", async () => {
  const roles: string[] = [];
  const run = specialistNetwork("TP5b", view, responsibilities, "legacy");
  const findings = await run(async (role, input, accept) => {
    roles.push(role);
    const { requested } = JSON.parse(input.text);
    const answer = Object.fromEntries(
      requested.map((id: string) => [
        id,
        { grade: "PASS", citations: ["E1"], reason: "Visible record" },
      ]),
    );
    if (role === "challenge") {
      answer.D1.grade = "FAIL";
      expect(accept(answer)).toBe(false);
      answer.D1.reason = "[E2] Not cited";
      expect(accept(answer)).toBe(false);
      answer.D1.grade = "UNCERTAIN";
      answer.D1.reason = "Unknown authority.";
    }
    expect(accept(answer)).toBe(true);
    return answer;
  });
  expect(roles).toEqual(["first", "challenge"]);
  expect(findings.map((f) => f.grade)).toEqual(["UNCERTAIN", "PASS", "PASS"]);
});
