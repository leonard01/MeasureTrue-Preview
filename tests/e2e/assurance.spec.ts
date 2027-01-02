import { test, expect } from "@playwright/test";
test("challengers are manual, non-cumulative and keep their results after reload", async ({
  page,
}) => {
  test.setTimeout(75000);
  await page.goto("/#veracity");
  const panel = page.getByRole("region", { name: "Additional test assurance" });
  await expect(panel.getByLabel("Requirements Rebuilder")).toHaveValue("skip");
  await panel.getByLabel("Counterexample Challenger").selectOption("inside");
  await panel.getByText("Preview assurance").click();
  await expect(panel.getByText(/42 reply executions/)).toBeVisible();
  await panel.getByText("Cancel preview").click();
  await expect(panel.getByLabel("Assurance history")).toHaveCount(0);
  await panel.getByText("Preview assurance").click();
  await panel.getByText("Run selected challengers").click();
  await expect(panel.getByText("Requirements Rebuilder skipped")).toBeVisible();
  const finding = panel
    .locator("summary")
    .filter({ hasText: "Decision only · message · False acceptance" })
    .first();
  await finding.click();
  await panel.getByText("Accept finding").first().click();
  await expect(finding).toContainText("· Accepted", { timeout: 20000 });
  await page.reload();
  await expect(finding).toContainText("· Accepted", { timeout: 20000 });
  await panel.getByLabel("Requirements Rebuilder").selectOption("inside");
  await panel.getByText("Preview assurance").click();
  await panel.getByText("Run selected challengers").click();
  await expect(
    panel.getByText("Counterexample Challenger skipped"),
  ).toBeVisible();
  await panel.getByText("Reconstructed criteria and intent").click();
  await expect(
    panel.getByText(/reply.message · Must contain literal approved →/).first(),
  ).toBeVisible();
});
