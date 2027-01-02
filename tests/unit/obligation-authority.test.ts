import { expect, it } from "vitest";
import {
  resolveObligation,
  type Witness,
} from "../../packages/execution/obligation-authority.ts";
import type { Assessment } from "../../packages/contracts/observations.ts";

const rule: Witness = {
  duty: "D1",
  occurrence: "close",
  rule: "threshold",
  satisfied: true,
  required: [["R2"], ["Response", "E2"]],
};
type Vote = Assessment["findings"][number];
const vote = (grade: Vote["grade"], citations = ["R2", "Response"]): Vote => ({
  grade,
  citations,
  reason: "Synthetic support",
  duty: "D1",
});
const yes = vote("PASS"),
  no = vote("FAIL"),
  hold = vote("UNCERTAIN");
it("requires both the challenger and the arbiter to establish the exact claim", () => {
  expect(resolveObligation(no, yes, yes, rule).action).toBe("authorised");
  for (const [b, c] of [
    [vote("PASS", ["R2"]), yes],
    [yes, vote("PASS", ["Response"])],
    [vote("PASS", ["R1", "E1"]), yes],
  ]) {
    expect(resolveObligation(no, b, c, rule).finding.grade).toBe("UNCERTAIN");
  }
  expect(resolveObligation(no, yes, yes).action).toBe("unproven");
  expect(
    resolveObligation(yes, no, no, { ...rule, satisfied: false }).action,
  ).toBe("authorised");
});
it("blocks a cited reversal when the underlying facts contradict it", () => {
  expect(
    resolveObligation(vote("PASS", ["R2", "E2"]), no, no, rule).action,
  ).toBe("retained");
  expect(resolveObligation(vote("PASS", ["E2"]), no, no, rule).action).toBe(
    "unproven",
  );
  expect(resolveObligation(hold, yes, yes, rule).action).toBe("authorised");
  expect(resolveObligation(yes, hold, hold, rule).finding.grade).toBe(
    "UNCERTAIN",
  );
  expect(resolveObligation(yes, no, hold, rule).finding.grade).toBe(
    "UNCERTAIN",
  );
});
it("prevents another duty from supplying the objection or the rule", () => {
  expect(() => resolveObligation(yes, { ...no, duty: "D2" }, no, rule)).toThrow(
    "Mismatched",
  );
  expect(() => resolveObligation(yes, no, no, { ...rule, duty: "D2" })).toThrow(
    "Mismatched",
  );
});
