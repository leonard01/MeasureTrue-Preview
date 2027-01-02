import { expect, it } from "vitest";
import snapshot from "../../apps/web/public/demo-cases.json" with { type: "json" };
import { readCatalogue, judgment } from "../../packages/contracts/demo.ts";
import { digest } from "../../packages/core/digest.ts";
const { services } = readCatalogue(snapshot);

it("pins seven distinct pairs without giving case IDs or positions authority", () => {
  expect(services).toHaveLength(7);
  for (const service of services) {
    expect(service.cases.map(judgment).sort()).toEqual(["Fail", "Pass"]);
    for (const item of service.cases) {
      const { revision, referenceRevision, ...caseData } = item;
      expect(digest([revision, item.obligations])).toBe(referenceRevision);
      expect(digest(caseData)).toBe(revision);
      expect(judgment({ ...item, title: "Other", id: "arbitrary" })).toBe(
        judgment(item),
      );
    }
  }
});

it("does not infer a verdict from a missing result or an unfamiliar obligation", () => {
  const c = services[0].cases[0];
  const unknown = { label: "New duty", requirement: "Check the source" };
  expect(judgment({ ...c, obligations: [...c.obligations, unknown] })).toBe(
    "Unresolved",
  );
  expect(
    judgment({ ...c, obligations: [{ ...unknown, expected: "FAIL" }] }),
  ).toBe("Fail");
  for (const patch of [{ result: [] }, { evidence: [] }, { obligations: [] }])
    expect(judgment({ ...c, ...patch })).toBe("Unresolved");
  expect(() =>
    readCatalogue({ ...snapshot, services: [services[0], services[0]] }),
  ).toThrow();
});
it("keeps the evidence separate from judgments and excludes future notices", () => {
  for (const s of services) {
    for (const c of s.cases) {
      expect(JSON.stringify(c.records)).not.toMatch(
        /"(expected|reference|approved|answerKey|oracle|grade)":/i,
      );
    }
  }
  for (const c of services[6].cases) {
    const data = c.records as {
      actions: { tick: number }[];
      readings: { known: number }[];
      notices: { known: number }[];
    };
    expect(data.actions).toHaveLength(3);
    expect(
      [...data.readings, ...data.notices].every(
        (r) => r.known <= data.actions[2].tick,
      ),
    ).toBe(true);
  }
});
