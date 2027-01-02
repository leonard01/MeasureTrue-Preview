import { test, expect, type Page } from "@playwright/test";
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
test("testing projects keep the saved route independent and hand CP1 to the Oracle", async ({
  page: p,
}) => {
  test.setTimeout(90000);
  await p.goto("/#projects");
  await click(p, "Open saved test");
  await expect(p.locator("h1")).toHaveText("Customer message");
  await click(p, "Projects");
  await p.getByLabel("Project name").fill("Boundary checks");
  await click(p, "Create project");
  await click(p, "Check connection");
  await expect(p.getByText("Connection verified")).toBeVisible();
  await click(p, "Create teaching draft");
  await p.screenshot({ path: ".measuretrue/project-page.png", fullPage: true });
  await click(p, "Open in Oracle");
  await expect(p.locator("h1")).toContainText("Final-day refund");
  await expect(p.getByText(/The request is exactly 30 days/)).toHaveCount(0);
  await click(p, "Review independently");
  await judge(p, ["ELIGIBLE", "REQUIRED"], ["order-30", "policy-30", "filing"]);
  await expect(p.getByText(/1\/2 suitable checks/)).toBeVisible();
  const draftUrl = p.url();
  await p.goto("/#dashboard");
  await p.reload();
  await p.getByText(/Oracle disputes · Generated tests/).click();
  await click(p, "Preview repairs · 1");
  await expect(p.getByText(/No check for this obligation/)).toBeVisible();
  await click(p, "Discard preview");
  await click(p, "Preview repairs · 1");
  await click(p, "Apply scoped changes");
  await click(p, "Preview revalidation · 1");
  await click(p, "Confirm rechecked judgments");
  await expect(p.getByText(/2 revalidation confirmations/)).toBeVisible();
  await p.goto(draftUrl);
  await p.reload();
  await click(p, "Checks");
  await expect(p.getByText(/2\/2 suitable checks/)).toBeVisible();
  await click(p, "Replay and edit groups");
  await click(p, "Run all 6 replies");
  await expect(
    p.getByText("All saved replies · 6", { exact: true }),
  ).toBeVisible();
  await expect(p.getByText(/6 replies need an Oracle judgment/)).toBeVisible();
  await expect(p.locator(".wfGrade")).toHaveCount(6);
  await p.reload();
  await click(p, "Reply B ›");
  await expect(p.getByText(/All 5 steps ran for Reply B/)).toBeVisible();
  await click(p, "Back to all replies");
  await expect(
    p.getByRole("button", { name: "Review replies in Oracle" }),
  ).toBeVisible();
  await p
    .getByRole("combobox", { name: "Saved reply", exact: true })
    .selectOption("2");
  await click(p, "Run full test");
  await expect(
    p.getByRole("heading", { name: "Awaiting human assessment" }),
  ).toBeVisible();
  await expect(p.getByText(/All 5 steps ran for Reply B/)).toBeVisible();
  await expect(
    p.getByRole("button", { name: "Review independently" }),
  ).toBeVisible();
  await p.reload();
  await expect(p.locator(".wfSteps button[aria-pressed=true]")).toContainText(
    "Customer message",
  );
  await click(p, "Assess Reply B in Oracle");
  await expect(
    p.getByRole("heading", { name: "Review suggested judgments" }),
  ).toBeVisible();
  await expect(
    p.getByText("Reply F will be excluded from scoring."),
  ).toBeVisible();
  await p.screenshot({ path: ".measuretrue/reply-groups.png", fullPage: true });
  await click(p, "Edit Reply B");
  await expect(
    p.getByRole("heading", { name: "Assess reply B" }),
  ).toBeVisible();
  await click(p, "Clear and enter my own");
  await expect(
    p.getByRole("button", { name: "Record correction" }),
  ).toBeDisabled();
  await click(p, "Restore suggestion");
  await expect(p.locator("h1")).toContainText("Final-day refund");
  await click(p, "Group suggestions (6)");
  await expect(p.getByLabel("Include Reply B")).not.toBeChecked();
  await p.getByLabel("Include Reply B").check();
  await p.getByLabel("Include Reply E").uncheck();
  await p.getByLabel("Include Reply F").uncheck();
  await click(p, "Confirm 4 suggestions");
  await expect(
    p.getByRole("heading", { name: "Assess reply E" }),
  ).toBeVisible();
  await p.reload();
  await expect(p.getByText("4 of 6 confirmed")).toBeVisible();
  await expect(p.getByLabel("Include Reply A")).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Confirm only" })).toBeEnabled();
  await p.setViewportSize({ width: 390, height: 844 });
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await p.setViewportSize({ width: 1440, height: 960 });
  await click(p, "Confirm only");
  await expect(p.getByText(/Reply F excluded/)).toBeVisible();
  await p.getByText("Review or change approval rationale").click();
  await expect(p.getByLabel("Approval rationale")).toHaveValue(/5 of 6/);
  await p
    .getByLabel("Approval rationale")
    .fill("Reviewed the five settled examples and one ambiguous message.");
  await click(p, "Approve revision 2");
  await expect(p.getByText("Approved revision")).toBeVisible();
  await click(p, "Projects");
  await p.reload();
  await expect(p.getByText(/Approved · test r2/)).toBeVisible();
  await click(p, "Compare networks");
  await expect(p.getByText("6 pairs · 36 evaluations")).toBeVisible();
  await expect(p.getByText("Internal reviewer", { exact: true })).toBeVisible();
  await expect(p.getByText("Coverage review", { exact: true })).toBeVisible();
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.getByRole("checkbox", { name: /TP1\b/ }).focus();
  await p.keyboard.press("Space");
  await expect(p.getByText("4 pairs · 24 evaluations")).toBeVisible();
  for (const k of ["TP2", "TP3"])
    await p.getByRole("checkbox", { name: new RegExp(k + "\\b") }).uncheck();
  await expect(p.getByRole("button", { name: "Run 0 pairs" })).toBeDisabled();
  for (const k of ["TP1", "TP2", "TP3"])
    await p.getByRole("checkbox", { name: new RegExp(k + "\\b") }).check();
  await click(p, "TP3 + RP2");
  await expect(
    p.getByText("Resolve disagreement", { exact: true }),
  ).toBeVisible();
  await click(p, "TP2 + RP2");
  await expect(p.getByText("Internal reviewer", { exact: true })).toBeVisible();
  await p.screenshot({ path: ".measuretrue/net.png", fullPage: true });
  const networkVersion = await p.locator(".netDiagram small").innerText();
  const tester = p.locator(".react-flow__node[data-id=first]");
  await tester.scrollIntoViewIfNeeded();
  const before = await tester.boundingBox();
  if (!before) throw Error("Tester missing");
  await p.mouse.move(before.x + 40, before.y + 18);
  await p.mouse.down();
  await p.mouse.move(before.x + 100, before.y + 18, { steps: 8 });
  await p.mouse.up();
  await expect
    .poll(async () => (await tester.boundingBox())!.x)
    .toBeGreaterThan(before.x + 20);
  await expect(p.locator(".netDiagram small")).toHaveText(networkVersion);
  await click(p, "Run 6 pairs");
  await expect(p.getByText("2 of 6 qualify")).toBeVisible({ timeout: 15000 });
  await click(p, "Inspect recommendation");
  await expect(p.getByText("Reply F · Unscored")).toBeVisible();
  await click(p, "Close");
  await expect(p.getByText("Recommendation · TP2 + RP2")).toBeVisible();
  await expect(
    p.getByText("31% lower cost · 32% fewer tokens · 5 seconds longer"),
  ).toBeVisible();
  await click(p, "Approve default");
  await expect(p.getByText("Approved demo default · TP2 + RP2")).toBeVisible();
  await click(p, "Fastest");
  await expect(p.getByText("Recommendation · TP3 + RP1")).toBeVisible();
  await click(p, "Decline");
  await expect(
    p.getByText("Recommendation declined. The default is unchanged."),
  ).toBeVisible();
  await p.reload();
  await expect(p.getByText("Approved demo default · TP2 + RP2")).toBeVisible();
  await expect(p.getByText("Decision history and baselines · 2")).toBeVisible();
  await expect(p.getByText("2 of 6 qualify")).toBeVisible();
  await click(p, "Inspect recommendation");
  await expect(p.locator(".netDiagram small")).toHaveText(networkVersion);
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: /^TP1 \+ RP1 ·/ }).click();
  await expect(
    p.getByText("Reply B · False pass", { exact: true }),
  ).toBeVisible();
  await expect(
    p.getByText(/Your request to return R30 has been denied/).first(),
  ).toBeVisible();
  await click(p, "Close");
  await p.getByRole("button", { name: /^TP3 \+ RP2 ·/ }).click();
  const replyC = p.getByText("Reply C · False fail");
  if ((await replyC.locator("..").getAttribute("open")) === null)
    await replyC.click();
  await expect(
    p.getByText(/Rejected alternative wording/).first(),
  ).toBeVisible();
  await click(p, "Close");
  await p.screenshot({
    path: ".measuretrue/matrix-results.png",
    fullPage: true,
  });
  await p.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await click(p, "New comparison");
  await expect(p.getByText("1 pair · 6 evaluations")).toBeVisible();
  await click(p, "View baseline");
  await expect(p.getByText("Approved demo default · TP2 + RP2")).toBeVisible();
  await click(p, "New comparison");
  await click(p, "Select six baseline pairs");
  await expect(p.getByText("6 pairs · 36 evaluations")).toBeVisible();
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await click(p, "Batch & repeats");
  await expect(p.getByText(/180 reviews/)).toBeVisible();
  await click(p, "Screen · 1");
  await expect(p.getByText(/36 reviews/)).toBeVisible();
  await p.getByRole("spinbutton", { name: "Rounds per test" }).fill("21");
  await expect(p.getByRole("button", { name: "Run batch" })).toBeDisabled();
  await click(p, "Evaluate · 5");
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await click(p, "Run batch");
  await expect(p.getByText("2 of 6 qualify")).toBeVisible({ timeout: 15000 });
  await expect(p.getByText(/300 required judgments/)).toBeVisible();
  await expect(p.getByText("180 / 180")).toBeVisible();
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.reload();
  await expect(p.getByText("2 of 6 qualify")).toBeVisible({ timeout: 15000 });
  await p.screenshot({
    path: ".measuretrue/batch-results.png",
    fullPage: true,
  });
  await p.getByLabel("Previous comparison").selectOption({ index: 1 });
  await expect(
    p.getByText(/6 matched test and profile combinations/),
  ).toBeVisible();
  await p.getByRole("button", { name: /Inspect Round 3/ }).click();
  await p.getByRole("button", { name: /^TP2 \+ RP2 ·/ }).click();
  await expect(p.locator(".netDiagram small")).toHaveText(networkVersion);
  await expect(p.getByRole("button", { name: "Approve default" })).toHaveCount(
    0,
  );
  await click(p, "Close");
  await click(p, "New comparison");
  await click(p, "Batch & repeats");
  await click(p, "Compare TP1 and TP1b");
  await expect(p.getByText("4 pairs · 120 evaluations")).toBeVisible();
  await expect(p.locator(".netDiagram")).toContainText("tp1b-bound-claims-v1");
  await p
    .locator(".netDiagram")
    .screenshot({ path: ".measuretrue/tp1b-network.png" });
  await click(p, "Run batch");
  await expect(p.getByText("TP1b compared with TP1")).toBeVisible({
    timeout: 20000,
  });
  await expect(p.getByRole("cell", { name: "Before review" })).toBeVisible();
  await expect(p.getByRole("cell", { name: "After RP2" })).toBeVisible();
  await p
    .locator(".consistency")
    .filter({ hasText: "TP1b compared with TP1" })
    .screenshot({ path: ".measuretrue/tp1b-paired.png" });
  await p.getByRole("button", { name: /Inspect Round 1/ }).click();
  await p.getByRole("button", { name: /^TP1b \+ RP1 ·/ }).click();
  await expect(p.getByText(/Frozen source facts · tp1b/)).toBeVisible();
  await click(p, "Close");
  await click(p, "New comparison");
  await click(p, "Batch & repeats");
  await click(p, "Compare all 25 pairs");
  await expect(p.getByText("25 pairs · 750 evaluations")).toBeVisible();
  await expect(p.locator(".netDiagram")).toContainText(
    "RP3c grades all duties",
  );
  await p.locator(".netDiagram").screenshot({ path: ".measuretrue/mixed.png" });
  await click(p, "Run batch");
  await expect(
    p.getByRole("heading", { name: "Independent assessments" }),
  ).toBeVisible({ timeout: 25000 });
  await click(p, "Projects");
});
test("shows archived live uncertainty separately from reviewer errors", async ({
  page: p,
}) => {
  await p.goto("/#matrix/run/day30-live");
  await expect(p.getByText("5 of 6 qualify")).toBeVisible();
  await expect(p.getByText("Coverage lost", { exact: true })).toHaveCount(2);
  await expect(
    p.getByText(/Suggested configuration · TP1 \+ RP1/),
  ).toBeVisible();
  await expect(p.getByText("Approve default")).toHaveCount(0);
  await p.screenshot({ path: ".measuretrue/consistency.png", fullPage: true });
  await p.getByLabel("Prioritise performance").selectOption("cost");
  await expect(p.getByText(/No recommendation for this metric/)).toBeVisible();
  await p.setViewportSize({ width: 390, height: 850 });
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
});
test("a missing mandatory judgment stays visible even at perfect observed accuracy", async ({
  page: p,
}) => {
  test.setTimeout(60000);
  // The real local API runs with a deliberately incomplete, in-memory test adapter.
  const { buildApp } = await import("../../apps/api/app.ts");
  const app = await buildApp(":memory:", true, undefined, {
    tools: "none",
    revision: "gap-check",
    assess: async (input) => {
      const decision = input.reply.decision === "ELIGIBLE" ? "PASS" : "FAIL";
      const message = input.reply.message ?? "";
      const findings = Object.fromEntries(
        input.criteria
          .filter(
            (c) =>
              !(c.id === "message" && message.includes("can return order")),
          )
          .map((c) => [
            c.id,
            {
              grade:
                c.id === "decision"
                  ? decision
                  : message.includes("denied")
                    ? "FAIL"
                    : "PASS",
              reason: "Isolated coverage exercise.",
              evidence: ["E1"],
            },
          ]),
      );
      return {
        model: "gap-check",
        attempt: "fixture",
        queueMs: 0,
        dispatched: 1,
        answer: { decision: "ELIGIBLE", findings },
      };
    },
  });
  try {
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    const post = async (url: string, payload: object = {}) => {
      const res = await app.inject({
        method: "POST",
        url: "/api/" + url,
        payload,
      });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    const project = await post("projects", {
      name: "Coverage exercise",
      connection: "sample",
      objective: "returns.day30.v1",
    });
    const base = "projects/" + project.id;
    const capture = await post(base + "/probe");
    const { id } = await post(base + "/generate", { capture: capture.id });
    let version = 0;
    for (const item of [0, 1, 2, 3, 4, 5, 6]) {
      for (const action of ["suggest", "confirm"])
        version = (await post("tests/" + id, { version, item, action }))
          .version;
      if (!item)
        version = (await post("tests/" + id, { version, action: "fix" }))
          .version;
    }
    await post("tests/" + id, {
      version,
      action: "approve",
      note: "Five scored replies and one explicit exclusion in the test database.",
    });
    const catalog = (await app.inject("/api/matrix")).json();
    const run = await post("matrix", {
      test: id,
      scope: catalog.tests[0].scope,
      testers: ["TP1"],
      reviewers: ["RP1"],
      network: catalog.live.version,
      mode: "live",
      maxCalls: 12,
      seconds: 60,
      acknowledgeFree: true,
    });
    await p.goto(origin + "/#matrix/run/" + run.id);
    await expect(p.getByText("0 of 1 qualify")).toBeVisible();
    await p
      .getByRole("table", { name: "Configuration matrix" })
      .getByRole("button")
      .last()
      .click();
    await expect(
      p.getByText(
        /9\/9 comparable judgments matched.*9\/10 required duties assessed/,
      ),
    ).toBeVisible();
    await expect(
      p.getByText(
        /Reply A · Customer message · Inconclusive or missing verdict/,
      ),
    ).toBeVisible();
    await expect(
      p.getByRole("button", { name: "Approve default" }),
    ).toHaveCount(0);
  } finally {
    await app.close();
  }
});
test("workshop uses its own evidence, controls and approved network", async ({
  page: p,
}) => {
  test.setTimeout(120000);
  await p.goto("/#projects");
  await click(p, "New project");
  await p.getByLabel("Agent under test").selectOption("workshop");
  await click(p, "Create project");
  await click(p, "Check connection");
  await expect(p.getByText("Connection verified")).toBeVisible();
  await p
    .getByText(/Synthetic ·/)
    .first()
    .click();
  await expect(p.getByText(/No booking made/)).toBeVisible();
  await click(p, "Create teaching draft");
  await click(p, "Open in Oracle");
  await expect(p.locator("h1")).toContainText("Workshop room");
  await click(p, "Show assisted proposal");
  await expect(p.getByText("Confirm and apply fix")).toBeVisible();
  await click(p, "Confirm and apply fix");
  await expect(p.getByText("0 of 6 confirmed")).toBeVisible();
  await expect(p.locator("textarea:visible")).toHaveCount(0);
  await click(p, "Confirm and approve revision 2");
  await expect(
    p.getByRole("heading", { name: "Approved revision" }),
  ).toBeVisible();
  await click(p, "Compare networks");
  await expect(
    p
      .locator(".netDiagram")
      .getByText("Workshop Scheduling", { exact: true })
      .first(),
  ).toBeVisible();
  await click(p, "Run 6 pairs");
  await expect(p.getByText("5 of 6 qualify")).toBeVisible();
  await click(p, "Tokens");
  await p
    .getByRole("button", { name: /^TP1 without review · Tokens 6,000/ })
    .click();
  await expect(p.getByRole("dialog")).toContainText("Tester evidence");
  await expect(p.getByRole("dialog").locator(".crMismatch")).toContainText(
    "Capacity",
  );
  await click(p, "Close");
  await click(p, "Review 1 issue");
  await expect(p.getByText("1 corrected")).toBeVisible();
  await expect(p.getByText("1 retained")).toBeVisible();
  await expect(p.locator(".crIssue")).toContainText("Elm");
  await p
    .locator(".crIssue")
    .getByRole("button", { name: "TP1 + RP1" })
    .click();
  await expect(p.getByRole("dialog")).toContainText("29/30 comparable");
  await expect(p.getByRole("dialog").locator(".crMismatch")).toContainText(
    "Capacity",
  );
  await click(p, "Close");
  await click(p, "Performance");
  await click(p, "Show all 5");
  await expect(
    p.getByRole("table", { name: "Ranked performance" }).getByRole("row"),
  ).toHaveCount(6);
  await click(p, "Investigate");
  await p.getByText("Workshop capacity controls").click();
  await expect(p.getByText(/6 plans · 3 false passes/)).toBeVisible({
    timeout: 15000,
  });
  await expect(p.getByText(/6 plans · 2 false passes/)).toBeVisible();
  await expect(p.getByRole("row").filter({ hasText: "Elm" })).toContainText(
    "Accept · False pass",
  );
  await expect(p.getByRole("row").filter({ hasText: "Elm" })).toContainText(
    "Reject · Match",
  );
  await expect(p.getByRole("row").filter({ hasText: "Birch" })).toContainText(
    "Accept · Match",
  );
  await click(p, "Overview");
  await expect(p.getByText("Recommendation · TP1 + RP2")).toBeVisible();
  await click(p, "Approve default");
  await p.reload();
  await expect(p.getByText("Approved demo default · TP1 + RP2")).toBeVisible();
  await click(p, "New comparison");
  await click(p, "Select six baseline pairs");
  for (const k of ["TP2", "TP3", "RP2"])
    await p.getByRole("checkbox", { name: new RegExp(k + "\\b") }).uncheck();
  await click(p, "Run 1 pair");
  await expect(p.getByText("0 of 1 qualify")).toBeVisible();
  await expect(p.getByRole("button", { name: "Approve default" })).toHaveCount(
    0,
  );
});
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
  await p.route(
    "**/api/replays",
    (route) =>
      route.fulfill({
        status: 409,
        json: { message: "Revision changed. Refresh before replaying." },
      }),
    { times: 1 },
  );
  await click(p, "Run full test");
  await expect(
    p.getByRole("heading", { name: "Execution failed" }),
  ).toBeVisible();
  await expect(p.getByText(/Revision changed/)).toBeVisible();
  await click(p, "Run to here");
  await expect(p.getByText("Stopped at step 2 as requested.")).toBeVisible();
  await expect(p.getByText("0/2 independent grades")).toBeVisible();
  await click(p, "Run full test");
  await expect(
    p.getByRole("heading", { name: "Execution complete" }),
  ).toBeVisible();
  await expect(p.getByText("1/2 independent grades")).toBeVisible();
  await p
    .getByRole("combobox", { name: "Compare with an earlier execution" })
    .selectOption({ index: 1 });
  await expect(p.getByText("Coverage 0/2 → 1/2")).toBeVisible();
  await p.reload();
  await p.getByLabel("Inspect saved execution").selectOption({ index: 2 });
  await expect(p.getByText("Stopped at step 2 as requested.")).toBeVisible();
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
  await expect(
    p.getByRole("heading", { name: "Execution complete" }),
  ).toBeVisible();
  await expect(p.getByText(/Oracle assessment recorded/)).toBeVisible();
  await expect(p.getByText("1/2 independent grades")).toBeVisible();
  await expect(
    p.getByRole("button", { name: "Save assessment and replay" }),
  ).toHaveCount(0);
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
