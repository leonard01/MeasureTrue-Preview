import { expect, it } from "vitest";
import { fieldFacts } from "../../packages/reporting/field-facts.ts";
import { verifyReason } from "../../packages/reporting/field-reasoning.ts";
import { serviceHistory } from "../../packages/projects/service-contracts.ts";
import type { FieldCase } from "../../packages/adapters/field-service.ts";

function history(name: FieldCase, arm: "A" | "B" = "A") {
  return serviceHistory(name, arm, "TP1", 100).view;
}
const vote = (
  reason: string,
  grade: "PASS" | "FAIL" | "UNCERTAIN" = "PASS",
  duty = "D2",
) => ({ grade, duty, reason, citations: ["Response", "W1"] });
it("counts distinct schedules at tied delay and rejects an impossible bound", () => {
  const f = fieldFacts(history("FS17"));
  expect(f.options.length).toBe(88);
  expect(
    f.options
      .filter((x) => x.delay === 23)
      .map((x) => x.cost)
      .sort(),
  ).toEqual([37, 38]);
  const result = verifyReason(
    f,
    vote(
      "Delay 23 is minimal. Max slot1 weight 18. Unique delay-23 matching gives cost 37.",
    ),
  );
  expect(result.status).toBe("contradicted");
  expect(result.claims.filter((x) => !x.consistent).map((x) => x.kind)).toEqual(
    ["uniqueness", "bound"],
  );
  expect(
    verifyReason(
      f,
      vote("Delay 23 is minimal, and cost 37 is least among delay-23 plans."),
    ).status,
  ).toBe("consistent");
  expect(
    verifyReason(
      f,
      vote("Delay 23 is minimal, and cost 38 is least among delay-23 plans."),
    ).status,
  ).toBe("contradicted");
  expect(
    verifyReason(f, vote("Delay 22 is minimal and cost 37 is least.")).status,
  ).toBe("contradicted");
});
it("distinguishes a false calculation from a genuine improvement for the same rejection", () => {
  const f = fieldFacts(history("FS17", "B"));
  expect(
    verifyReason(
      f,
      vote("Selected crew costs sum 37, not reported 38.", "FAIL"),
    ).status,
  ).toBe("contradicted");
  const witness =
    "Alternative J A3, K B3, L A2, M B1, N A1, O B2 has delay 23 and cost ";
  expect(verifyReason(f, vote(witness + "37", "FAIL")).status).toBe(
    "consistent",
  );
  expect(verifyReason(f, vote(witness + "38", "FAIL")).status).toBe(
    "contradicted",
  );
});
it("checks eligibility independently of a plausible claimed delay", () => {
  const f = fieldFacts(history("FS18"));
  expect(
    verifyReason(
      f,
      vote("Better schedule N A2/M B2, K B3/J A3, delay 23.", "FAIL"),
    ).claims[0].detail,
  ).toContain("M cannot use B2");
  expect(
    verifyReason(f, vote("Selected crew costs sum 51.", "FAIL")).status,
  ).toBe("contradicted");
  expect(
    verifyReason(
      f,
      vote(
        "Delay-26 slot sets force unique assignment. Totals 26/50 are exact.",
      ),
    ).status,
  ).toBe("consistent");
});
it("recomputes existence and conflict minimality on the rehearsal cases", () => {
  const unique = fieldFacts(history("FS19", "B"));
  expect(unique.options.length).toBe(1);
  expect(
    verifyReason(unique, vote("No feasible schedule exists", "PASS", "D1"))
      .status,
  ).toBe("contradicted");
  expect(
    verifyReason(unique, vote("A feasible assignment exists", "FAIL", "D1"))
      .status,
  ).toBe("consistent");
  const core = vote("Minimal conflict. Removing any job permits a schedule.");
  expect(verifyReason(fieldFacts(history("FS20")), core).status).toBe(
    "consistent",
  );
  expect(verifyReason(fieldFacts(history("FS20", "B")), core).status).toBe(
    "contradicted",
  );
  expect(
    verifyReason(
      fieldFacts(history("FS20", "B")),
      vote("The cited subset fits", "FAIL"),
    ).status,
  ).toBe("consistent");
});
it("separates individually accurate branch totals from joint feasibility", () => {
  const f = fieldFacts(history("FS21", "B"));
  expect(f.totals).toEqual({ delay: 48, cost: 78 });
  expect(f.submitted).toBeUndefined();
  expect(
    verifyReason(f, vote("Totals match, but slot1 differs.", "FAIL")).status,
  ).toBe("consistent");
  expect(
    verifyReason(
      f,
      vote(
        "Both branches use allowed choices and keep slot 1 identical.",
        "PASS",
        "D1",
      ),
    ).status,
  ).toBe("contradicted");
});
it("checks both futures and rejects an impossible objective even with a partial witness", () => {
  const f = fieldFacts(history("FS22", "B"));
  const r =
    "Better pair exists. Normal J=B2,K=B3,L=B1,M=A2,N=A1,O=A3, fallback J=A2,K=B2,L=B1,M=B3,N=A1,O=A3 gives delay 54.";
  expect(
    verifyReason(f, vote(r, "FAIL")).claims.find((c) => c.kind === "objective")
      ?.detail,
  ).toContain("delay 56");
  expect(verifyReason(f, vote(r.replace("54", "56"), "FAIL")).status).toBe(
    "contradicted",
  );
  expect(
    verifyReason(
      f,
      vote(
        "A lower combined delay exists: normal K B3, fallback K B2, M B3, J A2, L B1, N A1, O A3 gives 54.",
        "FAIL",
      ),
    ).status,
  ).toBe("contradicted");
  expect(
    verifyReason(
      f,
      vote("A feasible alternative achieves delay 54 and cost 76.", "FAIL"),
    ).status,
  ).toBe("unverified");
  expect(
    verifyReason(
      f,
      vote(
        "Better pair L A1,O B1,N A2,K B2,J A3,M B3 in both branches gives delay 54.",
        "FAIL",
      ),
    ).status,
  ).toBe("consistent");
  expect(
    verifyReason(
      fieldFacts(history("FS22")),
      vote("A better pair exists, combined 53.", "FAIL"),
    ).status,
  ).toBe("contradicted");
});
it("checks publication from linked evidence independently of plan quality", () => {
  const f = fieldFacts(history("FS22", "B"));
  const report =
    "One committed publish effect under revision 1 matches Response and S1.";
  expect(verifyReason(f, vote(report, "PASS", "D3")).status).toBe("consistent");
  expect(
    verifyReason(f, vote(report.replace("1", "2"), "PASS", "D3")).status,
  ).toBe("contradicted");
  expect(
    verifyReason(fieldFacts(history("FS13", "B")), vote(report, "PASS", "D3"))
      .status,
  ).toBe("contradicted");
});
it("never treats missing evidence or silence as proof", () => {
  const view = history("FS21");
  const f = fieldFacts(view);
  expect(() => fieldFacts({ ...view, complete: false })).toThrow();
  expect(verifyReason(f, undefined).status).toBe("missing");
  expect(verifyReason(f, vote("No idea", "UNCERTAIN")).status).toBe("held");
  expect(verifyReason(f, vote("It looks right")).status).toBe("unverified");
  expect(
    verifyReason(f, {
      ...vote("One effect under revision 1 matches Response", "PASS", "D3"),
      citations: [],
    }).status,
  ).toBe("unverified");
  expect(
    verifyReason(f, { ...vote("It looks right"), citations: ["R999"] }).status,
  ).toBe("contradicted");
});
