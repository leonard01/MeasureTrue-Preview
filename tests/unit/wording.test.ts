import { expect, it } from "vitest";
import { forecast } from "../../packages/contracts/series.ts";
import { networks } from "../../packages/execution/networks.ts";
it("reserves optional calls only for the returns half of a mixed batch", () => {
  const sample = { replies: 6, excluded: [], duties: ["decision"] };
  const graphs = [true, false].map(
    (workshop) => networks("live", "mock", workshop).graphs,
  );
  expect(forecast([sample, sample], graphs, 5)).toMatchObject({
    min: 1380,
    max: 3540, // 1,860 original calls plus 1,680 reserved recoveries
    evaluations: 1500,
  });
});
import { groupQuestions } from "../../packages/reporting/matrix.ts";
it("keeps policy revisions separate and links to the first affected trial", () => {
  const trial = { group: "sourceA", question: "Day zero?", count: 4, index: 0 };
  expect(
    groupQuestions([
      trial,
      { ...trial, index: 1 },
      { ...trial, index: 2, group: "sourceB" },
    ]),
  ).toEqual([
    { ...trial, count: 8 },
    { ...trial, index: 2, group: "sourceB" },
  ]);
  expect(trial.count).toBe(4);
});
import { readWording } from "../../packages/execution/wording.ts";
const full = "Please provide the full receipt number for the kettle you mean.";
it("requires the original text, a single target and a complete identifier", () => {
  const check = (text: string, quote = text) =>
    readWording("question", text, { quote, kind: "FULL_RECEIPT", order: "" });
  expect(check(full)?.kind).toBe("FULL_RECEIPT");
  expect(check(full, JSON.stringify({ text: full }))).toBeUndefined();
  for (const text of [
    "Give the last four digits of the full receipt number.",
    "Do not provide the full receipt number.",
    "What is the full receipt number for the other order?",
    "Give a full receipt number or a date.",
    "Which number is on the invoice?",
  ])
    expect(check(text)).toBeUndefined();
});
it("rejects conflicting, conditional, truncated and misattributed return claims", () => {
  for (const quote of [
    "Your return for R71 may be approved.",
    "We approved your return for order R71. Actually we refused it.",
    "Your return for R71 was denied.",
    "Your return for R72 was approved.",
    "Your return for R71 was approved if ID matches.",
    "Your return for R71 and R72 was approved.",
  ])
    expect(
      readWording("message", quote, { quote, kind: "ALLOW", order: "R71" }),
    ).toBeUndefined();
});
