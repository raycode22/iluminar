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

export const freeNewsApiIoAdapter: ProviderAdapter = {
  key: "freenewsapi_io",
  displayName: "FreeNewsAPI.io",
  docsUrl: "https://freenewsapi.io/docs/",
  freeTierNotes: [
    "Country, language, topic, publisher, author, date, and in_title filters.",
    "Removed q, in_subtitle, and in_body parameters are not used.",
    "Returned publishers are not assumed to be Philippine-owned or based in the Philippines.",
  ],
  productionEligible: false,
  defaultPageSize: 20,
  collectionDelayHours: 0,
  maxPageSize: 100,
  buildRequest(query: ProviderQuery, credentials) {
    const url = new URL("https://api.freenewsapi.io/v1/news");
    url.searchParams.set("country", "ph");
    url.searchParams.set("from", query.from.toISOString());
    url.searchParams.set("to", query.to.toISOString());
    if (query.language) url.searchParams.set("language", query.language);
    if (query.category) url.searchParams.set("topic", query.category);
    if (query.titleSearch) url.searchParams.set("in_title", query.titleSearch);
    if (query.publisherDomains?.length) {
      url.searchParams.set("publisher", query.publisherDomains.join(","));
    }
    if (query.page) {
      // The provider distinguishes offset pagination from opaque cursors and
      // rejects sending both forms at once.
      if (/^\d+$/.test(query.page)) url.searchParams.set("offset", query.page);
      else url.searchParams.set("cursor", query.page);
    }
    if (query.pageSize) {
      url.searchParams.set(
        "limit",
        String(Math.min(query.pageSize, this.maxPageSize)),
      );
    }
    return { url, headers: { "x-api-key": credentials.apiKey } };
  },
  parseResponse(payload: unknown): ProviderPage {
    assertProviderPayloadSuccess("freenewsapi_io", payload);
    const root =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const rejected: NonNullable<ProviderPage["rejected"]> = [];
    const articles = arrayFrom(payload, ["data", "articles", "results"])
      .map((value) => {
        const entry = value as Record<string, unknown>;
        const normalized = normalizeProviderArticle({
          providerKey: "freenewsapi_io",
          providerArticleId:
            entry.id ?? entry.article_id ?? entry.uuid ?? entry.url,
          title: entry.title ?? entry.headline,
          url: entry.url ?? entry.link,
          publisherName: entry.publisher ?? entry.source ?? entry.source_name,
          publisherUrl: entry.source_url ?? entry.publisher_url,
          author: entry.author ?? entry.creator,
          description: entry.description ?? entry.summary ?? entry.snippet,
          publishedAt: entry.published_at ?? entry.publishedAt ?? entry.date,
          providerTimestamp: entry.created_at,
          imageUrl: entry.image ?? entry.image_url ?? entry.thumbnail,
          language: entry.language,
          category: entry.category ?? entry.topic,
          raw: entry,
        });
        if (!normalized) {
          rejected.push({
            providerArticleId: String(
              entry.uuid ?? entry.id ?? entry.article_id ?? "unknown",
            ),
            reason:
              entry.url || entry.link
                ? "invalid_article_fields"
                : "provider_response_missing_article_url",
            raw: entry,
          });
        }
        return normalized;
      })
      .filter((article) => article !== null);
    const meta =
      root.meta && typeof root.meta === "object"
        ? (root.meta as Record<string, unknown>)
        : {};
    const next =
      meta.next_cursor ?? meta.next_offset ?? root.next_page ?? root.nextPage;
    return {
      articles,
      rejected,
      nextPage:
        typeof next === "string" || typeof next === "number"
          ? String(next)
          : null,
      quota: { rateLimited: false },
      totalResults: Number(root.total ?? root.total_results) || undefined,
    };
  },
  parseQuotaHeaders: parseGenericQuota,
  async resolveRejectedEntry(entry, context) {
    const url = new URL("https://api.freenewsapi.io/v1/details");
    url.searchParams.set("uuid", entry.providerArticleId);
    const response = await context.fetchImpl(url, {
      headers: { "x-api-key": context.credentials.apiKey },
      signal: context.signal,
    });
    if (response.status < 200 || response.status >= 300) return null;
    const payload = JSON.parse(response.body) as unknown;
    const root =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const data =
      root.data && typeof root.data === "object"
        ? (root.data as Record<string, unknown>)
        : root;
    // Deliberately ignore `body`: only permitted metadata is retained.
    return normalizeProviderArticle({
      providerKey: "freenewsapi_io",
      providerArticleId: data.uuid ?? entry.providerArticleId,
      title: data.title,
      url: data.original_url ?? data.url,
      publisherName: data.publisher,
      publisherUrl: data.original_url,
      author: Array.isArray(data.authors) ? data.authors[0] : data.authors,
      description: data.incipit,
      publishedAt: data.published_at,
      imageUrl: data.thumbnail,
      language: Array.isArray(data.languages)
        ? data.languages[0]
        : data.languages,
      category: Array.isArray(data.topics) ? data.topics[0] : data.topics,
      raw: {
        uuid: data.uuid,
        publisher: data.publisher,
        topics: data.topics,
        countries: data.countries,
        languages: data.languages,
        published_at: data.published_at,
        original_url: data.original_url,
        has_body: typeof data.body === "string" && data.body.length > 0,
      },
    });
  },
};
