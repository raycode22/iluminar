import { expect, test } from "@playwright/test";

test("dashboard renders synthetic data and display preferences", async ({
  page,
}) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", { name: "Today's overview" }),
  ).toBeVisible();
  await expect(page.getByText("Demonstration data")).toBeVisible();
  await expect(page.getByText("Monitored stories")).toBeVisible();

  await page.getByLabel("Appearance").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByLabel("Density").selectOption("compact");
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
});

test("dashboard remains usable at mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await expect(page.getByRole("navigation")).toBeVisible();
  await expect(page.getByText("Observed items")).toBeVisible();
});

test("protected editorial API rejects unauthenticated mutations", async ({
  request,
}) => {
  const me = await request.get("/api/auth/me");
  expect(me.status()).toBe(401);

  const entity = await request.post("/api/entities", {
    data: {
      entityType: "publisher",
      canonicalName: "Unauthorized synthetic entity",
    },
  });
  expect(entity.status()).toBe(401);
});
