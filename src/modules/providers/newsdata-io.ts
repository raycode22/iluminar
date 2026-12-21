import type {
  ProviderAdapter,
  ProviderPage,
  ProviderQuery,
} from "@/modules/providers/types";
import {
  arrayFrom,
  assertProviderPayloadSuccess,
  normalizeProviderArticle,
} from "@/modules/providers/normalize";
import { parseGenericQuota } from "@/modules/providers/quota";

export const newsDataIoAdapter: ProviderAdapter = {
  key: "newsdata_io",
  displayName: "NewsData.io",
  docsUrl: "https://newsdata.io/documentation",
  freeTierNotes: [
    "Free tier: 200 credits per day, 30 credits per 15 minutes.",
    "At most 10 articles per request.",
    "12-hour delay on the free tier.",
  ],
  productionEligible: false,
  defaultPageSize: 10,
  collectionDelayHours: 12,
  maxPageSize: 10,
  buildRequest(query: ProviderQuery, credentials) {
    const url = new URL("https://newsdata.io/api/2/news");
    url.searchParams.set("country", "ph");
    url.searchParams.set("from_date", query.from.toISOString().slice(0, 10));
    url.searchParams.set("to_date", query.to.toISOString().slice(0, 10));
    if (query.category) url.searchParams.set("category", query.category);
    if (query.language) url.searchParams.set("language", query.language);
    if (query.titleSearch) url.searchParams.set("q", query.titleSearch);
    if (query.page) url.searchParams.set("page", query.page);
    return { url, headers: { "X-ACCESS-KEY": credentials.apiKey } };
  },
  parseResponse(payload: unknown): ProviderPage {
    assertProviderPayloadSuccess("newsdata_io", payload);
    const root =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const articles = arrayFrom(payload, ["results"])
      .map((value) => {
        const entry = value as Record<string, unknown>;
        return normalizeProviderArticle({
          providerKey: "newsdata_io",
          providerArticleId: entry.article_id ?? entry.link,
          title: entry.title,
          url: entry.link ?? entry.url,
          publisherName: entry.source_name ?? entry.source_id,
          publisherUrl: entry.source_url,
          author: entry.creator,
          description: entry.description ?? entry.content,
          publishedAt: entry.pubDate ?? entry.pubDateTZ,
          providerTimestamp: entry.pubDateTZ,
          imageUrl: entry.image_url,
          language: entry.language,
          category: entry.category,
          raw: entry,
        });
      })
      .filter((article) => article !== null);
    const next = root.nextPage;
    return {
      articles,
      nextPage: typeof next === "string" && next ? next : null,
      quota: { rateLimited: false },
      totalResults: Number(root.totalResults) || undefined,
    };
  },
  parseQuotaHeaders(headers: Headers) {
    const quota = parseGenericQuota(headers);
    const credits =
      headers.get("x-credits-remaining") ?? headers.get("x-credits-used");
    const creditsValue = credits !== null ? Number(credits) : undefined;
    return {
      ...quota,
      creditsUsed:
        headers.get("x-credits-used") !== null
          ? Number(headers.get("x-credits-used"))
          : undefined,
      remaining:
        quota.remaining ??
        (headers.get("x-credits-remaining") !== null
          ? creditsValue
          : undefined),
    };
  },
};
