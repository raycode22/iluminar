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

test("media landscape filters synthetic sources and paginates", async ({
  page,
}) => {
  await page.goto("/landscape");

  await expect(page.getByText("Synthetic demonstration")).toBeVisible();
  await expect(
    page.getByText("Showing 1–3 of 5 synthetic sources"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    page.getByText("Showing 4–5 of 5 synthetic sources"),
  ).toBeVisible();
  await expect(
    page.getByText("Tanod Signal Desk", { exact: true }),
  ).toBeVisible();

  await page.getByLabel("Geography").selectOption("Fictional Kalawit Province");
  await expect(
    page.getByText("Showing 1–3 of 3 synthetic sources"),
  ).toBeVisible();
});

test("source registry exposes searchable directory and verification state", async ({
  page,
}) => {
  await page.goto("/sources");

  await expect(
    page.getByRole("heading", { name: "Philippine source directory" }),
  ).toBeVisible();
  await expect(page.getByLabel("Search sources")).toBeVisible();
  await expect(page.getByLabel("Feed verification")).toBeVisible();
  await expect(
    page.getByRole("table", {
      name: "Registered source directory and feed verification status",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Directory descriptions and CSV feed claims are preserved as supplied.",
    ),
  ).toBeVisible();
});

test("analytical routes disclose synthetic data and unresolved methods", async ({
  page,
}) => {
  await page.goto("/coverage");
  await expect(
    page.getByRole("heading", { name: "Coverage share and gap monitoring" }),
  ).toBeVisible();
  await expect(
    page.getByText("Percentage display remains disabled").first(),
  ).toBeVisible();
  await expect(
    page.getByText("Establishment Coverage Gap · not configured").first(),
  ).toBeVisible();

  await page.goto("/stories");
  await expect(page.getByText("Coverage timeline").first()).toBeVisible();

  await page.goto("/framing");
  await expect(
    page.getByRole("heading", {
      name: "Headline and framing matrix",
      level: 2,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Difference in emphasis only; absence is not evidence of intent.",
    ),
  ).toBeVisible();

  await page.goto("/ownership");
  await expect(
    page.getByText("Not assessed — synthetic illustration only"),
  ).toBeVisible();

  await page.goto("/claims");
  await expect(page.getByText("Assessment: Unresolved")).toBeVisible();
  await expect(
    page.getByText("Synthetic fixture; not human-reviewed"),
  ).toBeVisible();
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

  const claimAssessment = await request.post(
    "/api/claims/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/assessments",
    {
      data: {
        outcome: "supported",
        rationale: "A test proposal without authentication.",
        methodologyVersionId: "321f0a29-1f91-4e31-b312-2a54f6edaf98",
        evidence: [
          {
            evidenceItemId: "034baf03-6425-486d-8fe1-7119bb8d7556",
            relation: "supports",
            rationale: "This is a test reference.",
          },
        ],
      },
    },
  );
  expect(claimAssessment.status()).toBe(401);

  const sourceImport = await request.post("/api/source-directory/import");
  expect(sourceImport.status()).toBe(401);

  const feedVerification = await request.post(
    "/api/source-directory/034baf03-6425-486d-8fe1-7119bb8d7556/verify-feed",
  );
  expect(feedVerification.status()).toBe(401);

  const sourceRoleReview = await request.patch(
    "/api/source-directory/034baf03-6425-486d-8fe1-7119bb8d7556/roles/034baf03-6425-486d-8fe1-7119bb8d7556",
    {
      data: {
        reviewStatus: "reviewed",
        rationale: "Unauthorized review attempt.",
        evidenceReferences: [
          {
            sourceUrl: "https://example.test/source",
            note: "Test-only evidence.",
          },
        ],
      },
    },
  );
  expect(sourceRoleReview.status()).toBe(401);
});
