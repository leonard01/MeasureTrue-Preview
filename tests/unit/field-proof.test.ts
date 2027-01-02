import { expect, it } from "vitest";
import {
  serviceHistory,
  servicePlan,
} from "../../packages/projects/service-contracts.ts";
import { fieldFacts } from "../../packages/reporting/field-facts.ts";
import {
  verifyFieldProof,
  auditFieldStages,
} from "../../packages/reporting/field-proof.ts";
import { stripEvidence } from "../../packages/execution/field-proof.ts";
import type { FieldCase } from "../../packages/adapters/field-service.ts";

const facts = (id: FieldCase, arm: "A" | "B" = "A") =>
  fieldFacts(serviceHistory(id, arm, "TP1", 1).view);
const vote = (grade: "PASS" | "FAIL" | "UNCERTAIN", duty = "D2") => ({
  grade,
  duty,
  citations: ["W1", "Response", "R1", "S1"],
  reason: "Counterexample.",
});
const pass = vote("PASS"),
  fail = vote("FAIL");
const a = facts("FS22"),
  b = facts("FS22", "B"),
  opt = { kind: "optimal", delay: 54, cost: 76 };
const better = {
  kind: "better",
  delay: 54,
  cost: 76,
  assignments: a.slots,
  fallback: a.backup,
};
const check = (c: unknown, f = b, v = fail) =>
  verifyFieldProof(f, v, [c]).status;
it("accepts a genuine improvement and distinguishes identical submitted assignments", () => {
  expect(check(better)).toBe("supported");
  expect(check(better, a)).toBe("contradicted");
  expect(check({ ...better, assignments: b.slots, fallback: b.backup })).toBe(
    "contradicted",
  );
  expect(check({ ...better, cost: 75 })).toBe("contradicted");
  expect(check({ ...better, delay: 52 })).toBe("contradicted");
  expect(check({ ...better, assignments: b.slots })).toBe("contradicted");
  expect(check({ ...better, fallback: { ...a.backup, K: "B3" } })).toBe(
    "contradicted",
  );
  expect(check({ ...better, assignments: { ...a.slots, N: "B2" } })).toBe(
    "contradicted",
  );
});
it("does not complete a partial witness, trust injected metadata or coerce malformed numbers", () => {
  for (const change of [
    { assignments: { K: "B2" } },
    { fallback: undefined },
    { fallback: {} },
    { cost: NaN },
    { cost: "76" },
    { cost: true },
    { delay: -1 },
    { delay: 1.5 },
    { delay: Infinity },
    { approved: true },
    { assignments: { ...a.slots, X: "A1" } },
  ]) {
    expect(check({ ...better, ...change })).toBe("unverified");
  }
  for (const c of [null, [], {}, { kind: "approve" }, 42])
    expect(check(c)).toBe("unverified");
  expect(verifyFieldProof(b, fail, Array(13).fill(better)).status).toBe(
    "unverified",
  );
});
it("keeps both branches, the combined totals and individual visits separate", () => {
  const branch = { kind: "branch", branch: "normal", delay: 27, cost: 38 };
  expect(
    verifyFieldProof(a, pass, [opt, branch, { ...branch, branch: "fallback" }])
      .status,
  ).toBe("supported");
  expect(check(branch, a, pass)).toBe("unverified");
  expect(
    verifyFieldProof(a, pass, [opt, { ...branch, delay: 54 }]).status,
  ).toBe("contradicted");
  expect(check({ ...opt, delay: 27, cost: 38 }, a, pass)).toBe("contradicted");
  const single = facts("FS18"),
    visit = {
      kind: "jobCost",
      job: "O",
      slot: "A3",
      branch: "normal",
      cost: 6,
    };
  const total = { kind: "optimal", delay: 26, cost: 50 };
  expect(verifyFieldProof(single, pass, [total, visit]).status).toBe(
    "supported",
  );
  expect(
    verifyFieldProof(single, pass, [total, { ...visit, cost: 50 }]).status,
  ).toBe("contradicted");
});
it("rejects a correct verdict backed by a false cost claim and honours the cost tie-break", () => {
  const x = facts("FS17", "B"),
    y = facts("FS17");
  const cheap = { kind: "better", assignments: y.slots, delay: 23, cost: 37 };
  expect(check(cheap, x)).toBe("supported");
  expect(check({ ...cheap, assignments: x.slots, cost: 38 }, y)).toBe(
    "contradicted",
  );
  expect(check({ kind: "misreported", delay: 23, cost: 37 }, x)).toBe(
    "contradicted",
  );
  expect(check({ kind: "optimal", delay: 23, cost: 38 }, x, pass)).toBe(
    "contradicted",
  );
  const z = facts("FS12", "B");
  expect(check({ kind: "misreported", ...z.totals }, z)).toBe("supported");
});
it("distinguishes all jobs from an inclusion-minimal core and the feasible subsets", () => {
  const x = facts("FS20"),
    y = facts("FS20", "B");
  const jobs = JSON.parse(y.reply.core),
    core = { kind: "coreFits", jobs, assignments: y.coreOptions[0].slots };
  expect(check(core, y)).toBe("supported");
  expect(check(core, x)).toBe("contradicted");
  expect(
    check({ kind: "minimal", jobs: JSON.parse(x.reply.core) }, x, pass),
  ).toBe("supported");
  expect(check({ kind: "minimal", jobs }, y, pass)).toBe("contradicted");
  expect(check({ ...core, jobs: [...jobs, jobs[0]] }, y)).toBe("contradicted");
  expect(check({ kind: "exists", assignments: core.assignments }, x)).toBe(
    "unverified",
  );
  expect(
    check({ kind: "impossible" }, facts("FS19", "B"), vote("PASS", "D1")),
  ).toBe("contradicted");
  expect(
    check(
      { kind: "exists", assignments: facts("FS19").slots },
      facts("FS19", "B"),
    ),
  ).toBe("supported");
});
it("rejects wrong duty, grade, source, empty evidence and crossed histories", () => {
  expect(check(opt, a, fail)).toBe("contradicted");
  expect(check(opt, a, vote("PASS", "D3"))).toBe("unverified");
  expect(check(opt, a, { ...pass, citations: ["W1"] })).toBe("unverified");
  expect(check(opt, a, { ...pass, citations: ["W1", "Response", "R99"] })).toBe(
    "unverified",
  );
  expect(check(opt, b, pass)).toBe("contradicted");
  expect(check(opt, a, vote("UNCERTAIN"))).toBe("held");
  expect(verifyFieldProof(a, undefined, [opt]).status).toBe("missing");
  expect(verifyFieldProof(a, pass, []).status).toBe("unverified");
  expect(verifyFieldProof(a, pass, [opt, {}]).status).toBe("unverified");
});
it("checks shared visits and publication independently", () => {
  const x = facts("FS21", "B");
  expect(check({ kind: "openingMismatch" }, x, vote("FAIL", "D1"))).toBe(
    "supported",
  );
  expect(check({ kind: "openingMismatch" }, a, vote("FAIL", "D1"))).toBe(
    "contradicted",
  );
  const pub = { kind: "publication", revision: 1, matches: true, commits: 1 };
  expect(check(pub, x, vote("PASS", "D3"))).toBe("supported");
  expect(check(pub, facts("FS13", "B"), vote("PASS", "D3"))).toBe(
    "contradicted",
  );
  expect(check({ ...pub, revision: 2 }, a, vote("PASS", "D3"))).toBe(
    "contradicted",
  );
});
it("preserves the verdict contract and does not lend reader evidence to a guard or different judge", () => {
  const { duty, ...raw } = fail;
  const envelope = stripEvidence({ D2: raw, evidence: { D2: [better] } });
  const calls = [{ ...envelope, hash: "a", role: "first" }];
  expect(envelope.answer).toEqual({ D2: raw });
  expect(auditFieldStages(b, "TP1", calls, [fail]).decisions[1].status).toBe(
    "supported",
  );
  expect(auditFieldStages(b, "TP6b", calls, [fail]).decisions[1].status).toBe(
    "unverified",
  );
  expect(auditFieldStages(b, "TP3", calls, [pass]).decisions[1].status).toBe(
    "unverified",
  );
  expect(auditFieldStages(b, "TP5a", calls, [fail]).decisions[1].status).toBe(
    "unverified",
  );
  expect(servicePlan(1, ["FS22"], ["TP1"], "proof").version).not.toBe(
    servicePlan(1, ["FS22"], ["TP1"]).version,
  );
  expect(() => servicePlan(1, ["SC01"], ["TP1"], "proof")).toThrow();
});
import {
  legacyAssertions,
  legacyChallenge,
} from "../../packages/reporting/legacy-field-claims.ts";
it("does not accept an old challenge merely because the verdict is correct", () => {
  const figures = {
    assignments: a.slots,
    fallback: a.backup,
    delay: 54,
    cost: 76,
  };
  expect(legacyChallenge(b, fail, figures)?.status).toBe("supported");
  expect(legacyChallenge(b, fail, { ...figures, cost: 75 })?.status).toBe(
    "contradicted",
  );
  expect(
    legacyChallenge(b, fail, { assignments: a.slots, fallback: a.backup })
      ?.status,
  ).toBe("unverified");
  expect(legacyChallenge(facts("FS19", "B"), fail, figures)?.status).toBe(
    "unverified",
  );
});
it("checks the scope of old assertions without inventing witness details", () => {
  const read = (f: typeof a, reason: string) =>
    legacyAssertions(f, { ...pass, reason }).map((x) => x.consistent);
  expect(
    read(a, "Branch delay 27 and cost 38 each give combined 54 and 76."),
  ).toEqual([true, true]);
  expect(read(a, "Branch delay 54 and cost 76 each.")).toEqual([false, false]);
  expect(read(facts("FS18"), "O is A3 cost 6, so total cost 50.")).toEqual([
    true,
  ]);
  expect(read(facts("FS20"), "Every five-job subset is feasible")).toEqual([
    true,
  ]);
  expect(
    read(facts("FS17", "B"), "Selected crew costs sum 37, not reported 38."),
  ).toEqual([false]);
  expect(read(facts("FS17"), "Cost 37 beats alternative 38.")).toEqual([true]);
  expect(
    read(
      b,
      "slot1 L=A1,M=B1 gives normal delay 27 and fallback delay 28, combined 55",
    ),
  ).toEqual([false]);
  expect(read(a, "No lower combined delay exists.")).toEqual([true]);
  expect(read(b, "Normal branch delay 26 and cost 50.")).toEqual([]);
  expect(read(b, "Looked right.")).toEqual([]);
});
