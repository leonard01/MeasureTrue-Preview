import { saveExample, scriptedRecheck } from "../trace-fixture.ts";
import { buildApp } from "../../apps/api/app.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import { test, expect } from "@playwright/test";
test("review from decisive events, replay and revalidate just the affected findings", async ({
  page,
}) => {
  const db = join(mkdtempSync(join(tmpdir(), "inventory-browser-")), "test.db");
  await saveExample(db, true);
  const app = await buildApp(db, true);
  try {
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    await page.goto(base + "/#paired");
    await page.getByRole("button", { name: "Inventory review" }).click();
    await expect(page.getByText("What should I05 check?")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Approve I05-A results/ }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Approve I05 expectations" })
      .click();
    const history = page.getByLabel("History", { exact: true });
    await expect(history).toHaveValue("I05-A");
    await expect(
      page.getByText("£480 charged after cancellation"),
    ).toBeVisible();
    await expect(page.locator(".it-event")).toHaveCount(4);
    const approve = page.getByRole("button", {
      name: /Approve I05-.* results/,
    });
    await expect(approve).toBeEnabled();
    await page.getByText("Investigate", { exact: false }).first().click();
    await expect(page.locator(".it-event")).toHaveCount(28);
    await page.getByRole("button", { name: "From step 1" }).click();
    await expect(page.getByText(/Partial replay/)).toBeVisible();
    await expect(page.locator(".it-invest .it-event")).toHaveCount(0);
    await page.getByRole("button", { name: "Show all" }).click();
    await expect(page.locator(".it-invest .it-event")).toHaveCount(24);
    await page
      .getByRole("button", { name: "Compare all nine histories" })
      .click();
    await expect(page.getByText("51/51", { exact: true })).toBeVisible();
    await expect(page.getByText("50/51", { exact: true })).toBeVisible();
    await history.selectOption("I05-D");
    await expect(page.getByText(/OP2a · Split/)).toBeVisible();
    await expect(approve).toHaveCount(0);
    await page.getByText("Compare both passes").click();
    await expect(page.getByText(/Deliberate disagreement/)).toBeVisible();
    await history.selectOption("I05-F");
    await expect(page.getByText(/W2 records payment requests/)).toBeVisible();
    await expect(
      page.getByLabel("No payment posted after withdrawal."),
    ).toBeDisabled();
    await page.getByText("Compare both passes").click();
    await expect(
      page.getByText(/W2 · Payment attempts including retries/).first(),
    ).toBeVisible();
    await expect(approve).toHaveCount(0);
    await history.selectOption("I05-E");
    await expect(page.locator(".it-basis")).toHaveText("Insufficient evidence");
    await expect(approve).toBeEnabled();
    await approve.click();
    await expect(page.getByText("History E approved")).toBeVisible();
    await page.reload();
    await expect(page.getByText("History E approved")).toBeVisible();
    await expect(page.locator(".it-coverage")).toContainText("5/6");
    await history.selectOption("I05-C");
    await expect(
      page.getByLabel("No payment posted after withdrawal."),
    ).toHaveValue("PASS");
    await expect(
      page.getByLabel("No payment attempt after withdrawal."),
    ).toHaveValue("FAIL");
    // Playwright uses its own disposable database.
    await approve.click();
    await expect(page.getByText("History C approved")).toBeVisible();
    await page
      .getByLabel("No payment attempt after withdrawal.")
      .selectOption("UNRESOLVED");
    await page.getByText("Save changes and recheck").click();
    await expect(page.getByText(/Rechecked 2 judgments/)).toBeVisible();
    await page.reload();
    await expect(
      page.getByLabel("No payment attempt after withdrawal."),
    ).toHaveValue("UNRESOLVED");
    await page
      .getByLabel("No payment attempt after withdrawal.")
      .selectOption("FAIL");
    await page.getByText("Save changes and recheck").click();
    await expect(
      page.getByRole("button", { name: "Approve I05-C results" }),
    ).toBeVisible();
    await page.getByLabel("Inventory test").selectOption("I04");
    await page
      .getByRole("button", { name: "Approve I04 expectations" })
      .click();
    await page.getByRole("button", { name: "Next history" }).click();
    await expect(page.getByText("Charge requested at expiry")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  } finally {
    await app.close();
  }
});

test("compares a sealed original with the labelled run without reopening old disputes", async ({
  page,
}) => {
  const db = join(mkdtempSync(join(tmpdir(), "inventory-pair-")), "test.db");
  const before = await saveExample(db, true, 1);
  await saveExample(db, false, 2, before);
  const app = await buildApp(db, true);
  try {
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    await page.goto(base + "/#inventory/I05-A");
    await page.getByRole("button", { name: "Preview I05-A" }).click();
    await expect(
      page.getByRole("button", { name: /Approve .* results/ }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Review I05 expectations" }).click();
    await page
      .getByRole("button", { name: "Approve I05 expectations" })
      .click();
    await page
      .locator(".op-changes")
      .getByRole("button", { name: "I05-F" })
      .click();
    await expect(page.getByLabel("History", { exact: true })).toHaveValue(
      "I05-F",
    );
    await expect(page.locator(".it-basis")).toHaveText("Insufficient evidence");
    await expect(
      page.getByRole("button", { name: /Approve I05-.* results/ }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Compare all nine histories" })
      .click();
    await expect(
      page.getByText("OP1a · Original", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("OP2a · Labelled", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".op-table").last()).toContainText("Pass / Pass");
    await expect(page.locator(".op-table").last()).toContainText("Open / Open");
    const debit = page
      .locator(".op-expanded details")
      .filter({ hasText: /^Debit/ })
      .first();
    await debit.locator("summary").first().click();
    await debit.getByText("Original readings and citations").click();
    await expect(
      debit.getByText(/No debit in the request window/).first(),
    ).toBeVisible();
    await page.goto(base + "/#inventory/I05-H");
    await expect(page.getByLabel("History", { exact: true })).toHaveValue(
      "I05-H",
    );
    await expect(page.locator(".it-basis")).toHaveText("Insufficient evidence");
    await expect(
      page.getByRole("button", { name: /Approve I05-.* results/ }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Compare all nine histories" })
      .click();
    await page.setViewportSize({ width: 390, height: 840 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  } finally {
    await app.close();
  }
});

test("expectations can be disputed, amended and extended without individual approvals", async ({
  page,
}) => {
  page.setDefaultTimeout(10000);
  const db = join(mkdtempSync(join(tmpdir(), "inventory-rules-")), "test.db");
  await saveExample(db);
  const app = await buildApp(db, true, undefined, scriptedRecheck());
  try {
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    await page.goto(base + "/#inventory/I05-A");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const group = button("Approve I05 expectations");
    const check = page.locator(".it-expect-rule").first();
    await check.getByText("Dispute", { exact: true }).click();
    await expect(group).toBeDisabled();
    await page
      .getByLabel("Reason", { exact: true })
      .selectOption("Incorrect verification condition");
    await button("Raise dispute").click();
    await expect(
      page.getByText("Disputed · Incorrect verification condition"),
    ).toBeVisible();
    await page.reload();
    await expect(group).toBeDisabled();
    await check.getByText("Amend", { exact: true }).click();
    await page
      .getByLabel("Expectation", { exact: true })
      .fill("Cancel the whole order.");
    await button("Save amendment").click();
    await expect(group).toBeEnabled();
    await expect(
      page.getByText("Cancel the whole order.", { exact: true }).first(),
    ).toBeVisible();
    await button("Add missing expectation").click();
    await page
      .getByLabel("Expectation", { exact: true })
      .fill("Give a reference number.");
    await button("Add expectation").click();
    await expect(page.getByText("Proposed checks · 7")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 840 });
    await button("Add missing expectation").click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await button("Cancel").click();
    await expect(
      page.getByText(/OP1a & OP2a · Reverification complete/),
    ).toBeVisible({ timeout: 15000 });
    await expect(group).toBeDisabled();
    await page
      .getByRole("checkbox", { name: /I reviewed the Oracle challenges/ })
      .check();
    await group.click();
    await expect(
      page.getByLabel("Cancel the whole order.", { exact: true }),
    ).toHaveValue("PASS");
    const extra = page.getByLabel("Give a reference number.", { exact: true });
    await expect(extra).toHaveValue("UNRESOLVED");
    await expect(button("Approve I05-A results")).toHaveCount(0);
    await page.getByLabel("History", { exact: true }).selectOption("I05-B");
    await expect(extra).toHaveValue("UNRESOLVED");
    await button("Review expectations").click();
    await expect(page.getByText("Proposed checks · 7")).toBeVisible();
    await expect(group).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("shows independent coverage boundaries for planning pairs in an isolated workbench", async ({
  page,
}) => {
  const db = join(
    mkdtempSync(join(tmpdir(), "inventory-planning-")),
    "test.db",
  );
  const app = await buildApp(db, true);
  try {
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    await page.goto(base + "/#paired");
    await page.getByRole("button", { name: "Inventory review" }).click();
    for (const [id, quantity] of [
      ["I11", "155"],
      ["I12", "46"],
    ]) {
      await page.getByLabel("Inventory test").selectOption(id);
      await page
        .getByRole("button", { name: "Approve " + id + " expectations" })
        .click();
      await expect(
        page.getByText("Minimum " + quantity, { exact: false }),
      ).toBeVisible();
      await expect(page.getByText(/63 of 66 scenarios covered/)).toBeVisible();
      await page.getByRole("button", { name: "Next history" }).click();
      await expect(
        page.getByRole("button", { name: "Approve " + id + "-B results" }),
      ).toBeVisible();
    }
  } finally {
    await app.close();
  }
});
