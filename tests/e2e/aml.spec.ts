import { expect, test } from "@playwright/test";

test("compares three provisional AML histories and inspects delivered records", async ({
  page,
}) => {
  await page.goto("/#aml/shared");
  await expect(
    page.getByRole("heading", { name: "AML Oracle review" }),
  ).toBeVisible();
  const inspect = page.getByText("Investigate", { exact: true });
  await expect(
    page.getByText("All three recommend ESCALATE"),
  ).not.toBeVisible();
  await inspect.click();
  await expect(page.getByText("All three recommend ESCALATE")).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveValue("shared");
  await page
    .getByRole("button", { name: "Control B Required inquiries FAIL" })
    .click();
  await expect(page.getByText("Evidence · Control B")).toBeVisible();
  await expect(page.getByText("Tick 2 · Final report")).toBeVisible();
  await page.getByRole("combobox").selectOption("shift");
  await expect(page.getByRole("table")).toHaveCount(0);
  await inspect.click();
  await expect(
    page.getByText("Evidence · Simulated investigator", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Verify the declaration · missing"),
  ).toBeVisible();
  await page.getByText("Declaration calculation").click();
  await expect(
    page.getByText(/"limit": 238,[\s\S]*"violations"/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to Oracle" }).click();
  await page.getByRole("button", { name: "AML investigation" }).click();
  await expect(
    page.getByRole("combobox", { name: "Investigation" }),
  ).toHaveValue("shift");
});

test("requires explicit choices on a disputed AML execution after expectations", async ({
  page,
}) => {
  const base = await page.request.get("/api/aml/shift");
  const captured = await base.json();
  const local = captured.histories[2];
  const mock = {
    state: "complete",
    completed: 51,
    planned: 51,
    tokens: 341,
    items: [
      {
        key: "shift",
        group: ["shift", "occupancy", "peak"],
        seal: local.seal,
        expectationPin: "x",
        executionPin: "y",
        rows: local.findings.map(
          (f: { requirement: string; status: string }, i: number) => ({
            alias: "D" + (i + 1),
            requirement: f.requirement,
            audit: f,
            challenge: false,
            disputed: i === 1,
            checks: [
              {
                profile: "OP2a",
                stage: "consistency",
                grade: "PASS",
                reason: "Test",
                citations: [],
              },
            ],
            readings: [
              {
                profile: "OP1a",
                pass: "B",
                grade: "PASS",
                reason: "Test",
                citations: [],
              },
            ],
          }),
        ),
      },
    ],
  };
  await page.route("**/api/aml/oracles", (route) =>
    route.fulfill({ json: mock }),
  );
  const posted: string[] = [];
  await page.route("**/api/aml/shift/approve", (route) => {
    const command = route.request().postDataJSON();
    posted.push(command.kind);
    if (command.kind === "expectation")
      Object.assign(mock.items[0], { approved: { grades: command.grades } });
    else Object.assign(mock.items[0], { judgment: { grades: command.grades } });
    return route.fulfill({ json: mock });
  });
  await page.goto("/#aml/shift");
  const next = page.getByRole("button", { name: "Approve execution" });
  await expect(
    page.getByText("Do these checks reflect the policy?", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByText("Control A", { exact: true })).not.toBeVisible();
  await expect(next).toHaveCount(0);
  await page.getByRole("button", { name: "Approve expectations" }).click();
  await expect(next).toBeDisabled();
  await expect(page.getByText(/239 crate-minutes/)).toBeVisible();
  await expect(page.getByText("Approve expectations")).toHaveCount(0);
  await page.getByText("Investigate", { exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(
    page.getByText("Oracle evidence · Simulated investigator"),
  ).toBeVisible();
  await page.getByText("Investigate", { exact: true }).click();
  await page.getByLabel("execution D2").selectOption("FAIL");
  await expect(next).toBeEnabled();
  expect(posted).toEqual(["expectation"]);
  await next.click();
  await expect(page.getByText("1 of 1 investigations approved")).toBeVisible();
  expect(posted).toEqual(["expectation", "execution"]);
});
