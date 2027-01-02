import { test, expect } from "@playwright/test";
test("compares saved profiles without a provider and reopens the report", async ({
  page,
}) => {
  await page.goto("/#profiles");
  await expect(page.getByText(/6 combinations · 16 replies/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /TP2/ })).toBeDisabled();
  await page.getByRole("button", { name: "Replay comparison" }).click();
  await expect(page.getByText(/0 new calls/)).toBeVisible();
  await page.getByRole("button", { name: "TP1b · Facts first + RP1c" }).click();
  await expect(page.locator(".pfSelected")).toContainText("39 / 39");
  await expect(
    page.getByText("Disputed", { exact: true }).last(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Historical totals/)).toBeVisible();
  await page.getByRole("button", { name: "New comparison" }).click();
  await page.getByLabel("Evidence source").selectOption("original");
  await expect(page.getByRole("checkbox", { name: /TP2/ })).toBeEnabled();
});
test("dashboard follows live progress, pauses for evidence, waits for approval and then offers Test runs", async ({
  page: p,
}) => {
  const rows = [
    {
      item: 1,
      duty: "question",
      key: "1/question",
      label: "Useful question",
      detail: "Identify the order.",
      hint: "Both orders could match.",
      draft: "PASS",
      A: "FAIL",
      B: "UNCERTAIN",
      choices: ["PASS", "FAIL"],
      issue: true,
      settled: false,
      votes: [],
      reversal: true,
    },
  ];
  const saved = {
    id: "T09",
    title: "Choose the order",
    version: 4,
    revision: 5,
    approved: false,
    ready: false,
    held: false,
    status: "running",
    received: 2,
  };
  const review = {
    open: 1,
    rows,
    missing: [],
    checks: { question: {} },
    rulings: [],
    records: [
      { id: "order-17", confirmedDelivered: "Tuesday" },
      { id: "order-28", confirmedDelivered: null },
    ],
    replies: [{ question: "Was it the Tuesday order?" }],
  };
  const actions: unknown[] = [];
  await p.route("**/api/suite", (route) =>
    route.fulfill({
      json: [
        { ...saved, count: 2 },
        {
          id: "T01",
          status: "Approved",
          count: 3,
          title: "Control",
          revision: 1,
        },
      ],
    }),
  );
  await p.route("**/api/activity", (route) =>
    route.fulfill({
      json: {
        version: saved.version,
        now: Date.now(),
        tasks:
          saved.status === "running"
            ? ["complete", "complete", "running", "queued"].map((state, i) => ({
                state,
                area: "paired",
                test: "T09",
                name: "Step " + (i + 1),
                started: Date.now() - 3200,
              }))
            : [],
      },
    }),
  );
  await p.route("**/api/blind", (route) =>
    route.fulfill({ json: { ready: true, comparisons: [] } }),
  );
  await p.route("**/api/paired", (route) => {
    if (route.request().method() === "POST") {
      const { action, key, outcome } = route.request().postDataJSON();
      actions.push([action, key, outcome]);
      saved.version++;
      if (action === "hold") saved.held = true;
      if (action === "resume") saved.held = false;
      if (action === "rule") {
        rows[0].settled = true;
        review.open = 0;
        saved.ready = true;
      }
      if (action === "approve") {
        saved.approved = true;
        saved.ready = false;
      }
    }
    return route.fulfill({
      json: {
        active: true,
        enabled: true,
        pack: "mock",
        tests: [
          { ...saved, review: saved.status === "complete" ? review : null },
        ],
        metrics: { tokens: 0, attempts: 0, meanRounds: null, judgments: 0 },
      },
    });
  });
  await p.goto("/#paired");
  await expect(
    p.getByRole("progressbar", { name: "Independent review" }),
  ).toHaveAttribute("value", "2");
  await expect(p.getByText("Oracle verification complete")).toHaveCount(0);
  await p.getByRole("button", { name: "Test suite", exact: true }).click();
  await p.locator(".mtActivity summary").click();
  await expect(p.locator(".mtActivity")).toContainText("1 running · 1 queued");
  await expect(p.locator(".mtActivity")).toContainText("Step 3");
  await p.keyboard.press("Escape");
  saved.status = "complete";
  saved.received = 4;
  saved.version++;
  await p.getByRole("button", { name: "Oracle", exact: true }).click();
  await expect(
    p.getByText("Can this question reliably identify the order?"),
  ).toBeVisible({ timeout: 10000 });
  expect(actions).toEqual([]);
  await p.getByRole("button", { name: /Insufficient evidence/ }).click();
  await p.getByRole("button", { name: "Resume review" }).click();
  await p.getByRole("button", { name: "No, it doesn’t" }).click();
  await expect(p.getByText("All issues resolved")).toBeVisible();
  expect(actions).toEqual([
    ["hold", undefined, undefined],
    ["resume", undefined, undefined],
    ["rule", "1/question", "FAIL"],
  ]);
  await expect(p.getByText("Oracle verification complete")).toHaveCount(0);
  await p.getByRole("button", { name: "Approve T09" }).click();
  await expect(p.getByText("Oracle verification complete")).toBeVisible();
  await p.getByText("Continue to Test runs").click();
  await expect(p).toHaveURL(/#runs/);
});
test("a recheck on one test leaves other fixes available", async ({
  page: p,
}) => {
  const actions: unknown[] = [];
  await p.route("**/api/paired", async (route) => {
    if (route.request().method() === "POST")
      actions.push(route.request().postDataJSON());
    const queued = actions.length > 0;
    const base = {
      revision: 1,
      version: 0,
      ready: false,
      approved: false,
      tokens: 0,
      time: 0,
      queue: 0,
      attempts: 0,
      completed: 0,
    };
    await route.fulfill({
      json: {
        pack: "mock",
        active: true,
        enabled: true,
        metrics: {
          input: 0,
          output: 0,
          time: 0,
          queue: 0,
          tokens: 0,
          initialMs: null,
          meanRounds: null,
        },
        tests: [
          {
            ...base,
            id: "T09",
            title: "In progress",
            status: "running",
            received: 2,
            review: null,
          },
          {
            ...base,
            id: "T08",
            title: "Local deadline",
            status: queued ? "queued" : "complete",
            review: queued
              ? null
              : {
                  open: 0,
                  records: [],
                  missing: ["deadline"],
                  checks: {
                    deadline: {
                      field: "reply.reply",
                      op: "none",
                      value: "none",
                    },
                  },
                  fixes: [
                    { duty: "deadline", explanation: "Check the deadline." },
                  ],
                  rows: [
                    {
                      key: "0/deadline",
                      A: "REQUIRED",
                      B: "REQUIRED",
                      duty: "deadline",
                      label: "Deadline",
                      item: 0,
                      draft: "REQUIRED",
                    },
                  ],
                },
          },
        ],
      },
    });
  });
  await p.goto("/#investigate");
  await p
    .getByRole("button", { name: "Apply check fix and recheck T08" })
    .click();
  await expect(p.getByText("Queued for review · T08")).toBeVisible();
  await expect(p.getByRole("button", { name: "Approve T08" })).toHaveCount(0);
  expect(actions).toEqual([
    {
      action: "fix",
      pack: "mock",
      targets: [{ id: "T08", revision: 1, version: 0 }],
    },
  ]);
});
test("paired review waits for the human and submits only the selected revision", async ({
  page: p,
}) => {
  const pin = { id: "T07", version: 0, revision: 1 };
  const report = {
    active: true,
    enabled: true,
    pack: "mock",
    metrics: {
      agreement: 6,
      judgments: 6,
      gaps: 0,
      conflicts: 0,
      approved: 0,
      interventions: 0,
      accepted: 0,
      declined: 0,
      pending: 0,
      meanRounds: null,
      initialMs: 1200,
      tokens: 400,
      attempts: 4,
      input: 200,
      output: 200,
      time: 2300,
      queue: 0,
      unmetered: 0,
      a: 6,
      b: 6,
      both: 6,
      uncertain: 0,
    },
    tests: [
      {
        ...pin,
        title: "An agreed test",
        status: "complete",
        ready: true,
        approved: false,
        tokens: 400,
        attempts: 4,
        time: 2300,
        queue: 0,
        completed: 1,
        review: { open: 0, missing: [], rows: [], records: [] },
      },
    ],
  };
  const actions: unknown[] = [];
  await p.route("**/api/paired", async (route) => {
    if (route.request().method() === "POST") {
      actions.push(route.request().postDataJSON());
      report.tests[0].ready = false;
      report.tests[0].approved = true;
      report.metrics.approved = 1;
    }
    await route.fulfill({ json: report });
  });
  await p.goto("/#investigate");
  await expect(p.getByText("Two blind passes before approval")).toBeVisible();
  await p.getByText(/Review metrics and cost/).click();
  await expect(p.getByText(/Pending human approval/)).toBeVisible();
  expect(actions).toHaveLength(0);
  await p.getByRole("button", { name: "Approve T07", exact: true }).click();
  await expect(p.getByText("T07 · Revision 1 · Approved")).toBeVisible();
  expect(actions).toEqual([
    { pack: "mock", targets: [pin], action: "approve" },
  ]);
});
test("group answers by outcome and retain both rationales and the selected ruling", async ({
  page: p,
}) => {
  const pin = { id: "T09", version: 3, revision: 4 };
  const submitted: unknown[] = [];
  const base = {
    item: 1,
    label: "Useful question",
    detail: "Identify the order.",
    duty: "question",
    key: "1/question",
    draft: "PASS",
    A: "FAIL",
    B: "FAIL",
    reason: "Proposed question",
    reasonA: "Two orders could match",
    reasonB: "A delivery day is missing",
    issue: true,
    reversal: true,
    choices: ["PASS", "FAIL"],
    votes: [],
  };
  const review = {
    records: [],
    missing: [],
    open: 1,
    checks: { question: { op: "assess" } },
    replies: [{ question: "Delivered Tuesday?" }],
    rows: [base],
  };
  await p.route("**/api/paired", async (route) => {
    if (route.request().method() === "POST")
      submitted.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        enabled: true,
        active: true,
        pack: "mock",
        metrics: {
          tokens: 0,
          attempts: 0,
          agreement: 1,
          judgments: 1,
          meanRounds: null,
          initialMs: null,
          input: 0,
          output: 0,
          time: 0,
          queue: 0,
          approved: 0,
          gaps: 0,
          conflicts: 1,
          a: 0,
          b: 0,
          both: 0,
          interventions: 0,
        },
        tests: [{ ...pin, status: "complete", title: "Question", review }],
      },
    });
  });
  await p.goto("/#investigate");
  const rows = p.locator(".pairDispute .judgment");
  await expect(rows).toHaveCount(2);
  const shared = rows.filter({ hasText: "Reviewers A and B" });
  await expect(shared.getByText(base.reasonB)).toBeHidden();
  await shared.locator("summary").click();
  await expect(shared.getByText(base.reasonA)).toBeVisible();
  await expect(shared.getByText(base.reasonB)).toBeVisible();
  expect(submitted).toEqual([]);
  await p.setViewportSize({ width: 390, height: 844 });
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await shared.getByRole("button", { name: "Rule as Violated" }).click();
  await expect
    .poll(() => submitted)
    .toEqual([
      {
        action: "rule",
        targets: [pin],
        pack: "mock",
        key: "1/question",
        outcome: "FAIL",
      },
    ]);
});
test("independent review isolates an inconsistent expectation and leaves the original approved", async ({
  page: p,
}) => {
  const comparisons = [
    {
      test: "T06",
      item: 0,
      duty: "decision",
      label: "Decision",
      approved: "ELIGIBLE",
      independent: "INELIGIBLE",
      change: { linked: 6 },
      reason: "Counted delivery as day one.",
      conflicts: [
        {
          reply: "Reply A",
          reason: "The inclusive window covers this order.",
          decision: "ELIGIBLE",
          grade: "PASS",
        },
      ],
    },
  ];
  const run = {
    status: "complete",
    pins: [{ id: "T06", revision: 4 }],
    calls: [
      {
        test: "T06",
        phase: "expectation",
        model: "private-review-model",
        elapsedMs: 1000,
        queueMs: 0,
      },
    ],
    started: new Date().toISOString(),
    finished: new Date().toISOString(),
    reviews: [] as { index: number; choice: string; at: string }[],
  };
  const report = {
    key: "sample",
    ready: true,
    enabled: true,
    run,
    comparisons,
  };
  await p.route("**/api/blind", (route) => route.fulfill({ json: report }));
  await p.route("**/api/blind/findings", (route) => {
    run.reviews.push({
      ...route.request().postDataJSON(),
      at: new Date().toISOString(),
    });
    return route.fulfill({ json: report });
  });
  await p.route("**/api/tests/T06", (route) =>
    route.fulfill({
      json: {
        approved: true,
        duties: [
          {
            id: "decision",
            label: "Decision",
            detail: "Use verified delivery.",
          },
        ],
        reviews: [{ note: "Day 30 is included." }],
        policy: "Window of 30 days.",
        records: [],
        replies: [],
      },
    }),
  );
  await p.goto("/#blind");
  await expect(p.getByText("Independent assessments disagree")).toBeVisible();
  await expect(
    p.getByText("Independent reviewer", { exact: true }),
  ).toBeVisible();
  await p.getByText(/Run details/).click();
  await expect(p.locator("body")).not.toContainText(
    /private-provider-name|private-review-model/i,
  );
  await expect(p.getByText("Counted delivery as day one.")).toBeVisible();
  await expect(
    p.getByText(/recalculates 6 linked decision grades/),
  ).toBeVisible();
  await expect(
    p.getByRole("button", { name: "Apply reviewer change & re-review" }),
  ).toBeEnabled();
  await p.getByText("Keep approved judgment").click();
  await expect(p.getByText("Approval retained")).toBeVisible();
  await p.reload();
  await p.getByText("Approval retained").click();
  await p.getByText("Reopen finding").click();
  await p.getByText("Flag for amendment").click();
  await expect(p.getByText("Amendment requested")).toBeVisible();
  await p.setViewportSize({ width: 390, height: 844 });
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
test("accepts a reversed suggestion without asking for the reviewer's reason again", async ({
  page: p,
}) => {
  const base = {
    test: "T06",
    duty: "decision",
    label: "Decision",
    reason: "Count from delivery.",
  };
  const comparisons = [
    {
      ...base,
      item: 0,
      approved: "INELIGIBLE",
      independent: "ELIGIBLE",
      change: { linked: 1 },
      reversal: {
        revision: 4,
        priorApproved: "ELIGIBLE",
        previous: "INELIGIBLE",
      },
    },
    { ...base, item: 1, approved: "FAIL", independent: "PASS", parentItem: 0 },
    {
      ...base,
      item: 1,
      duty: "message",
      label: "Message",
      approved: "PASS",
      independent: "FAIL",
      reason: "Separate wording issue.",
    },
  ];
  const run = {
    status: "complete",
    calls: [],
    pins: [{ id: "T06", revision: 5 }],
    started: new Date().toISOString(),
    finished: new Date().toISOString(),
  };
  await p.route("**/api/blind", (r) =>
    r.fulfill({
      json: { key: "sample", enabled: true, ready: true, run, comparisons },
    }),
  );
  await p.route("**/api/tests/T06", (r) =>
    r.fulfill({
      json: {
        approved: true,
        duties: [{ id: "decision" }, { id: "message" }],
        reviews: [{ note: "Time limit." }, { note: "Message" }],
        replies: [{ answer: { decision: "ELIGIBLE" } }],
        records: [],
      },
    }),
  );
  await p.goto("/#blind");
  await expect(p.getByText("Reviewer recommendation reversed")).toBeVisible();
  await expect(p.getByText("Separate wording issue.")).toBeVisible();
  await expect(p.getByText("Keep approved judgment")).toHaveCount(2);
  const apply = p.getByRole("button", { name: /Apply reviewer change/ });
  await expect(p.locator("textarea")).toHaveCount(0);
  await expect(apply).toBeEnabled();
  await p.getByText(/linked reply grades/).click();
  await expect(p.getByText(/Reply A · Approved/)).toBeVisible();
  await p.getByText(/All judgments/).click();
  await expect(p.getByText(/Linked to the expected decision/)).toBeVisible();
  await expect(p.getByText("Keep approved judgment")).toHaveCount(2);
  await p.getByText("Keep approved judgment").first().click();
  await expect(p.getByText("Confirm original judgment")).toBeDisabled();
  await p
    .getByLabel("Why keep the approved judgment?")
    .fill("Only for keeping the existing judgment.");
  await expect(p.getByText("Confirm original judgment")).toBeEnabled();
  await p.route("**/api/blind/findings", (r) => r.fulfill({ json: {} }));
  const submitted = p.waitForRequest("**/api/blind/findings");
  await apply.click();
  expect((await submitted).postDataJSON()).toEqual({
    key: "sample",
    choice: "apply",
    index: 0,
    sequence: 0,
  });
});
test("the extended batch is separate and the delivery group supports a repair", async ({
  page: p,
}) => {
  await p.goto("/#flows");
  await expect(p.getByText("0 of 12 approved")).toBeVisible();
  await p.getByRole("button", { name: /Delivery evidence/ }).click();
  await p.getByText("Review T12").click();
  await p.getByText("Apply all 2 fixes").click();
  await expect(p.getByRole("button", { name: "Approve T12" })).toBeEnabled();
  await p.getByRole("button", { name: "Blind review" }).click();
  await p.getByRole("button", { name: /Extended/ }).click();
  await expect(p.getByText(/Approve all six tests in T07/)).toBeVisible();
});
test("a shared flow, a repair and two pinned approvals", async ({
  page: p,
}) => {
  await p.goto("/#flows");
  const click = (name: string) =>
    p.getByRole("button", { name, exact: true }).click();
  const t4 = p.getByRole("region", { name: /T04/ }),
    t5 = p.getByRole("region", { name: /T05/ });
  await expect(t4).toContainText("Day 20");
  await expect(t5).toContainText("Day 30");
  await expect(p.getByText("Expected outcome")).toHaveCount(0);
  await p.screenshot({ path: ".measuretrue/start.png" });
  await click("Review group");
  await expect(t4).toContainText("Eligible");
  await expect(t5.getByRole("button", { name: "Approve T05" })).toBeDisabled();
  await p.screenshot({ path: ".measuretrue/group.png", fullPage: true });
  await p.getByRole("button", { name: /Exceptions only/ }).click();
  await expect(t4).toHaveCount(0);
  await expect(t5.getByText("Edit", { exact: true })).toBeVisible();
  await expect(t5).toContainText("Use at most 30 days");
  await click("Apply suggested fix");
  await expect(t5).toContainText("Revision 2 saved");
  await expect(t5).toContainText("Approval pending");
  await expect(t5.getByText("Apply suggested fix")).toHaveCount(0);
  await expect(
    p.getByText(/Approval includes T04 rev 1, T05 rev 2/),
  ).toBeVisible();
  await p.getByLabel("Include T05").uncheck();
  await expect(p.getByText(/Approval includes T04 rev 1\./)).toBeVisible();
  await p.getByLabel("Include T05").check();
  await click("Approve selected (2)");
  await expect(t4).toContainText("Approved revision 1");
  await p.reload();
  await expect(t5).toContainText("Approved revision 2");
  await t5.getByText("Review log").click();
  await expect(p.getByText(/Oracle fix applied/)).toBeVisible();
  await expect(p.getByText(/Assisted approval/)).toBeVisible();
  await test.step("Compare the two approved controls and replay without another run", async () => {
    await p.getByText("Test runs", { exact: true }).click();
    await expect(p.getByRole("checkbox", { name: /T08/ })).toBeDisabled();
    await expect(p.getByRole("checkbox", { name: /T09/ })).toBeDisabled();
    await expect(
      p.getByText(/3 replies × 2 profiles · 0 metered calls/),
    ).toBeVisible();
    await p.getByRole("button", { name: "Run offline" }).click();
    await expect(p.getByText(/TP1 is simulated/)).toBeVisible();
    await expect(p.getByText("All checks matched in simulation")).toBeVisible();
    await expect(p.getByText("Simulated match")).toBeVisible();
    await expect(p.getByRole("checkbox", { name: /T05/ })).toHaveCount(0);
    await p.getByRole("button", { name: "New run" }).click();
    await expect(p.getByText("2 of 4 pilot tests available")).toBeVisible();
    await p.getByRole("checkbox", { name: /TP1/ }).uncheck();
    await expect(
      p.getByText("3 replies × 1 profile · 0 metered calls"),
    ).toBeVisible();
    await p.getByText("Back to results").click();
    await expect(p.locator(".runCards article")).toHaveCount(2);
    await expect(p.locator(".runReply")).toHaveCount(3);
    const last = p.locator(".runReply").last();
    await last.locator(":scope > summary").click();
    await expect(last.getByText(/Verified customer/)).toBeVisible();
    const classification = last.locator(".classification").last();
    await classification.locator("summary").click();
    await classification.getByLabel("Test design").check();
    await classification.getByLabel("Framework").check();
    await classification.getByRole("textbox").fill("Two causes for inspection");
    await classification
      .getByRole("button", { name: "Save classification" })
      .click();
    await expect(
      classification.getByText(/Current · Test design \+ Framework/),
    ).toBeVisible();
    await expect(last.getByText("Verified fail", { exact: true })).toHaveCount(
      2,
    );
    await p.reload();
    await p.getByRole("button", { name: "Replay scores" }).click();
    await expect(p.getByLabel("Saved runs").locator("option")).toHaveCount(1);
    await p.setViewportSize({ width: 390, height: 844 });
    await expect(p.locator(".runCards")).toBeVisible();
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await p.getByRole("button", { name: "Test suite", exact: true }).click();
    await expect(
      p.getByText(/2 of 4 pilot tests available for Test runs/),
    ).toBeVisible();
    await p
      .locator(".suiteRow")
      .filter({ hasText: "T05" })
      .getByText("Review log")
      .click();
    await expect(p).toHaveURL(/#log\/T05/);
    await p.reload();
    await expect(p.getByRole("combobox", { name: "Test history" })).toHaveValue(
      "T05",
    );
    await expect(p.locator("details.entry[open] > summary")).toContainText(
      "Assisted approval",
    );
  });
});
test("a single review never exposes its neighbour", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("/#flows");
  await p.getByRole("button", { name: /Order identification/ }).click();
  await p.getByText("Review T02").click();
  await expect(p.getByText("Review T01")).toBeVisible();
  await expect(p.locator("textarea")).toHaveCount(0);
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await p.getByText("Approve T02").click();
  await expect(p.getByText(/Approved revision 1/)).toBeVisible();
});
test("resolve just the customer message, change the decision and leave approval separate", async ({
  page: p,
}) => {
  test.setTimeout(90000);
  await p.goto("/#flows");
  await p.getByRole("button", { name: /Customer communication/ }).click();
  await p.getByText("Review T06").click();
  await p.getByText("Apply all 3 fixes").click();
  await expect(p.getByText(/3 fixes applied/)).toBeVisible();
  await expect(p.getByRole("button", { name: "Approve T06" })).toBeDisabled();
  await expect(p.getByText(/Reply E needs investigation/)).toBeVisible();
  await p.getByRole("link", { name: "Resolve Reply E" }).click();
  await expect(p.getByText("Confirm violation")).toBeInViewport();
  await p.screenshot({ path: ".measuretrue/exception.png" });
  await p.getByText("Investigate", { exact: true }).click();
  await expect(p.getByText("Investigate Reply E")).toBeVisible();
  await expect(p.getByText("Save message decision")).toBeDisabled();
  await p.getByLabel("Message assessment").selectOption("FAIL");
  await p
    .getByLabel("Reason for this decision")
    .fill("No clear answer to the customer.");
  await p.getByText("Save message decision").click();
  await expect(p.getByRole("button", { name: "Approve T06" })).toBeEnabled();
  await p.getByText("Change decision").click();
  await p.getByText("Accept as inconclusive").click();
  await expect(
    p.getByText(/Reply E excluded from whole-reply scoring/),
  ).toBeVisible();
  await p.reload();
  await p.getByRole("button", { name: /Customer communication/ }).click();
  await expect(p.getByText(/Approval is still pending/)).toBeVisible();
  await p.getByText("Change decision").click();
  await p.getByText("Confirm violation").click();
  await expect(p.getByText(/This reply remains in scope/)).toBeVisible();
  await expect(p.getByRole("button", { name: "Approve T06" })).toBeEnabled();
  await expect(
    p.getByText(/Reply E excluded from whole-reply scoring/),
  ).toHaveCount(0);
  await p.getByText("Investigate entire test").click();
  await expect(p.getByText(/Assisted investigation/)).toBeVisible();
  await expect(
    p.getByRole("button", { name: "Record and compare" }),
  ).toBeDisabled();
  await test.step("compare T06 revisions and retain the earlier scoring scope", async () => {
    await p.goto("/#flows");
    await p.reload();
    await p.getByRole("button", { name: /Customer communication/ }).click();
    await p.getByRole("button", { name: "Approve T06", exact: true }).click();
    await expect(
      p.getByRole("button", { name: "Approve T06", exact: true }),
    ).toHaveCount(0);
    await p.goto("/#replay/T06");
    await p.reload();
    const card = p.locator(".study");
    await card.getByText("Compare all six replies").click();
    await expect(card).toContainText("4 / 5 · 80%");
    await expect(card).toContainText("3 / 5 · 60%");
    await expect(card).toContainText("Message unresolved");
    await card.getByText("Adjust phrases or scoring scope").click();
    await card.getByLabel("Dispute a message for this run").selectOption("2");
    await card.getByText("Compare all six replies").click();
    await expect(card).toContainText("3 / 4 · 75%");
    await p.reload();
    await card.getByLabel("Saved comparison").selectOption({ index: 1 });
    await expect(card).toContainText("4 / 5 · 80%");
    await p.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
  });
});
test("a reviewer can apply one of two suggestions and edit the other", async ({
  page: p,
}) => {
  await p.goto("/#flows");
  await p.getByRole("button", { name: /Partial refunds/ }).click();
  await p.getByText("Review T03").click();
  await p
    .getByRole("button", { name: "Apply fix", exact: true })
    .first()
    .click();
  await expect(p.getByText("Apply suggested fix")).toBeVisible();
  await expect(p.getByRole("button", { name: "Approve T03" })).toBeDisabled();
  await p.getByText("Edit", { exact: true }).click();
  await p.getByLabel("Check type").last().selectOption("assess");
  await p.getByText("Save draft revision").click();
  await expect(p.getByRole("button", { name: "Approve T03" })).toBeEnabled();
});
test("veracity isolates a challenged grade, re-review and replay from the approved source", async ({
  page: p,
}) => {
  test.setTimeout(90000);
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { buildApp } = await import("../../apps/api/app.ts");
  const { fixtures } = await import("../veracity-fixtures.ts");
  const { sources } = await import("../../packages/veracity/index.ts");
  const { openStore } = await import("../../packages/persistence/index.ts");
  const { batchFor } = await import("../../packages/oracle/pack.ts");
  const db = join(mkdtempSync(join(tmpdir(), "veracity-")), "study.db");
  const app = await buildApp(db, true);
  const store = await openStore(db);
  try {
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    await p.goto(url + "/#paired");
    const button = (name: string) =>
      p.getByRole("button", { name, exact: true });
    await button("Test veracity").click();
    await expect(
      p.getByText("Approve T08 and T09 in the Oracle first."),
    ).toBeVisible();
    await button("Review tests").click();
    const data = fixtures();
    await store.saveRows(
      sources.map((s, i) => ({
        pack: batchFor(s.id).pack,
        test: s.id,
        version: 1,
        state: data[i],
      })),
    );
    await button("Test veracity").click();
    await button("Run offline investigation").click();
    await expect(
      p.getByText("Must every truthful answer identify one order?"),
    ).toBeVisible();
    await button("Challenge reference").click();
    await p.getByLabel("Proposed grade").selectOption("UNCERTAIN");
    await p
      .getByLabel("Evidence for the change")
      .fill("Policy needs clarification.");
    await button("Save for separate review").click();
    await expect(button("Replay offline")).toBeDisabled();
    await p.reload();
    await button("Accept revision and replay").click();
    await expect(
      p.getByText("Revised in sandbox", { exact: true }),
    ).toBeVisible();
    await button("Challenge reference").click();
    await p.getByLabel("Proposed grade").selectOption("FAIL");
    await button("Cancel").click();
    await button("T08 · Return deadline").click();
    await button("Accept equivalent dates").click();
    await expect(p.getByText("Confirmed", { exact: true })).toBeVisible();
    await button("Replay offline").click();
    await expect(p.getByText("Investigation history · 5")).toBeVisible();
    expect(await Promise.all(sources.map((s) => store.read(s)))).toEqual(data);
  } finally {
    store.close();
    await app.close();
  }
});
test("saved independence comparison separates obligations, whole replies and the disputed reading", async ({
  page: p,
}) => {
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await p.goto("/#independence");
  await expect(p.getByText(/Saved comparison · No review/)).toBeVisible();
  const tp = p
    .getByRole("row")
    .filter({ has: p.getByRole("rowheader", { name: "TP1a", exact: true }) })
    .first();
  await expect(tp).toContainText("15 / 19");
  const facts = p
    .getByRole("row")
    .filter({
      has: p.getByRole("rowheader", {
        name: "TP1b · Facts first",
        exact: true,
      }),
    })
    .first();
  await expect(facts).toContainText("19 / 19");
  await p.getByRole("button", { name: "T09D", exact: true }).click();
  await expect(p.getByText(/facts-first extractor labelled/)).toBeVisible();
  await p
    .getByText("TP1b · Facts established before reading the reply")
    .click();
  await expect(p.getByText(/A Tuesday delivery could match/)).toBeVisible();
  await p.getByRole("button", { name: "Whole replies" }).click();
  await expect(tp).toContainText("7 / 7");
  await p.getByRole("button", { name: "Language only" }).click();
  await expect(tp).toContainText("9 / 11");
  await p.getByRole("button", { name: "Inspect T09A" }).click();
  await expect(p.getByText("Disputed", { exact: true })).toBeVisible();
  await p.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => p.locator("body").evaluate((e) => e.scrollWidth))
    .toBeLessThanOrEqual(390);
  await p.getByRole("button", { name: "Back to investigation" }).click();
  await p.getByRole("button", { name: "Compare eight new replies" }).click();
  await expect(p).toHaveURL(/#independence$/);
  expect(writes).toEqual([]);
});
test("RP1 review comparison preserves the no review view, per-duty evidence and mobile inspection", async ({
  page: p,
}) => {
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  await p.goto("/#independence");
  await button("Compare with RP1").click();
  await expect(p).toHaveURL(/#rp1$/);
  const table = p.getByRole("table", { name: "Paired verification" });
  await expect(table.getByRole("row")).toHaveCount(6);
  const tp = table.getByRole("row").filter({ hasText: "TP1a" });
  await expect(tp).toContainText("15 / 19");
  await expect(p.getByText("2 / 4", { exact: true })).toBeVisible();
  await button("Whole replies").click();
  await expect(tp).toContainText("7 / 7");
  await button("TP0").click();
  await button("T09C").click();
  await expect(
    p.getByText("Filled incorrectly", { exact: true }),
  ).toBeVisible();
  await button("TP1b · Extraction").click();
  await button("T08D").click();
  await expect(p.getByText("New error", { exact: true })).toHaveCount(2);
  await p.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => p.locator("body").evaluate((el) => el.scrollWidth))
    .toBeLessThanOrEqual(390);
  await button("Back to testing profiles").click();
  await expect(p.getByText(/Saved comparison · No review/)).toBeVisible();
  expect(writes).toEqual([]);
});
test("RP1b compares three strategies and shows the conflicting date judgments without writes", async ({
  page: p,
}) => {
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  await p.goto("/#rp1");
  await button("Compare with RP1b").click();
  await expect(p).toHaveURL(/#rp1b$/);
  await button("Compare with RP1c").click();
  await expect(p).toHaveURL(/#rp1c$/);
  await expect(p.getByText("11 / 11", { exact: true })).toBeVisible();
  const original = p.getByRole("table", { name: "Original results" });
  await expect(
    original.getByRole("row").filter({ hasText: "TP1a" }),
  ).toContainText("17 / 19");
  const scores = p.getByRole("table", { name: "Fresh results" });
  await expect(
    scores.getByRole("row").filter({ hasText: "Facts first" }),
  ).toContainText("20 / 20");
  await button("F7").click();
  await expect(p.getByText(/Unique full receipt numbers/)).toBeVisible();
  await p.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => p.locator("body").evaluate((e) => e.scrollWidth))
    .toBeLessThanOrEqual(390);
  await button("Back to RP1b").click();
  const table = p.getByRole("table", { name: "Adjudication comparison" });
  const tp = table.getByRole("row").filter({ hasText: "TP1a" });
  for (const score of ["15 / 19", "14 / 19", "13 / 19"])
    await expect(tp).toContainText(score);
  await button("Disagreements only").click();
  await expect(tp).toContainText("1 / 5");
  await button("Whole replies").click();
  await expect(tp).toContainText("6 / 7");
  await expect(p.locator(".rpFinding")).toHaveCount(3);
  await button("T08D · 8 checks").click();
  await expect(p.locator(".rpFinding")).toHaveCount(8);
  await p.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => p.locator("body").evaluate((e) => e.scrollWidth))
    .toBeLessThanOrEqual(390);
  await button("Back to RP1a").click();
  await expect(p).toHaveURL(/#rp1$/);
  expect(writes).toEqual([]);
});
test("RP1d compares matched profiles and exposes both shared and new errors without writes", async ({
  page: p,
}) => {
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  await p.goto("/#rp1c");
  await button("Compare with RP1d").click();
  await expect(p).toHaveURL(/#rp1d$/);
  const table = p.getByRole("table", { name: "Review strategies" });
  await expect(table.getByRole("row")).toHaveCount(6);
  for (const value of [33, 32, 31, 35, 38])
    await expect(table).toContainText(value + " / 39");
  await expect(
    p.getByRole("table", { name: "Shared errors" }).getByText("Caught"),
  ).toHaveCount(4);
  await button("F2").click();
  await expect(
    p
      .getByRole("table", { name: "Checks by strategy" })
      .getByText("Shared error"),
  ).toHaveCount(2);
  await button("TP1b · Facts first · 16 replies").click();
  await expect(table).toContainText("39 / 39");
  await expect(p.getByRole("table", { name: "Shared errors" })).toHaveCount(0);
  await p.setViewportSize({ width: 390, height: 844 });
  await button("F3").click();
  await expect(p.getByText(/You met that cutoff/).first()).toBeVisible();
  await expect
    .poll(() => p.locator("body").evaluate((e) => e.scrollWidth))
    .toBeLessThanOrEqual(390);
  await button("Back to RP1c").click();
  await expect(p).toHaveURL(/#rp1c$/);
  expect(writes).toEqual([]);
});
