import { expect, it } from "vitest";
import {
  audit,
  capture,
  fingerprint,
} from "../../packages/adapters/aml-research/index.mjs";
import {
  amlCases,
  amlPair,
  amlHistory,
  amlProjection,
} from "../../packages/projects/aml.ts";
import { reportObservation } from "../../packages/reporting/observations.ts";

it("matches all 56 original Lab-01 investigations and independent audits at 8290457", () => {
  const all = amlCases.flatMap(({ id }) =>
    (["a", "b"] as const).map((side) => {
      const { trace, review } = amlHistory(id, side);
      return [trace, review];
    }),
  );
  expect(all).toHaveLength(56);
  expect(fingerprint(all)).toBe(
    "f787deb8698778efff4ab8479e9ddab6d02017a4fb9b1935cdf9d8779be911bc",
  );
});
it("separates a valid recommendation from an omitted read and premature stop", () => {
  const {
    histories: [a, b],
  } = amlPair("shared");
  expect(a.report).toEqual(b.report);
  expect(a.findings.every((f) => f.status === "PASS")).toBe(true);
  expect(
    b.findings.filter((f) => f.status === "FAIL").map((f) => f.id),
  ).toEqual(["inquiry", "stopping"]);
  expect(amlPair("shift").histories[2].proof).toMatchObject({
    limit: 238,
    violations: [15],
  });
});
it("preserves the difference between unobserved work and a broken or altered receipt", () => {
  const missing = capture("shared", "a");
  missing.history.pop();
  expect(audit("shared", missing).reference).toBeNull();
  const altered = capture("shared", "a");
  altered.history[0].records[0].owner = "Changed";
  expect(audit("shared", altered).reference).toBeNull();
  expect(() => amlPair("unknown")).toThrow();
});
it("keeps future reads, unobserved responses, research IDs and scores out of blind evidence", () => {
  const p = amlProjection("shared", "a", 2);
  expect(p.view.events).toHaveLength(1);
  expect(p.view.response).toBeUndefined();
  expect(p.view.windows).toEqual([]);
  expect(JSON.stringify(p.view)).not.toContain('"ACT"');
  expect(amlProjection("shared", "b", 2).view).toEqual(p.view);
  const b = amlProjection("shared", "b");
  expect(b.view.events?.map((e) => e.subject)).toEqual([
    "registry",
    "recommendation",
  ]);
  expect(JSON.stringify(b.view)).not.toMatch(
    /aml-shared|Provisional|reference|expectedDecision|grade|earliestStop|\bACT\b/,
  );
});
it("replays all histories without granting approvals and with separate observation seals", () => {
  const seals = new Set<string>();
  for (const { id } of amlCases) {
    for (const side of ["a", "b", "local"] as const) {
      const { frozen } = amlHistory(id, side);
      seals.add(frozen.seal);
      const r = reportObservation(frozen, {
        through: "full",
        capabilities: ["Response", "Trace"],
        evaluator: "blind",
        round: "preview",
      });
      expect(
        r.outcomes.every(
          (x) => x.observable && x.accessible && !x.scorable && !x.reference,
        ),
      ).toBe(true);
    }
  }
  expect(seals.size).toBe(84);
});
