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

export const newsApiOrgAdapter: ProviderAdapter = {
  key: "newsapi_org",
  displayName: "NewsAPI.org",
  docsUrl: "https://newsapi.org/docs",
  freeTierNotes: [
    "Developer plan: 100 requests per day.",
    "Articles are delayed by 24 hours.",
    "Development and testing only; production use requires a plan that permits it.",
    "Filipino-language filtering is not assumed to be supported.",
  ],
  productionEligible: false,
  defaultPageSize: 50,
  collectionDelayHours: 24,
  maxPageSize: 100,
  buildRequest(query: ProviderQuery, credentials) {
    if (!query.publisherDomains?.length) {
      throw new Error(
        "NewsAPI.org collection requires curated publisher domains",
      );
    }
    const url = new URL("https://newsapi.org/v2/everything");
    url.searchParams.set("domains", query.publisherDomains.join(","));
    url.searchParams.set("from", query.from.toISOString());
    url.searchParams.set("to", query.to.toISOString());
    url.searchParams.set("sortBy", "publishedAt");
    url.searchParams.set(
      "pageSize",
      String(Math.min(query.pageSize ?? 50, 100)),
    );
    url.searchParams.set("page", query.page ?? "1");
    if (query.language) url.searchParams.set("language", query.language);
    return { url, headers: { "x-api-key": credentials.apiKey } };
  },
  parseResponse(payload: unknown, query: ProviderQuery): ProviderPage {
    assertProviderPayloadSuccess("newsapi_org", payload);
    const root =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const articles = arrayFrom(payload, ["articles"])
      .map((value) =>
        normalizeProviderArticle({
          providerKey: "newsapi_org",
          providerArticleId: (value as Record<string, unknown>)?.url,
          title: (value as Record<string, unknown>)?.title,
          url: (value as Record<string, unknown>)?.url,
          publisherName: (
            (value as Record<string, unknown>)?.source as
              Record<string, unknown> | undefined
          )?.name,
          author: (value as Record<string, unknown>)?.author,
          description: (value as Record<string, unknown>)?.description,
          publishedAt: (value as Record<string, unknown>)?.publishedAt,
          imageUrl: (value as Record<string, unknown>)?.urlToImage,
          raw: value,
        }),
      )
      .filter((article) => article !== null);
    const total = Number(root.totalResults ?? 0);
    const page = Number(query.page ?? "1");
    const pageSize = Math.min(query.pageSize ?? 50, 100);
    return {
      articles,
      nextPage: page * pageSize < total ? String(page + 1) : null,
      quota: { rateLimited: false },
      totalResults: Number.isFinite(total) ? total : undefined,
    };
  },
  parseQuotaHeaders: parseGenericQuota,
};
