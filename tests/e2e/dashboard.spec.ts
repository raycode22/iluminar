import { expect, test } from "@playwright/test";

test("homepage renders the news shell and a theme toggle", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("link", { name: "Iluminar home" })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Primary navigation" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Latest news", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "One story, many voices", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Explore the intelligence", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Publishers represented" }),
  ).toBeVisible();
  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute(
    "href",
    /\/favicon\.ico/,
  );
  await expect(page.locator("nav .nav-icon")).toHaveCount(6);
  await expect(page.locator("nav .nav-icon").first()).toHaveAttribute(
    "src",
    /cdn\.jsdelivr\.net\/npm\/@fluentui\/svg-icons@1\.1\.348/,
  );
  await expect(page.locator("body")).toHaveCSS("font-family", /Manrope/);

  await page
    .getByRole("button", { name: "Switch to Iluminar Dark theme" })
    .click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    "iluminar-dark",
  );
  await expect(
    page.getByRole("button", { name: "Switch to Iluminar Light theme" }),
  ).toBeVisible();
});

test("settings page persists theme and density preferences", async ({
  page,
}) => {
  await page.goto("/settings");

  await expect(
    page.getByRole("heading", { name: "Make Iluminar yours" }),
  ).toBeVisible();
  await page.getByRole("radio", { name: /Coastal Sage/ }).check();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    "coastal-sage",
  );
  await page.getByRole("radio", { name: /Compact/ }).check();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    "coastal-sage",
  );
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await expect(page.getByRole("radio", { name: /Coastal Sage/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Compact/ })).toBeChecked();

  await page.setViewportSize({ width: 390, height: 844 });
  const documentWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  const viewportWidth = await page.evaluate(
    () => document.documentElement.clientWidth,
  );
  expect(documentWidth).toBeLessThanOrEqual(viewportWidth);
});

test("homepage remains usable at mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await expect(page.getByLabel("Open navigation menu")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Latest news", level: 2 }),
  ).toBeVisible();
  const documentWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  const viewportWidth = await page.evaluate(
    () => document.documentElement.clientWidth,
  );
  expect(documentWidth).toBeLessThanOrEqual(viewportWidth);
});

test("media landscape filters synthetic sources and paginates", async ({
  page,
}) => {
  await page.goto("/demo/landscape");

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

test("analytical routes show empty states while demo views remain explicit", async ({
  page,
}) => {
  for (const path of ["/ownership", "/claims"]) {
    await page.goto(path);
    await expect(
      page.getByText("No assessed records", { exact: true }).first(),
    ).toBeVisible();
  }

  await page.goto("/framing");
  await expect(
    page.getByRole("heading", { name: "Headline and framing matrix" }),
  ).toBeVisible();
  await expect(
    page.getByText("machine-generated drafts", { exact: false }).first(),
  ).toBeVisible();
});

test("admin area redirects unauthenticated visitors to the labeled login page", async ({
  page,
}) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
  await expect(
    page.getByRole("heading", { name: "Sign in", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.locator("input[type='password']")).toHaveValue("");

  await page.goto("/admin/ai-providers");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/news-providers");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/sources");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/aggregator");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/ingestion");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/review");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/framing-review");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/security");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/evidence");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/agents");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/analysis");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/orientation");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/practice");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  await page.goto("/admin/system-settings");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
});

test("anonymous visitors see sign in, never an admin link or sign out", async ({
  page,
}) => {
  await page.goto("/");
  const account = page.locator(".account-control");
  await expect(account.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(account.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/login",
  );
  await expect(
    account.getByRole("link", { name: "Control Center" }),
  ).toHaveCount(0);
  await expect(account.getByRole("button", { name: "Sign out" })).toHaveCount(
    0,
  );
});

test("account area redirects anonymous visitors to the login page", async ({
  page,
}) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount/);
  await expect(
    page.getByRole("heading", { name: "Sign in", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.locator("input[type='password']")).toHaveValue("");
});

test("anonymous readers see a sign-in link instead of an article save control", async ({
  page,
}) => {
  await page.goto("/articles");
  const card = page.locator(".news-card h3 a").first();
  const empty = page.getByText("No ingested articles");
  await expect(card.or(empty).first()).toBeVisible();
  if (await empty.isVisible()) {
    test.skip(true, "Requires an ingested article record");
  }
  await card.click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const save = page.getByRole("link", { name: "Sign in to save" });
  await expect(save).toBeVisible();
  await expect(save).toHaveAttribute("href", /^\/login\?next=%2Farticles%2F/);
  await expect(page.getByRole("button", { name: "Save article" })).toHaveCount(
    0,
  );
});

test("anonymous readers see a sign-in link instead of a story save control", async ({
  page,
}) => {
  await page.goto("/stories");
  const card = page.locator(".story-card a[href^='/stories/']").first();
  const empty = page.getByText("No coverage files match");
  await expect(card.or(empty).first()).toBeVisible();
  if (await empty.isVisible()) {
    test.skip(true, "Requires a stored coverage file");
  }
  await card.click();
  await expect(
    page.getByRole("heading", { name: "Coverage in this sample" }),
  ).toBeVisible();
  const save = page.getByRole("link", { name: "Sign in to save" });
  await expect(save).toBeVisible();
  await expect(save).toHaveAttribute("href", /^\/login\?next=%2Fstories%2F/);
  await expect(page.getByRole("button", { name: "Save story" })).toHaveCount(0);
});

test("register page renders an accessible account request form", async ({
  page,
}) => {
  // First visit compiles the route on the dev server; allow for that once.
  await page.goto("/register", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "Create an account", level: 1 }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Display name")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Confirm password")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Request account" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/login",
  );
  await expect(
    page.getByText("Administrator accounts are created by the operator."),
  ).toBeVisible();
  const passwordInputs = page.locator("input[type='password']");
  await expect(passwordInputs).toHaveCount(2);
  await expect(passwordInputs.nth(0)).toHaveValue("");
  await expect(passwordInputs.nth(1)).toHaveValue("");
});

test("account control stays neutral until the session resolves", async ({
  page,
}) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/me", async (route) => {
    await gate;
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "UNAUTHENTICATED",
          message: "Authentication is required",
        },
      }),
    });
  });

  await page.goto("/");
  const account = page.locator(".account-control");
  await expect(account.getByText("Account", { exact: true })).toBeVisible();
  await expect(account.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  release();
  await expect(account.getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("administrator account menu exposes the control center", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          id: "034baf03-6425-486d-8fe1-7119bb8d7556",
          email: "administrator@example.test",
          displayName: "Ada Administrator",
          role: "administrator",
        },
      }),
    }),
  );

  await page.goto("/");
  const account = page.locator(".account-control");
  await account.locator("summary").click();
  await expect(account.getByText("Ada Administrator").first()).toBeVisible();
  await expect(account.getByRole("link", { name: "Account" })).toHaveAttribute(
    "href",
    "/account",
  );
  await expect(
    account.getByRole("link", { name: "Control Center" }),
  ).toHaveAttribute("href", "/admin");
  await expect(account.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(
    page.locator(".site-footer").getByRole("link", { name: "Account" }),
  ).toHaveAttribute("href", "/account");
});

test("mobile menu carries the account control", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".account-control")).toBeHidden();
  await page.getByLabel("Open navigation menu").click();
  await expect(
    page.locator(".mobile-menu-panel").getByRole("link", { name: "Sign in" }),
  ).toBeVisible();
});

test("analytical pages state question, data, availability, and limitation", async ({
  page,
}) => {
  for (const path of ["/framing", "/coverage", "/ownership", "/claims"]) {
    await page.goto(path);
    const layer = page
      .getByRole("region", { name: /analytical layer/ })
      .first();
    await expect(layer).toBeVisible();
    for (const label of [
      "Question",
      "Data it needs",
      "Available now",
      "Limitation",
    ]) {
      await expect(layer.getByText(label, { exact: true })).toBeVisible();
    }
  }

  await page.goto("/coverage");
  await expect(
    page.getByRole("heading", { name: "Observed sample summary" }),
  ).toBeVisible();
  await expect(page.getByText("Not configured")).toBeVisible();

  await page.goto("/demo/coverage");
  await expect(
    page.getByText("Percentage display remains disabled").first(),
  ).toBeVisible();

  await page.goto("/demo/framing");
  await expect(
    page.getByText(
      "Difference in emphasis only; absence is not evidence of intent.",
    ),
  ).toBeVisible();

  await page.goto("/demo/ownership");
  await expect(
    page.getByText("Not assessed — synthetic illustration only"),
  ).toBeVisible();

  await page.goto("/demo/claims");
  await expect(page.getByText("Assessment: Unresolved")).toBeVisible();

  await page.goto("/demo/stories");
  await expect(page.getByText("Coverage timeline").first()).toBeVisible();
  const framingLink = page
    .getByRole("link", { name: "Compare headlines and framing" })
    .first();
  await expect(framingLink).toHaveAttribute("href", /^\/demo\/framing#story-/);
  await framingLink.click();
  await expect(page).toHaveURL(/\/demo\/framing#story-/);

  await page.goto("/demo");
  await expect(
    page.getByRole("link", { name: "Story coverage comparison" }),
  ).toHaveAttribute("href", "/demo/stories");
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

test("every protected mutation route rejects unauthenticated requests", async ({
  request,
}) => {
  const protectedMutations: Array<{
    method: "POST" | "PATCH" | "DELETE";
    path: string;
  }> = [
    { method: "POST", path: "/api/admin/users" },
    {
      method: "POST",
      path: "/api/claims/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/assessments",
    },
    { method: "POST", path: "/api/disputes" },
    {
      method: "PATCH",
      path: "/api/disputes/9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
    },
    { method: "POST", path: "/api/entities" },
    {
      method: "POST",
      path: "/api/articles/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/relevance-review",
    },
    {
      method: "POST",
      path: "/api/sources/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/metadata",
    },
    {
      method: "POST",
      path: "/api/relationships/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/review",
    },
    { method: "POST", path: "/api/ingestion/due" },
    {
      method: "POST",
      path: "/api/ingestion/jobs/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/retry",
    },
    {
      method: "POST",
      path: "/api/ingestion/run/9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
    },
    { method: "POST", path: "/api/ingestion/sources" },
    {
      method: "POST",
      path: "/api/onboarding/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/correspondence",
    },
    {
      method: "PATCH",
      path: "/api/ingestion/sources/9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
    },
    { method: "POST", path: "/api/reviews" },
    { method: "POST", path: "/api/source-directory/import" },
    {
      method: "POST",
      path: "/api/source-directory/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/verify-feed",
    },
    {
      method: "PATCH",
      path: "/api/source-directory/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/roles/034baf03-6425-486d-8fe1-7119bb8d7556",
    },
    {
      method: "POST",
      path: "/api/stories/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/correction",
    },
    { method: "POST", path: "/api/agents/tasks" },
    {
      method: "POST",
      path: "/api/articles/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/framing-analysis",
    },
    {
      method: "DELETE",
      path: "/api/agents/tasks/9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
    },
  ];

  for (const mutation of protectedMutations) {
    const response = await request.fetch(mutation.path, {
      method: mutation.method,
      data: {},
    });
    expect(response.status(), `${mutation.method} ${mutation.path}`).toBe(401);
  }
});

test("ingestion operations require authentication", async ({ request }) => {
  for (const path of [
    "/api/ingestion/sources",
    "/api/ingestion/runs",
    "/api/onboarding",
    "/api/providers",
    "/api/sources/intelligence",
    "/api/articles/relevance-reviews",
    "/api/sources/intelligence",
    "/api/relationships",
    "/api/ingestion/rejected",
    "/api/admin/audit",
    "/api/sources/9f19dfe4-5eae-47e1-a36f-6cf463d8028f/metadata",
    "/api/onboarding/9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
    "/api/agents/tasks",
    "/api/agents/tasks/9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(401);
  }
});

test("real article registry shows empty and populated states separately from synthetic data", async ({
  page,
}) => {
  let params: URLSearchParams | null = null;
  await page.route("**/api/articles?*", async (route) => {
    params = new URL(route.request().url()).searchParams;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: "9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
            title: "Fictional ingested ferry article",
            canonicalUrl: "https://news.example/ferry",
            author: "Test Author",
            publishedAt: "2026-04-03T08:00:00.000Z",
            collectedAt: "2026-04-03T09:00:00.000Z",
            permittedExcerpt: "Short excerpt",
            language: "English",
            category: "News",
            publisherName: "Fictional Publisher",
            endpointUrl: "https://news.example/feed.xml",
            storyId: null,
            storyTitle: null,
            inclusionReviewStatus: null,
          },
        ],
        sources: [
          {
            endpointId: "034baf03-6425-486d-8fe1-7119bb8d7556",
            publisherName: "Fictional Publisher",
            articleCount: 1,
          },
        ],
        pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
      }),
    });
  });

  await page.goto("/articles");
  await expect(
    page.getByRole("heading", { name: "Latest articles", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Collected records only. Demonstration examples are never included",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Fictional ingested ferry article" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Original" })).toHaveAttribute(
    "href",
    "https://news.example/ferry",
  );
  await expect(page.getByText("Showing 1–1 of 1 articles")).toBeVisible();

  await page
    .getByLabel("Collection source")
    .selectOption("034baf03-6425-486d-8fe1-7119bb8d7556");
  await expect
    .poll(() => params?.get("source"))
    .toBe("034baf03-6425-486d-8fe1-7119bb8d7556");

  await page.unroute("**/api/articles?*");
  await page.route("**/api/articles?*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        sources: [],
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
      }),
    }),
  );
  await page.getByRole("searchbox", { name: "Search" }).fill("nothing");
  await expect(page.getByText("No ingested articles")).toBeVisible();
  await expect(page.getByText("No articles match these filters")).toBeVisible();
});

test("story page separates real ingested stories from the synthetic demonstration", async ({
  page,
}) => {
  await page.goto("/stories");
  await expect(
    page.getByRole("heading", { name: "Latest coverage files" }),
  ).toBeVisible();
  await expect(page.getByText("Synthetic demonstration")).toHaveCount(0);

  await page.goto("/demo/stories");
  await expect(
    page.getByRole("region", { name: "Synthetic story demonstration" }),
  ).toBeVisible();
  await expect(page.getByText("Synthetic demonstration")).toBeVisible();
});

test("source registry labels restricted sources as unavailable pending authorization", async ({
  page,
}) => {
  await page.route("**/api/source-directory?*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: "9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
            entityId: "034baf03-6425-486d-8fe1-7119bb8d7556",
            displayName: "Fictional Restricted Publisher",
            sourceType: "Regional",
            coverageFocus: "Test coverage",
            websiteUrl: "https://restricted.example",
            candidateFeedUrl: "https://restricted.example/feed",
            feedStatusClaim: "None verified",
            socialPresenceNotes: null,
            verificationNotes: null,
            notes: null,
            endpoint: {
              id: "0e8f2f1c-4b9a-4f0b-9a3e-2b6c4c1d5e77",
              url: "https://restricted.example/feed",
              status: "inactive",
              validationStatus: "unvalidated",
              feedVerificationStatus: "live_verified",
              feedLastCheckedAt: null,
              feedLastSuccessfulAt: null,
              feedLastError: null,
              language: "English",
              geographicCoverage: [],
              active: false,
              termsReviewed: false,
            },
            policy: {
              approvalStatus: "pending",
              collectionMethod: "unclear",
              termsUrl: "https://restricted.example/terms",
              reviewedAt: "2026-12-19T00:00:00.000Z",
            },
            roles: [
              {
                role: "news_publisher",
                reviewStatus: "suggested",
              },
            ],
          },
        ],
        pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
      }),
    }),
  );

  await page.goto("/sources");
  await expect(
    page.getByText("Unavailable: Seeking Authorization"),
  ).toBeVisible();
  await expect(page.getByText("Policy: pending · unclear")).toBeVisible();
});

test("media landscape distinguishes registered, verified, authorized, and independent states", async ({
  page,
}) => {
  await page.goto("/landscape");
  await expect(
    page.getByRole("heading", { name: "Media landscape", level: 1 }),
  ).toBeVisible();
  for (const label of [
    "Registered sources",
    "Registered publishers",
    "Publishers with verified identity",
    "Publishers with active collection",
    "Publishers with collected articles",
    "Publishers with unique contributions",
    "Verified parent organizations",
    "Confirmed independent publishers",
    "Publishers with unknown ownership",
  ]) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(
    page.getByRole("heading", { name: "Regional and language representation" }),
  ).toBeVisible();
  await expect(page.getByText("Registered sources in this view")).toBeVisible();
  await expect(
    page.getByText("With a recorded geographic focus"),
  ).toBeVisible();
  await expect(page.getByText("With a recorded language")).toBeVisible();
  await expect(page.getByText(/total: \d+/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Language distribution (sources)" }),
  ).toBeVisible();
  await expect(page.locator(".stacked-share-track").first()).toBeVisible();
});

test("methodology explains separate layers and stated limits", async ({
  page,
}) => {
  await page.goto("/methodology");
  await expect(
    page.getByRole("heading", {
      name: "How Iluminar reads the news",
      level: 1,
    }),
  ).toBeVisible();
  for (const title of [
    "Three layers, three questions",
    "Eight analytical dimensions",
    "Five orientation umbrellas",
    "What the numbers can and cannot say",
    "What is unavailable in this deployment",
  ]) {
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }
  for (const href of [
    "/landscape",
    "/coverage",
    "/framing",
    "/ownership",
    "/claims",
  ]) {
    await expect(page.locator(`main a[href='${href}']`).first()).toBeVisible();
  }
  await expect(
    page
      .getByRole("navigation", { name: "Explore Iluminar" })
      .getByRole("link", { name: "Methodology" }),
  ).toBeVisible();
});

test("coverage discloses publisher denominators without unsupported percentages", async ({
  page,
}) => {
  await page.goto("/coverage");
  await expect(
    page.getByText("Registered publisher identities", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Attribution-only names without registered identity", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("Parent publishing groups")).toBeVisible();
  await expect(page.getByText("Independent publishers")).toBeVisible();
  await expect(page.getByText("Not configured")).toBeVisible();
  await expect(
    page.getByText("Percentages are withheld", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Observed sample distribution" }),
  ).toBeVisible();
  await expect(
    page.getByText("Denominator: unique article observations"),
  ).toBeVisible();
  await expect(page.getByText("Time window", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Unique publishers", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Excluded observations", { exact: true }),
  ).toBeVisible();
  if ((await page.getByText("observed sample share").count()) > 0) {
    await expect(
      page.getByRole("heading", { name: "Concentration" }),
    ).toBeVisible();
    await expect(page.getByText("Publishers needed for 50%")).toBeVisible();
    await expect(page.getByText(/of \d+ observations/).first()).toBeVisible();
    if ((await page.locator(".distribution-chart").count()) > 0) {
      await expect(page.locator(".distribution-chart").first()).toBeVisible();
    }
    if ((await page.locator("svg.sparkline").count()) > 0) {
      await expect(page.locator("svg.sparkline").first()).toBeVisible();
    }
  } else {
    await expect(
      page.getByText("No observations in this window"),
    ).toBeVisible();
  }
});

test("story comparison shows coverage metadata and correction controls", async ({
  page,
}) => {
  await page.goto("/stories");
  const firstStory = page.locator(".story-card a[href^='/stories/']").first();
  await expect(firstStory).toBeVisible();
  await firstStory.click();
  await expect(
    page.getByRole("heading", { name: "Coverage in this sample" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Headline comparison" }),
  ).toBeVisible();
  await expect(page.getByText("Correct this grouping")).toBeVisible();
  await expect(
    page.getByText(/Automatic observations about the headlines/),
  ).toBeVisible();
  await expect(
    page.locator(".coverage-card .activity-span-note").first(),
  ).toBeVisible();
});

test("article card opens the reader record with provenance and honest analysis states", async ({
  page,
}) => {
  await page.goto("/");
  const articleLink = page.locator(".news-card h3 a").first();
  await expect(articleLink).toBeVisible();
  const title = (await articleLink.textContent())?.trim() ?? "";
  await articleLink.click();

  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    title.slice(0, 24),
  );
  await expect(page.getByText("What Iluminar recorded")).toBeVisible();
  const glance = page.getByRole("navigation", { name: "Analysis at a glance" });
  await expect(glance).toBeVisible();
  for (const label of [
    "Philippine relevance",
    "Framing analysis",
    "Story membership",
    "Where it came from",
    "Publisher name basis",
  ]) {
    await expect(glance.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(
    glance.getByRole("link", { name: /Framing analysis/ }),
  ).toHaveAttribute("href", "#framing-details");
  await expect(
    glance.getByRole("link", { name: /Philippine relevance/ }),
  ).toHaveAttribute("href", "#relevance-details");
  await expect(page.getByText("Framing analysis: not run")).toBeVisible();
  await expect(page.getByText("Claims and evidence: not linked")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Read at publisher" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "At a glance", exact: true }),
  ).toBeVisible();
});

test("category index links to a filtered article feed", async ({ page }) => {
  await page.goto("/categories");
  await expect(
    page.getByRole("heading", { name: "Categories", level: 1 }),
  ).toBeVisible();
  const firstCategory = page.locator(".category-card").first();
  await expect(firstCategory).toBeVisible();
  await expect(firstCategory.locator(".meter-bar")).toBeVisible();
  const label = (await firstCategory.locator("strong").textContent())?.trim();
  await firstCategory.click();

  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    label ?? "",
  );
  await expect(page.getByLabel("Category")).toHaveValue(/.+/);
});

test("publisher index discloses attribution limits and links to a profile", async ({
  page,
}) => {
  await page.goto("/publishers");
  await expect(
    page.getByRole("heading", { name: "Publishers", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText("Provider-attributed names are not verified identities"),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Publishers" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Explore Iluminar" })
      .getByRole("link", {
        name: "Publishers",
      }),
  ).toBeVisible();

  const profileLink = page
    .locator(".publisher-list a[href^='/publishers/']")
    .first();
  if ((await page.locator(".publisher-list .meter-bar").count()) > 0) {
    await expect(
      page.locator(".publisher-list .meter-bar").first(),
    ).toBeVisible();
  }
  if ((await profileLink.count()) > 0) {
    await profileLink.click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByText("Provider-attributed names are not verified identities"),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Search stored records" }),
    ).toHaveAttribute("href", /^\/search\?q=/);
  } else {
    await expect(
      page.getByText("No publishers in the collected sample yet"),
    ).toBeVisible();
  }

  await page.goto("/publishers/no-such-observed-publisher");
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("search finds stored content, preserves filters, and explains empty results", async ({
  page,
}) => {
  await page.goto("/search");
  await expect(page.getByText("Search the collected sample")).toBeVisible();
  await expect(page.getByLabel("Category")).toBeVisible();
  await expect(page.getByLabel("Published from")).toBeVisible();
  await expect(page.getByLabel("Published to")).toBeVisible();

  await page
    .getByRole("searchbox", { name: "Search news" })
    .fill("Proclamation");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("heading", { name: "Articles" })).toBeVisible();
  await expect(page.locator(".news-card").first()).toBeVisible();
  await expect(page.locator("[aria-label='Active filters']")).toBeVisible();
  await expect(
    page
      .locator("[aria-label='Active filters']")
      .getByText("Query: Proclamation"),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Clear all" })).toBeVisible();

  const category = page.getByLabel("Category");
  const categoryValues = await category
    .locator("option")
    .evaluateAll((options) =>
      options
        .map((option) =>
          option instanceof HTMLOptionElement ? option.value : "",
        )
        .filter(Boolean),
    );
  if (categoryValues.length > 0) {
    await category.selectOption(categoryValues[0]);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/q=Proclamation/);
    await expect(page).toHaveURL(/category=/);
    await expect(
      page.locator("[aria-label='Active filters']").getByText(/Category:/),
    ).toBeVisible();
  }

  await page
    .getByRole("searchbox", { name: "Search news" })
    .fill("zzzz-no-such-term");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("No articles match")).toBeVisible();
});

test("reader pages do not overflow at mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const checkOverflow = async (path: string) => {
    const widths = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(widths.document, path).toBeLessThanOrEqual(widths.viewport);
  };

  for (const path of [
    "/",
    "/articles",
    "/stories",
    "/categories",
    "/publishers",
    "/methodology",
    "/register",
    "/search?q=delivery",
    "/landscape",
    "/coverage",
  ]) {
    await page.goto(path);
    if (path === "/articles") {
      await expect(page.locator(".news-card").first()).toBeVisible();
    }
    await checkOverflow(path);
  }

  await page.goto("/articles");
  await page.locator(".news-card h3 a").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await checkOverflow("article detail");

  await page.goto("/publishers");
  const publisherProfileHref = await page
    .locator(".publisher-list a[href^='/publishers/']")
    .first()
    .getAttribute("href");
  if (publisherProfileHref) {
    await page.goto(publisherProfileHref);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await checkOverflow("publisher profile");
  }

  await page.goto("/stories");
  await page.locator(".story-card a[href^='/stories/']").first().click();
  await expect(
    page.getByRole("heading", { name: "Coverage in this sample" }),
  ).toBeVisible();
  await checkOverflow("story detail");
});
