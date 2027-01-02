import { test, expect } from "@playwright/test";
test("live comparison shows progress and distinguishes offline results from replay", async ({
  page,
}) => {
  let started = 0,
    polled = false;
  const metrics = {
    checks: 20,
    matches: 19,
    failed: 5,
    pending: 7,
    questions: 2,
    splits: 1,
    challenges: 0,
    attempts: 20,
    tokens: 800,
    setupTokens: 0,
    rawMatches: 38,
    falsePass: 0,
    falseFail: 0,
    overreach: 1,
    extraHolds: 0,
    callMs: 200,
    queueMs: 0,
  };
  const checks = [
    {
      key: "assertion",
      A: "Pass",
      B: "Pass",
      grade: "Pass",
      control: "Pending",
    },
  ];
  const op = { metrics, rows: [{ id: "B02-v2", checks }] };
  const fixture = {
    source: { text: "Example rule" },
    delivered: "2030-06-25",
    request: "Can I return it?",
    proposed: "INELIGIBLE",
    reply: { decision: "INELIGIBLE" },
  };
  await page.route("**/api/oracle-profiles/live", (route) => {
    if (route.request().method() === "POST") {
      started++;
      return route.fulfill({ json: { id: "run" } });
    }
    const active = !!started && !polled;
    if (started) polled = true;
    return route.fulfill({
      json: {
        enabled: true,
        active,
        planned: 35,
        run: started
          ? { endpoints: true, started: 1, fixtures: [fixture], calls: [] }
          : null,
        comparison:
          started && !active
            ? {
                OP1a: op,
                OP2a: op,
                elapsedMs: 100,
                replay: [
                  {
                    profile: "OP1a",
                    without: 24,
                    withRule: 25,
                    changed: [
                      {
                        test: "B02-v2",
                        key: "assertion",
                        from: "Pass",
                        to: "Pending",
                      },
                    ],
                  },
                ],
              }
            : null,
      },
    });
  });
  await page.goto("/#oracle-profiles");
  const region = page.getByRole("region", { name: "Live comparison" });
  await region.getByRole("button", { name: /Run both profiles/ }).click();
  await expect(region.getByRole("progressbar")).toBeVisible();
  await expect(region.getByText("19/20").first()).toBeVisible({
    timeout: 10000,
  });
  await region.getByText(/What changed when/).click();
  await expect(region.getByText(/B02-v2 · Assertion/)).toContainText(
    "Pass → Pending",
  );
  await region.getByText(/Compare all four/).click();
  await region.getByText(/B02-v2 · 0 profile differences/).click();
  await expect(region.getByText(/^Example rule Delivered/)).toBeVisible();
  await expect(region.getByText(/Policy decision needed/)).toBeVisible();
  await region.getByRole("button", { name: "Original five cases" }).click();
  await expect(region.getByText(/No five-case comparison/)).toBeVisible();
  expect(started).toBe(1);
});
test("compare scoped Oracle decisions without approving any test", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Oracle profiles", exact: true })
    .click();
  await expect(page).toHaveURL(/#oracle-profiles$/);
  const regression = page.getByRole("article", { name: "B02-v2", exact: true });
  await expect(regression).toContainText(
    "Unresolved · confirm whether day 7 is included",
  );
  await expect(
    regression.getByRole("cell", { name: "Pending", exact: true }),
  ).toHaveCount(4);
  const group = page.getByRole("article", { name: "B02 and B02-alt" });
  await expect(group).toContainText("6 judgments");
  await group.getByRole("button", { name: /Day zero/ }).click();
  await expect(group).toContainText("Day zero · v1");
  await expect(page.getByRole("button", { name: /OP2a/ })).toContainText(
    "6 of 25 judgments pending",
  );
  await page.reload();
  await group.getByRole("button", { name: "Change decision" }).click();
  await group.getByRole("button", { name: "Policy does not specify" }).click();
  await expect(group).toContainText("Deferred · v2");
  await page
    .getByRole("article", { name: "B07" })
    .getByText("Evidence and decision history")
    .click();
  await expect(page.getByText(/permits excluded order 207/)).toBeVisible();
  await page.getByRole("button", { name: /OP1a · Interpret/ }).click();
  await expect(
    page.getByRole("article", { name: "B02", exact: true }),
  ).toContainText("Clarification needed");
  await page.getByRole("button", { name: "Back to Oracle" }).click();
  await expect(page.locator("h1")).toHaveText("Approval dashboard");
});
