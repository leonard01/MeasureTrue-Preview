import { test, expect } from "@playwright/test";
import snapshot from "../../apps/web/public/demo-cases.json" with { type: "json" };
import { readCatalogue } from "../../packages/contracts/demo.ts";
const catalog = readCatalogue(snapshot);
test("inspect every saved example offline without calls to the workbench", async ({
  page,
}) => {
  test.setTimeout(90000);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/") || r.method() !== "GET")
      requests.push(r.url());
  });
  await page.goto("/#examples");
  await expect(
    page.getByRole("heading", { name: "Agent examples" }),
  ).toBeVisible();
  for (const service of catalog.services) {
    const choose = page.getByRole("button", { name: new RegExp(service.name) });
    await choose.focus();
    await page.keyboard.press("Enter");
    for (const item of service.cases) {
      const button = page.getByRole("button", { name: item.id, exact: true });
      await button.press("Space");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      const entry = page.locator(".exEntry");
      await expect(entry).toContainText(item.request);
      await expect(entry).toContainText(
        ["AUT1", "AUT2", "AUT3"].includes(service.id)
          ? "Reference approved locally"
          : "Reference approved by owner",
      );
      await expect(entry.getByRole("status")).toHaveText(
        item.obligations.some((d) => d.expected === "FAIL") ? "Fail" : "Pass",
      );
      await expect(entry.locator("li")).toHaveCount(item.obligations.length);
      const displayed = [...item.result, ...item.evidence];
      await expect(entry.locator("dt")).toHaveText(
        displayed.map((r) => r.label),
      );
      await expect(entry.locator("dd")).toHaveText(
        displayed.map((r) => r.value + " " + r.source),
      );
      await expect(entry.locator("details")).not.toHaveAttribute("open");
      await entry.getByText("Investigate", { exact: true }).click();
      await expect(entry).toContainText(item.revision);
      await expect(entry.locator("pre")).toContainText(
        JSON.stringify(item.records, null, 2),
      );
      await expect(entry.locator(".exInspect p")).toContainText(item.policy);
      await expect(page).toHaveURL(
        new RegExp("#examples/" + service.id + "/" + item.id + "$"),
      );
    }
  }
  await page.reload();
  await expect(page.getByRole("status")).toHaveText("Fail");
  await page.screenshot({
    path: ".measuretrue/examples-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 800 });
  for (const s of catalog.services) {
    await page.getByRole("button", { name: new RegExp(s.name) }).click();
    for (const c of s.cases) {
      await page.getByRole("button", { name: c.id, exact: true }).click();
      await expect(page.locator(".exEntry")).toContainText(c.request);
      const selected = page.getByRole("button", { name: c.id, exact: true });
      await expect(selected).toHaveCSS("background-color", "rgb(20, 57, 74)");
      expect(
        await page
          .locator(".exReview li span")
          .evaluateAll((nodes) =>
            nodes.every(
              (n) =>
                n.getBoundingClientRect().height <=
                parseFloat(getComputedStyle(n).lineHeight) + 1,
            ),
          ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
  await page.screenshot({
    path: ".measuretrue/examples-mobile.png",
    fullPage: true,
  });
  expect(requests).toEqual([]);
});
test("new service, reordered outcomes and missing evidence require no UI changes", async ({
  page,
}) => {
  const base = catalog.services[0].cases[0];
  const cases = ["FAIL", undefined, "PASS"].map((expected, i) => ({
    ...base,
    id: "record-" + i,
    title: "Unexpected input",
    request: "Inspect a new service",
    obligations: [
      { label: "Thermal limit", requirement: "Verify temperature", expected },
    ],
    evidence: [{ label: "Sensor", value: "17°C", source: "Probe" }],
  }));
  await page.route("**/demo-cases.json", (r) =>
    r.fulfill({
      json: {
        version: "inspection-v1",
        services: [
          {
            id: "sensor",
            name: "Cold storage",
            cases: [...cases, { ...cases[2], id: "empty", result: [] }],
          },
        ],
      },
    }),
  );
  await page.goto("/#examples");
  await expect(page.getByRole("status")).toHaveText("Fail");
  await expect(page.getByText("Thermal limit")).toBeVisible();
  await expect(page.locator(".exNote")).toContainText(
    "Reference approval pending",
  );
  for (const [key, grade] of [
    ["record-1", "Unresolved"],
    ["record-2", "Pass"],
    ["empty", "Unresolved"],
  ]) {
    await page.getByRole("button", { name: key }).click();
    await expect(page.getByRole("status")).toHaveText(grade);
  }
  await page.goto("/#examples/unknown/absent");
  await expect(page.getByRole("alert")).toContainText("unavailable");
});
test("reach examples from the dashboard and return to the original project flow", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Browse AUT examples" }).click();
  await page.getByRole("link", { name: "Start T06 walkthrough" }).click();
  await expect(
    page.getByRole("button", { name: "Review T06", exact:true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "Browse AUT examples" }).click();
  await page.getByRole("link", { name: "Back to Oracle" }).click();
  await expect(
    page.getByRole("heading", { name: "Approval dashboard" }),
  ).toBeVisible();
});
