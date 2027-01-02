import { test, expect } from "@playwright/test";
test("T06 offers the combined correction before individual fixes and reply details", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/#review/T06");
  const review = page.getByRole("button", { name: "Review T06", exact: true });
  await review.click();
  const apply = page.getByRole("button", {
    name: "Apply all 3 fixes",
    exact: true,
  });
  await expect(apply).toBeInViewport({ ratio: 1 });
  const first = page
    .getByRole("button", { name: "Apply fix", exact: true })
    .first();
  expect((await apply.boundingBox())!.y).toBeLessThan(
    (await first.boundingBox())!.y,
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  await expect(apply).toBeVisible();
  await expect(apply).toBeInViewport({ ratio: 1 });
  await apply.click();
  await expect(page.getByText(/3 fixes applied/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Approve T06", exact: true }),
  ).toBeDisabled();
  await expect(page.getByText("Confirm violation")).toBeVisible();
});
