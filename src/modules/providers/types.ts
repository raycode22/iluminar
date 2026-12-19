export const providerKeys = [
  "newsapi_org",
  "freenewsapi_io",
  "newsdata_io",
] as const;

export type ProviderKey = (typeof providerKeys)[number];

export type ProviderEligibility = "development_only" | "production_eligible";

export type ProviderArticle = {
  providerKey: ProviderKey;
  providerArticleId: string;
  title: string;
  url: string;
  publisherName: string;
  publisherDomain: string | null;
  author?: string;
  description?: string;
  publishedAt?: string;
  providerTimestamp?: string;
  imageUrl?: string;
  language?: string;
  category?: string;
  raw: Record<string, unknown>;
};

export type ProviderQuery = {
  from: Date;
  to: Date;
  page?: string;
  pageSize?: number;
  publisherDomains?: string[];
  language?: string;
  category?: string;
  titleSearch?: string;
};

export type ProviderQuota = {
  dailyUsed?: number;
  monthlyUsed?: number;
  creditsUsed?: number;
  remaining?: number;
  limit?: number;
  resetAt?: Date | null;
  rateLimited: boolean;
  retryAfterSeconds?: number;
};

export type ProviderPage = {
  articles: ProviderArticle[];
  rejected?: ProviderRejectedEntry[];
  nextPage: string | null;
  quota: ProviderQuota;
  totalResults?: number;
};

export type ProviderRequest = {
  url: URL;
  headers: Record<string, string>;
};

export type ProviderCredentials = {
  apiKey: string;
};

export type ProviderRejectedEntry = {
  providerArticleId: string;
  reason: string;
  raw: Record<string, unknown>;
};

export type ProviderAdapter = {
  key: ProviderKey;
  displayName: string;
  docsUrl: string;
  freeTierNotes: string[];
  /** Whether the configured plan may be used in production. */
  productionEligible: boolean;
  defaultPageSize: number;
  maxPageSize: number;
  /** Provider-side publication delay on the configured plan. */
  collectionDelayHours: number;
  buildRequest(
    query: ProviderQuery,
    credentials: ProviderCredentials,
  ): ProviderRequest;
  parseResponse(payload: unknown, query: ProviderQuery): ProviderPage;
  parseQuotaHeaders(headers: Headers): ProviderQuota;
  /** Optional bounded lookup for entries that the list endpoint cannot attribute. */
  resolveRejectedEntry?: (
    entry: ProviderRejectedEntry,
    context: {
      credentials: ProviderCredentials;
      fetchImpl: import("@/modules/providers/provider-fetch").ProviderFetch;
      signal: AbortSignal;
    },
  ) => Promise<ProviderArticle | null>;
};
