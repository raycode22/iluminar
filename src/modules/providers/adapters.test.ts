import { describe, expect, it, vi } from "vitest";
import { newsApiOrgAdapter } from "@/modules/providers/newsapi-org";
import { freeNewsApiIoAdapter } from "@/modules/providers/freenewsapi-io";
import { newsDataIoAdapter } from "@/modules/providers/newsdata-io";
import type { ProviderFetch } from "@/modules/providers/provider-fetch";

const query = {
  from: new Date("2026-12-18T00:00:00.000Z"),
  to: new Date("2026-12-19T00:00:00.000Z"),
  pageSize: 10,
};

describe("external news provider adapters", () => {
  it("builds a domain-scoped NewsAPI.org request with a header credential", () => {
    expect(() =>
      newsApiOrgAdapter.buildRequest(query, { apiKey: "test-key" }),
    ).toThrow("curated publisher domains");
    const request = newsApiOrgAdapter.buildRequest(
      { ...query, publisherDomains: ["rappler.com", "mindanews.com"] },
      { apiKey: "test-key" },
    );
    expect(request.url.origin).toBe("https://newsapi.org");
    expect(request.url.pathname).toBe("/v2/everything");
    expect(request.url.searchParams.get("domains")).toBe(
      "rappler.com,mindanews.com",
    );
    expect(request.url.searchParams.has("apiKey")).toBe(false);
    expect(request.headers).toEqual({ "x-api-key": "test-key" });
  });

  it("parses NewsAPI.org articles and pagination", () => {
    const page = newsApiOrgAdapter.parseResponse(
      {
        status: "ok",
        totalResults: 25,
        articles: [
          {
            source: { id: null, name: "Example PH News" },
            author: "A. Writer",
            title: "Senate hearing in Manila",
            description: "A summary",
            url: "https://example.ph/story",
            urlToImage: "https://example.ph/image.jpg",
            publishedAt: "2026-12-18T08:00:00Z",
          },
          { title: "Missing URL is skipped" },
        ],
      },
      { ...query, page: "1" },
    );
    expect(page.articles).toHaveLength(1);
    expect(page.articles[0]).toMatchObject({
      providerKey: "newsapi_org",
      publisherName: "Example PH News",
      publisherDomain: "example.ph",
      url: "https://example.ph/story",
    });
    expect(page.nextPage).toBe("2");
  });

  it("uses FreeNewsAPI.io documented parameters and header", () => {
    const request = freeNewsApiIoAdapter.buildRequest(
      { ...query, language: "en", titleSearch: "typhoon" },
      { apiKey: "free-key" },
    );
    expect(request.url.origin).toBe("https://api.freenewsapi.io");
    expect(request.url.pathname).toBe("/v1/news");
    expect(request.url.searchParams.get("country")).toBe("ph");
    expect(request.url.searchParams.get("in_title")).toBe("typhoon");
    expect(request.url.searchParams.has("q")).toBe(false);
    expect(request.url.searchParams.has("in_subtitle")).toBe(false);
    expect(request.url.searchParams.has("in_body")).toBe(false);
    expect(request.headers).toEqual({ "x-api-key": "free-key" });
    const page = freeNewsApiIoAdapter.parseResponse(
      {
        data: [
          {
            id: "free-1",
            title: "Davao council session",
            url: "https://news.example/davao",
            publisher: "Example News",
            source_url: "https://news.example",
            published_at: "2026-12-18T09:00:00Z",
          },
        ],
        next_page: "cursor-2",
      },
      query,
    );
    expect(page.articles[0]).toMatchObject({
      providerKey: "freenewsapi_io",
      providerArticleId: "free-1",
      publisherDomain: "news.example",
    });
    expect(page.nextPage).toBe("cursor-2");
  });

  it("sends the NewsData.io key as a header and parses results", () => {
    const request = newsDataIoAdapter.buildRequest(
      { ...query, category: "politics", language: "en" },
      { apiKey: "data-key" },
    );
    expect(request.url.origin).toBe("https://newsdata.io");
    expect(request.url.pathname).toBe("/api/2/news");
    expect(request.url.searchParams.get("country")).toBe("ph");
    expect(request.url.searchParams.get("apikey")).toBeNull();
    expect(request.headers).toEqual({ "X-ACCESS-KEY": "data-key" });
    const page = newsDataIoAdapter.parseResponse(
      {
        status: "success",
        totalResults: 40,
        nextPage: "next-token",
        results: [
          {
            article_id: "nd-1",
            title: "Cebu court ruling",
            link: "https://cebu.example/ruling",
            source_name: "Cebu Example",
            source_url: "https://cebu.example",
            pubDate: "2026-12-18T10:00:00Z",
            language: "en",
            category: ["politics"],
          },
        ],
      },
      query,
    );
    expect(page.articles[0]).toMatchObject({
      providerKey: "newsdata_io",
      providerArticleId: "nd-1",
      publisherName: "Cebu Example",
    });
    expect(page.nextPage).toBe("next-token");
  });

  it("resolves a FreeNewsAPI.io URL from details without retaining the article body", async () => {
    const fetchImpl = vi.fn<ProviderFetch>(async () => ({
      status: 200,
      headers: new Headers(),
      body: JSON.stringify({
        data: {
          uuid: "entry-1",
          title: "Cebu community report",
          original_url: "https://cebu.example/report",
          publisher: "Cebu Example",
          authors: ["A. Writer"],
          incipit: "A short incipit.",
          published_at: "2026-12-18T09:00:00.000Z",
          languages: ["en"],
          topics: ["news"],
          body: "FULL COPYRIGHTED ARTICLE BODY",
        },
      }),
    }));
    const article = await freeNewsApiIoAdapter.resolveRejectedEntry?.(
      { providerArticleId: "entry-1", reason: "missing_url", raw: {} },
      {
        credentials: { apiKey: "test-key" },
        fetchImpl,
        signal: AbortSignal.timeout(1000),
      },
    );
    expect(article).toMatchObject({
      url: "https://cebu.example/report",
      publisherName: "Cebu Example",
      description: "A short incipit.",
      author: "A. Writer",
    });
    expect(JSON.stringify(article?.raw)).not.toContain("FULL COPYRIGHTED");
    expect(fetchImpl.mock.calls[0]?.[0].toString()).toContain(
      "/v1/details?uuid=entry-1",
    );
  });

  it("maps provider error envelopes to typed failures instead of empty success pages", () => {
    const errorCode = (operation: () => unknown): string | undefined => {
      try {
        operation();
        return undefined;
      } catch (error) {
        return (error as { code?: string }).code;
      }
    };
    expect(
      errorCode(() =>
        newsApiOrgAdapter.parseResponse(
          {
            status: "error",
            code: "rateLimited",
            message: "Too many requests",
          },
          query,
        ),
      ),
    ).toBe("RATE_LIMITED");
    expect(
      errorCode(() =>
        newsApiOrgAdapter.parseResponse(
          {
            status: "error",
            code: "apiKeyInvalid",
            message: "Your API key is invalid",
          },
          query,
        ),
      ),
    ).toBe("AUTHENTICATION_FAILED");
    expect(
      errorCode(() =>
        newsDataIoAdapter.parseResponse(
          {
            status: "error",
            results: { message: "Invalid parameter", code: "InvalidParameter" },
          },
          query,
        ),
      ),
    ).toBe("INVALID_PROVIDER_RESPONSE");
    expect(
      errorCode(() =>
        freeNewsApiIoAdapter.parseResponse(
          {
            status: "error",
            message: "quota exceeded",
          },
          query,
        ),
      ),
    ).toBe("RATE_LIMITED");
  });

  it("clamps the FreeNewsAPI.io page size to the adapter maximum", () => {
    const request = freeNewsApiIoAdapter.buildRequest(
      { ...query, pageSize: 500 },
      { apiKey: "free-key" },
    );
    expect(request.url.searchParams.get("limit")).toBe("100");
  });

  it("reads quota values from response headers", () => {
    const headers = new Headers({
      "x-ratelimit-limit": "100",
      "x-ratelimit-remaining": "42",
      "x-ratelimit-reset": "60",
    });
    expect(newsApiOrgAdapter.parseQuotaHeaders(headers)).toMatchObject({
      limit: 100,
      remaining: 42,
      dailyUsed: 58,
      rateLimited: false,
    });
    expect(
      newsDataIoAdapter.parseQuotaHeaders(
        new Headers({ "x-credits-remaining": "7" }),
      ).remaining,
    ).toBe(7);
    const retryAt = new Date(Date.now() + 60_000).toUTCString();
    expect(
      newsApiOrgAdapter.parseQuotaHeaders(
        new Headers({ "retry-after": retryAt }),
      ).retryAfterSeconds,
    ).toBeGreaterThan(0);
  });
});
