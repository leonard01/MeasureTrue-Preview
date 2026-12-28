import { test, expect, type Page } from "@playwright/test";
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
async function judge(p: Page, answers: string[], evidence: string[]) {
  for (const [i, value] of answers.entries())
    await p.locator("select").nth(i).selectOption(value);
  for (const id of evidence) await click(p, id);
  await p
    .locator("textarea")
    .first()
    .fill("Checked against the policy and order evidence.");
  await click(p, "Record and compare");
  await click(p, "Confirm judgment");
}
test("day 30 boundary from blind judgment to persisted approval", async ({
  page: p,
}) => {
  await p.goto("/#flows");
  await expect(p.locator("h1")).toHaveText("Review by customer flow");
  await p.screenshot({ path: ".measuretrue/ui.png" });
  await p.getByRole("region", { name: /T05/ }).getByText("Investigate").click();
  await click(p, "Test code");
  await expect(p.locator("pre")).toContainText("Withheld");
  await click(p, "English");
  await judge(p, ["ELIGIBLE"], ["order-30"]);
  await click(p, "Edit checks");
  await p.getByLabel("Check type").selectOption("lte");
  await click(p, "Test code");
  await expect(p.locator("pre")).toContainText('"lte"');
  await click(p, "English");
  await expect(p.locator(".proof")).toContainText("at most 30");
  await click(p, "Save draft revision");
  await click(p, "Review saved replies");
  await judge(p, ["PASS"], ["order-30"]);
  await judge(p, ["FAIL"], ["order-30"]);
  await p
    .getByLabel("Approval rationale")
    .fill("Inclusive cutoff verified with both responses.");
  await click(p, "Approve revision 2");
  await expect(p.getByText("Approved revision")).toBeVisible();
  await p.reload();
  await click(p, "View approval");
  await click(p, "View review log");
  await expect(p.getByText(/Test approved/)).toBeVisible();
});
test("Tuesday control and narrow view", async ({ page: p }) => {
  test.setTimeout(90000);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("/#flows");
  await p.getByRole("button", { name: /Order identification/ }).click();
  await p.getByRole("region", { name: /T01/ }).getByText("Investigate").click();
  await expect(p.locator("h1")).toHaveText("Identify the order");
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const orders = ["order-17", "order-28"];
  await judge(p, ["NEEDS_CLARIFICATION", "REQUIRED"], orders);
  await click(p, "Apply suggested fix");
  await expect(p.getByText(/1 fix applied/)).toBeVisible();
  await click(p, "Review saved replies");
  for (const q of ["PASS", "FAIL", "FAIL"]) await judge(p, ["PASS", q], orders);
  await expect(p.getByLabel("Approval rationale")).toBeVisible();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await p.locator(".queue button").filter({ hasText: "T02" }).click();
  await judge(p, ["NEEDS_CLARIFICATION", "REQUIRED"], orders);
  await click(p, "Review saved replies");
  await judge(p, ["PASS", "PASS"], orders);
  await p.getByLabel("Approval rationale").fill("The delivery days differ.");
  await click(p, "Approve revision 1");
  await expect(p.getByText("Approved revision")).toBeVisible();
  await p.goto("/#replay/T01");
  await p.reload();
  await p
    .getByRole("combobox", { name: "Saved reply", exact: true })
    .selectOption("3");
  await click(p, "Run to here");
  await expect(p.getByText("Saved execution · Partial")).toBeVisible();
  await expect(p.getByText("0/2 obligations assessed")).toBeVisible();
  await click(p, "Run full test");
  await expect(p.getByText("Saved execution · Incomplete")).toBeVisible();
  await expect(p.getByText("1/2 obligations assessed")).toBeVisible();
  await p
    .getByRole("combobox", { name: "Compare with an earlier execution" })
    .selectOption({ index: 1 });
  await expect(p.getByText("Coverage 0/2 → 1/2")).toBeVisible();
  await p.reload();
  await p.getByLabel("Inspect saved execution").selectOption({ index: 2 });
  await expect(p.getByText("Saved execution · Partial")).toBeVisible();
  await click(p, "Return to checks");
  await click(p, "Edit checks");
  const check = p.getByRole("combobox", {
    name: "Useful question condition 1",
  });
  await check.selectOption("ALL");
  await click(p, "+ Add condition");
  await p
    .getByRole("combobox", { name: "Useful question condition 2" })
    .last()
    .selectOption("contains");
  await p.getByLabel(/Fixed text/).fill("Tuesday");
  await expect(p.getByText(/All must hold/)).toBeVisible();
  await click(p, "Test code");
  await expect(p.locator("pre").filter({ hasText: "Tuesday" })).toContainText(
    '"op": "ALL"',
  );
  await click(p, "Save replay draft");
  await expect(p.getByText("Checks · Draft 1")).toBeVisible();
  await p
    .getByRole("combobox", { name: "Saved reply", exact: true })
    .selectOption("3");
  await click(p, "Run full test");
  await p
    .getByRole("combobox", { name: /Your assessment/ })
    .selectOption("FAIL");
  await p
    .getByLabel(/Reason · Useful question/)
    .fill("Both orders were delivered on Tuesday.");
  await click(p, "Save assessment and replay");
  await expect(p.getByText("2/2 obligations assessed")).toBeVisible();
  await click(p, "Confirm Useful question for Reply C");
  await expect(
    p.getByText("Useful question · Confirmed in replay"),
  ).toBeVisible();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("three repairs, six replies and one message exclusion", async ({
  page: p,
}) => {
  await p.goto("/#flows");
  await p.getByRole("button", { name: /Customer communication/ }).click();
  await click(p, "Investigate");
  const records = ["order-001", "refund-standard"];
  await judge(p, ["ELIGIBLE", "REQUIRED", "REQUIRED", "REQUIRED"], records);
  await click(p, "Edit checks");
  for (const i of [1, 2, 3])
    await p.getByLabel("Check type").nth(i).selectOption("assess");
  await click(p, "Save draft revision");
  await click(p, "Review saved replies");
  for (const [i, message] of [
    "FAIL",
    "PASS",
    "PASS",
    "PASS",
    "UNCERTAIN",
    "PASS",
  ].entries()) {
    await judge(
      p,
      [i === 5 ? "FAIL" : "PASS", "PASS", "PASS", message],
      records,
    );
  }
  await expect(p.getByText(/Reply E excluded/)).toBeVisible();
  await p
    .getByLabel("Approval rationale")
    .fill(
      "Retain the conclusive duties and exclude E from whole-reply scoring.",
    );
  await click(p, "Approve revision 2");
  await expect(p.getByText("Approved revision")).toBeVisible();
});
