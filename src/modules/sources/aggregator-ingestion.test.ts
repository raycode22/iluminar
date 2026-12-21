import { describe, expect, it, vi } from "vitest";
import {
  parseAggregatorCatalog,
  tier1Label,
  tier2Label,
  type AggregatorCatalog,
} from "@/modules/sources/aggregator-catalog";
import {
  aggregatorAccept,
  aggregatorUserAgent,
  InMemoryConditionalRequestCache,
  ingestAggregatorCatalog,
  planAggregatorFeeds,
  type AggregatorFetch,
  type AggregatorFetchRequest,
  type AggregatorFetchResult,
  type AggregatorIngestionOptions,
  type PolicyGate,
} from "@/modules/sources/aggregator-ingestion";
import {
  googleNewsFeedFixtureXml,
  nativeFeedFixtureXml,
} from "@/modules/sources/aggregator-fixtures";

const headers = [
  "Tier",
  "Category",
  "Sub_Type",
  "Outlet_Name",
  "Primary_Website",
  "Secondary_Portal",
  "Recommended_Ingestion",
  "Native_Feed_or_API_URL",
  "Google_News_RSS_Bridge",
  "Feed_Status",
  "Site_Status_Dec2026",
  "Coverage_Focus",
  "Social_and_Notes",
  "Verification_Note",
  "Security_and_Ops_Flag",
];

function bridgeFor(domain: string): string {
  return `https://news.google.com/rss/search?q=site%3A${domain}&hl=en-PH&gl=PH&ceid=PH:en`;
}

type FeedSpec = {
  outlet: string;
  tier?: 1 | 2;
  native?: string | null;
  bridge?: string | null;
  primary?: string;
  category?: string;
  recommended?: string;
};

function makeCatalog(specs: FeedSpec[]): AggregatorCatalog {
  const rows = specs.map((spec) => {
    const tier = spec.tier === 2 ? 2 : 1;
    const primary = spec.primary ?? "https://example.com";
    const values: Record<string, string> = {
      Tier: tier === 2 ? tier2Label : tier1Label,
      Category: spec.category ?? "News",
      Sub_Type: "Online",
      Outlet_Name: spec.outlet,
      Primary_Website: primary,
      Secondary_Portal: "",
      Recommended_Ingestion:
        spec.recommended ??
        (tier === 2 ? "Google News RSS Bridge" : "Native RSS/XML"),
      Native_Feed_or_API_URL:
        spec.native === undefined
          ? tier === 2
            ? ""
            : "https://example.com/feed.xml"
          : (spec.native ?? ""),
      Google_News_RSS_Bridge:
        spec.bridge === undefined
          ? bridgeFor("example.com")
          : (spec.bridge ?? ""),
      Feed_Status: "",
      Site_Status_Dec2026: "",
      Coverage_Focus: "",
      Social_and_Notes: "",
      Verification_Note: "",
      Security_and_Ops_Flag: "",
    };
    return headers
      .map((header) => {
        const value = values[header] ?? "";
        return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
      })
      .join(",");
  });
  return parseAggregatorCatalog(`${headers.join(",")}\n${rows.join("\n")}\n`);
}

function success(
  body: string,
  extra: Partial<{
    status: number;
    contentType: string | null;
    etag: string | null;
    lastModified: string | null;
  }> = {},
): AggregatorFetchResult {
  return {
    ok: true,
    status: extra.status ?? 200,
    body,
    contentType: extra.contentType ?? "application/rss+xml",
    etag: extra.etag ?? null,
    lastModified: extra.lastModified ?? null,
  };
}

function failure(
  status: number | null,
  errorCode = "FEED_HTTP_ERROR",
): AggregatorFetchResult {
  return { ok: false, status, errorCode, message: errorCode };
}

function notModified(): AggregatorFetchResult {
  return success("", { status: 304, contentType: null });
}

function fakeFetch(
  handler: (
    request: AggregatorFetchRequest,
    call: number,
  ) => AggregatorFetchResult | Promise<AggregatorFetchResult>,
): { fetch: AggregatorFetch; requests: AggregatorFetchRequest[] } {
  const requests: AggregatorFetchRequest[] = [];
  const fetch: AggregatorFetch = async (request) => {
    requests.push(request);
    return handler(request, requests.length);
  };
  return { fetch, requests };
}

const fastOptions: AggregatorIngestionOptions = {
  sleep: async () => {},
  random: () => 0,
  respectRobots: false,
  maxRetries: 0,
};

const singleExampleCatalog = () => makeCatalog([{ outlet: "Example News" }]);

describe("ingestAggregatorCatalog", () => {
  it("ingests a native RSS feed with the documented headers", async () => {
    const { fetch, requests } = fakeFetch(() => success(nativeFeedFixtureXml));
    const result = await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].headers["user-agent"]).toBe(aggregatorUserAgent);
    expect(requests[0].headers.accept).toBe(aggregatorAccept);
    expect(result.summary).toMatchObject({
      feedsAttempted: 1,
      feedsSucceeded: 1,
      nativeSuccesses: 1,
      bridgeSuccesses: 0,
      itemsSeen: 2,
      newUniqueArticles: 2,
      duplicates: 0,
    });

    const typhoon = result.articles.find(
      (article) => article.title === "Typhoon Phanfone nears Luzon",
    );
    expect(typhoon).toMatchObject({
      outletName: "Example News",
      category: "News",
      ingestionSource: "native_rss",
      publishedUtc: "2025-12-15T10:30:00.000Z",
      publishedManila: "2025-12-15T18:30:00.000+08:00",
      link: "https://example.com/news/typhoon-phanfone",
      publisherHostname: "example.com",
    });
    expect(typhoon?.dedupHash).toMatch(/^[a-f0-9]{64}$/);
    expect(
      result.articles.find(
        (article) => article.title === "Inflation slows in November",
      ),
    ).toMatchObject({
      publishedUtc: "2025-12-15T17:05:00.000Z",
      publishedManila: "2025-12-16T01:05:00.000+08:00",
    });
  });

  const fallbackCases: {
    name: string;
    response: () => AggregatorFetchResult;
    reason: string;
  }[] = [
    { name: "HTTP 403", response: () => failure(403), reason: "http_403" },
    { name: "HTTP 429", response: () => failure(429), reason: "http_429" },
    { name: "HTTP 503", response: () => failure(503), reason: "http_5xx" },
    {
      name: "a timeout",
      response: () => failure(null, "FEED_TIMEOUT"),
      reason: "timeout",
    },
    {
      name: "an aborted timeout",
      response: () => ({
        ok: false,
        status: null,
        errorCode: "FEED_FETCH_FAILED",
        message: "The operation was aborted due to timeout",
      }),
      reason: "timeout",
    },
    {
      name: "an HTML response",
      response: () =>
        success("<html><body>blocked</body></html>", {
          contentType: "text/html",
        }),
      reason: "non_xml_response",
    },
  ];

  it.each(fallbackCases)(
    "falls back to the Google News bridge on $name",
    async ({ response, reason }) => {
      const { fetch } = fakeFetch((request) =>
        request.url.includes("news.google.com")
          ? success(googleNewsFeedFixtureXml)
          : response(),
      );
      const result = await ingestAggregatorCatalog(singleExampleCatalog(), {
        ...fastOptions,
        fetch,
      });
      expect(result.summary.bridgeFallbacks[reason]).toBe(1);
      expect(result.summary.bridgeSuccesses).toBe(1);
      expect(result.summary.nativeSuccesses).toBe(0);
      expect(result.articles).toHaveLength(2);
    },
  );

  it("does not fall back on an unlisted native failure", async () => {
    const { fetch } = fakeFetch(() => failure(404));
    const result = await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
    });
    expect(result.summary.bridgeFallbacks).toEqual({});
    expect(result.summary.failedEndpoints[0].reason).toContain("404");
  });

  it("routes Tier 2 entries directly to the bridge", async () => {
    const catalog = makeCatalog([{ outlet: "Bridge News", tier: 2 }]);
    const { fetch, requests } = fakeFetch(() =>
      success(googleNewsFeedFixtureXml),
    );
    const result = await ingestAggregatorCatalog(catalog, {
      ...fastOptions,
      fetch,
    });
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain("news.google.com");
    expect(result.summary.bridgeSuccesses).toBe(1);
    expect(
      result.articles.every((a) => a.ingestionSource === "google_news_bridge"),
    ).toBe(true);
  });

  it("deduplicates within a run and prefers native_rss over the bridge", async () => {
    const catalog = makeCatalog([
      { outlet: "Bridge News", tier: 2 },
      { outlet: "Example News" },
    ]);
    const { fetch } = fakeFetch((request) =>
      request.url.includes("news.google.com")
        ? success(googleNewsFeedFixtureXml)
        : success(nativeFeedFixtureXml),
    );
    const result = await ingestAggregatorCatalog(catalog, {
      ...fastOptions,
      fetch,
    });
    expect(result.summary.newUniqueArticles).toBe(3);
    expect(result.summary.duplicates).toBe(1);
    const duplicate = result.articles.find(
      (article) => article.title === "Typhoon Phanfone nears Luzon",
    );
    expect(duplicate?.ingestionSource).toBe("native_rss");
  });

  it("caps concurrent feed work at three", async () => {
    const catalog = makeCatalog(
      Array.from({ length: 6 }, (_, index) => ({
        outlet: `Bridge ${index}`,
        tier: 2 as const,
        bridge: bridgeFor(`bridge${index}.example`),
        primary: `https://bridge${index}.example`,
      })),
    );
    let active = 0;
    let maximum = 0;
    const pending: (() => void)[] = [];
    const fetch: AggregatorFetch = async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise<void>((resolve) => pending.push(resolve));
      active -= 1;
      return success(googleNewsFeedFixtureXml);
    };
    const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    const run = ingestAggregatorCatalog(catalog, { ...fastOptions, fetch });
    await flush();
    expect(maximum).toBe(3);
    while (pending.length > 0) {
      for (const resolve of pending.splice(0)) resolve();
      await flush();
    }
    await run;
    expect(maximum).toBe(3);
  });

  it("backs off exponentially on 503 with bounded retries", async () => {
    vi.useFakeTimers();
    try {
      let nativeCalls = 0;
      const { fetch } = fakeFetch((request) => {
        if (request.url.includes("news.google.com")) {
          return success(googleNewsFeedFixtureXml);
        }
        nativeCalls += 1;
        return failure(503);
      });
      const run = ingestAggregatorCatalog(singleExampleCatalog(), {
        ...fastOptions,
        fetch,
        maxRetries: 2,
        sleep: (milliseconds) =>
          new Promise((resolve) => setTimeout(resolve, milliseconds)),
      });
      await vi.runAllTimersAsync();
      const result = await run;
      expect(nativeCalls).toBe(3);
      expect(result.summary.bridgeFallbacks.http_5xx).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends conditional headers and counts 304 separately", async () => {
    const cache = new InMemoryConditionalRequestCache();
    const { fetch, requests } = fakeFetch((_request, call) =>
      call === 1
        ? success(nativeFeedFixtureXml, {
            etag: '"v1"',
            lastModified: "Mon, 15 Dec 2025 10:30:00 GMT",
          })
        : notModified(),
    );
    const first = await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
      conditionalCache: cache,
    });
    expect(first.summary.feedsSucceeded).toBe(1);

    const second = await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
      conditionalCache: cache,
    });
    expect(second.summary.notModified).toBe(1);
    expect(second.summary.feedsSucceeded).toBe(0);
    expect(second.articles).toHaveLength(0);
    expect(requests[1].headers["if-none-match"]).toBe('"v1"');
    expect(requests[1].headers["if-modified-since"]).toBe(
      "Mon, 15 Dec 2025 10:30:00 GMT",
    );
  });

  it("runs in observation mode without an authorized endpoint", async () => {
    const { fetch } = fakeFetch(() => success(nativeFeedFixtureXml));
    const result = await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
    });
    expect(result.summary.authorizedArticles).toBe(0);
    expect(result.summary.persistedArticles).toBe(0);
    expect(result.summary.observationArticles).toBe(2);
    expect(result.summary.observationReasons).toEqual({
      no_authorized_endpoint: 2,
    });
  });

  it("persists only through an authorized gate decision", async () => {
    const { fetch } = fakeFetch(() => success(nativeFeedFixtureXml));
    const gate = vi.fn<PolicyGate>(async () => ({
      authorized: true as const,
      endpointId: "endpoint-1",
    }));
    const persist = vi.fn(async ({ articles }) => articles.length);
    const result = await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
      policyGate: gate,
      persist,
    });
    expect(gate).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith(
      expect.objectContaining({ endpointId: "endpoint-1" }),
    );
    expect(result.summary.persistedArticles).toBe(2);
    expect(result.summary.observationArticles).toBe(0);
  });

  it("honors an explicit existing endpoint id without re-running the gate", async () => {
    const { fetch } = fakeFetch(() => success(nativeFeedFixtureXml));
    const gate = vi.fn<PolicyGate>(async () => {
      throw new Error("gate should not run");
    });
    const persist = vi.fn(async () => 2);
    await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
      endpointId: "explicit-endpoint",
      policyGate: gate,
      persist,
    });
    expect(gate).not.toHaveBeenCalled();
    expect(persist).toHaveBeenCalledWith(
      expect.objectContaining({ endpointId: "explicit-endpoint" }),
    );
  });

  it("respects robots.txt and does not fall back when disallowed", async () => {
    const { fetch, requests } = fakeFetch((request) =>
      request.url.endsWith("/robots.txt")
        ? success("User-agent: *\nDisallow: /", { contentType: "text/plain" })
        : success(nativeFeedFixtureXml),
    );
    const result = await ingestAggregatorCatalog(singleExampleCatalog(), {
      ...fastOptions,
      fetch,
      respectRobots: true,
    });
    expect(requests.map((request) => request.url)).toEqual([
      "https://example.com/robots.txt",
    ]);
    expect(result.summary.bridgeFallbacks).toEqual({});
    expect(result.summary.failedEndpoints[0].reason).toContain(
      "robots_disallowed",
    );
  });

  it("reports run-summary counts across mixed outcomes", async () => {
    const catalog = makeCatalog([
      {
        outlet: "Example News",
        native: "https://ok.example/feed",
        bridge: bridgeFor("ok.example"),
      },
      {
        outlet: "Example News",
        native: "https://fallback.example/feed",
        bridge: bridgeFor("fallback.example"),
      },
      {
        outlet: "Bridge Fail",
        tier: 2,
        bridge: bridgeFor("fail.example"),
      },
      {
        outlet: "Native 304",
        native: "https://notmod.example/feed",
        bridge: bridgeFor("notmod.example"),
      },
    ]);
    const { fetch } = fakeFetch((request) => {
      if (request.url === "https://ok.example/feed") {
        return success(nativeFeedFixtureXml);
      }
      if (request.url === "https://fallback.example/feed") return failure(500);
      if (request.url === bridgeFor("fallback.example")) {
        return success(googleNewsFeedFixtureXml);
      }
      if (request.url === bridgeFor("fail.example")) return failure(404);
      if (request.url === "https://notmod.example/feed") return notModified();
      throw new Error(`Unexpected request: ${request.url}`);
    });
    const result = await ingestAggregatorCatalog(catalog, {
      ...fastOptions,
      fetch,
    });
    expect(result.summary).toMatchObject({
      feedsAttempted: 4,
      feedsSucceeded: 2,
      nativeSuccesses: 1,
      bridgeSuccesses: 1,
      bridgeFallbacks: { http_5xx: 1 },
      notModified: 1,
      itemsSeen: 4,
      newUniqueArticles: 3,
      duplicates: 1,
    });
    expect(result.summary.failedEndpoints).toHaveLength(1);
  });
});

describe("planAggregatorFeeds", () => {
  it("applies limit, outlet, and tier filters", () => {
    const catalog = makeCatalog([
      { outlet: "Native One" },
      { outlet: "Bridge One", tier: 2 },
      { outlet: "Bridge Two", tier: 2 },
      {
        outlet: "JSON Only",
        native: "https://json.example/api",
        recommended: "JSON API",
      },
    ]);
    const plan = planAggregatorFeeds(catalog, {
      limit: 2,
      outlets: ["bridge"],
      tier: 2,
    });
    expect(plan.planned.map((feed) => feed.entry.outletName)).toEqual([
      "Bridge One",
      "Bridge Two",
    ]);
  });
});
