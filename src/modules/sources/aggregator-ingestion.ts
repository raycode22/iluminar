import { createHash } from "node:crypto";
import { safeFetchFeed } from "@/modules/ingestion/safe-fetch";
import {
  inspectRssOrAtom,
  parseRssOrAtomWithDiagnostics,
  type RssItem,
} from "@/modules/ingestion/rss";
import { evaluateRobotsTxt } from "@/modules/ingestion/robots";
import {
  googleNewsIngestion,
  nativeRssIngestion,
  tier1Label,
  tier2Label,
  type AggregatorCatalog,
  type AggregatorCatalogEntry,
} from "@/modules/sources/aggregator-catalog";

/**
 * Browser-like but descriptive, with no contact address. Documented here and
 * asserted by the tests: every aggregator request sends exactly this value.
 */
export const aggregatorUserAgent =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) IluminarAggregator/1.0 Safari/537.36";

export const aggregatorAccept =
  "application/rss+xml, application/xml, text/xml";
export const aggregatorTimeoutMs = 10_000;
export const aggregatorConcurrency = 3;
export const googleNewsMinimumDelayMs = 1_000;
export const googleNewsMaximumDelayMs = 2_000;
export const defaultMaximumRetries = 2;
export const retryBaseDelayMs = 500;
export const maximumRobotsCrawlDelayMs = 15_000;

export type IngestionSource = "native_rss" | "google_news_bridge";

export type AggregatorFetchRequest = {
  url: string;
  headers: Record<string, string>;
  timeoutMs: number;
};

export type AggregatorFetchResult =
  | {
      ok: true;
      status: number;
      body: string;
      contentType: string | null;
      etag: string | null;
      lastModified: string | null;
    }
  | {
      ok: false;
      status: number | null;
      errorCode: string;
      message: string;
    };

export type AggregatorFetch = (
  request: AggregatorFetchRequest,
) => Promise<AggregatorFetchResult>;

export type AggregatorSleep = (milliseconds: number) => Promise<void>;

export type ConditionalRequestEntry = {
  etag: string | null;
  lastModified: string | null;
};

export type ConditionalRequestCache = {
  get(url: string): ConditionalRequestEntry | undefined;
  set(url: string, entry: ConditionalRequestEntry): void;
};

/** Per-process memory only; it is intentionally not shared or persisted. */
export class InMemoryConditionalRequestCache implements ConditionalRequestCache {
  private readonly entries = new Map<string, ConditionalRequestEntry>();

  get(url: string): ConditionalRequestEntry | undefined {
    return this.entries.get(url);
  }

  set(url: string, entry: ConditionalRequestEntry): void {
    this.entries.set(url, entry);
  }
}

export type PolicyGateInput = {
  outletName: string;
  hostnames: string[];
  explicitEndpointId?: string;
};

export type PolicyGateDecision =
  | { authorized: true; endpointId: string }
  | { authorized: false; reason: "no_authorized_endpoint" };

export type PolicyGate = (
  input: PolicyGateInput,
) => Promise<PolicyGateDecision>;

export const observationOnlyPolicyGate: PolicyGate = async () => ({
  authorized: false,
  reason: "no_authorized_endpoint",
});

export type AggregatorPersist = (input: {
  endpointId: string;
  articles: NormalizedAggregatorArticle[];
}) => Promise<number>;

export type GoogleNewsLinkResolver = (link: string) => Promise<string>;

export type NormalizedAggregatorArticle = {
  outletName: string;
  category: string;
  title: string;
  publishedUtc: string | null;
  publishedManila: string | null;
  link: string;
  ingestionSource: IngestionSource;
  dedupHash: string;
  publisherHostname: string;
  sourceName: string | null;
  feedUrl: string;
  guid: string | null;
  author: string | null;
  language: string | null;
  permittedExcerpt: string | null;
  imageUrl: string | null;
};

export type AggregatorEndpointFailure = {
  outletName: string;
  url: string | null;
  reason: string;
};

export type AggregatorFeedOutcome = {
  outletName: string;
  kind: IngestionSource;
  feedUrl: string;
  status: "succeeded" | "not_modified" | "failed";
  itemsSeen: number;
  rejectedEntries: number;
  /** Parsed items, kept for in-run normalization and de-duplication. */
  items: RssItem[];
  fallbackReason?: string;
  failureReason?: string;
};

export type AggregatorRunSummary = {
  feedsAttempted: number;
  feedsSucceeded: number;
  nativeSuccesses: number;
  bridgeSuccesses: number;
  bridgeFallbacks: Record<string, number>;
  failedEndpoints: AggregatorEndpointFailure[];
  itemsSeen: number;
  newUniqueArticles: number;
  duplicates: number;
  notModified: number;
  authorizedArticles: number;
  persistedArticles: number;
  observationArticles: number;
  observationReasons: Record<string, number>;
};

export type AggregatorSkippedEntry = { outletName: string; reason: string };

export type AggregatorIngestionResult = {
  summary: AggregatorRunSummary;
  articles: NormalizedAggregatorArticle[];
  outcomes: AggregatorFeedOutcome[];
  skipped: AggregatorSkippedEntry[];
};

export type AggregatorIngestionOptions = {
  limit?: number;
  outlets?: string[];
  tier?: 1 | 2;
  fetch?: AggregatorFetch;
  sleep?: AggregatorSleep;
  random?: () => number;
  concurrency?: number;
  timeoutMs?: number;
  maxRetries?: number;
  respectRobots?: boolean;
  resolveGoogleNewsLinks?: boolean;
  linkResolver?: GoogleNewsLinkResolver;
  conditionalCache?: ConditionalRequestCache;
  policyGate?: PolicyGate;
  persist?: AggregatorPersist;
  endpointId?: string;
};

export const defaultAggregatorFetch: AggregatorFetch = async ({
  url,
  headers,
  timeoutMs,
}) => {
  const result = await safeFetchFeed(url, {
    timeoutMs,
    requestHeaders: headers,
  });
  if (!result.ok) {
    return {
      ok: false,
      status: result.status,
      errorCode: result.errorCode,
      message: result.message,
    };
  }
  return {
    ok: true,
    status: result.status,
    body: result.body,
    contentType: result.contentType,
    etag: result.etag ?? null,
    lastModified: result.lastModified ?? null,
  };
};

export function normalizeAggregatorTitle(title: string): string {
  return title.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function stripOutletSuffix(title: string, names: string[]): string {
  let stripped = title.trim();
  for (const name of names) {
    const candidate = name.trim();
    if (!candidate) continue;
    const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const next = stripped.replace(new RegExp(`\\s+-\\s+${escaped}$`, "i"), "");
    if (next.trim().length > 0) stripped = next.trim();
  }
  return stripped;
}

export function createDedupHash(title: string, hostname: string): string {
  return createHash("sha256")
    .update(`${normalizeAggregatorTitle(title)}\n${hostname.toLowerCase()}`)
    .digest("hex");
}

/** Accepts RFC 822 (or ISO) input and returns ISO-8601 UTC. */
export function toUtcIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Renders a UTC instant as an ISO-8601 string with the +08:00 offset. */
export function toManilaIso(utcIso: string | null): string | null {
  if (!utcIso) return null;
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getTime() + 8 * 3_600_000)
    .toISOString()
    .replace(/Z$/, "+08:00");
}

function hostnameOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.hostname.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

function bridgeSiteHosts(value: string | null): string[] {
  if (!value) return [];
  try {
    const url = new URL(value);
    const query = url.searchParams.get("q") ?? "";
    return [...query.matchAll(/site:([^\s()]+)/gi)].map((match) =>
      match[1].split("/")[0].toLowerCase(),
    );
  } catch {
    return [];
  }
}

function unique(values: (string | null)[]): string[] {
  return [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
}

function publisherHostname(
  entry: AggregatorCatalogEntry,
  item: RssItem,
): string {
  const sourceHost = hostnameOf(item.sourceUrl);
  if (sourceHost && sourceHost !== "news.google.com") return sourceHost;
  const primary = hostnameOf(entry.primaryWebsite);
  if (primary) return primary;
  const native = hostnameOf(entry.nativeFeedUrl);
  if (native) return native;
  return hostnameOf(item.link) ?? "unknown.invalid";
}

class GoogleNewsRequestGate {
  private queue: Promise<void> = Promise.resolve();
  private started = 0;

  constructor(
    private readonly sleepFn: AggregatorSleep,
    private readonly randomFn: () => number,
  ) {}

  async wait(): Promise<void> {
    const run = this.queue.then(async () => {
      if (this.started > 0) {
        const spread = googleNewsMaximumDelayMs - googleNewsMinimumDelayMs;
        await this.sleepFn(
          googleNewsMinimumDelayMs + Math.floor(this.randomFn() * (spread + 1)),
        );
      }
      this.started += 1;
    });
    this.queue = run.catch(() => undefined);
    await run;
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= items.length) return;
        results[index] = await worker(items[index]);
      }
    }),
  );
  return results;
}

function conditionalHeaders(
  cache: ConditionalRequestCache,
  url: string,
): Record<string, string> {
  const entry = cache.get(url);
  const headers: Record<string, string> = {};
  if (entry?.etag) headers["if-none-match"] = entry.etag;
  if (entry?.lastModified) headers["if-modified-since"] = entry.lastModified;
  return headers;
}

async function fetchWithRetry(input: {
  request: () => Promise<AggregatorFetchResult>;
  maxRetries: number;
  sleepFn: AggregatorSleep;
  beforeAttempt?: () => Promise<void>;
}): Promise<AggregatorFetchResult> {
  let attempt = 0;
  while (true) {
    await input.beforeAttempt?.();
    const result = await input.request();
    const retryable =
      !result.ok && (result.status === 429 || result.status === 503);
    if (!retryable || attempt >= input.maxRetries) return result;
    await input.sleepFn(retryBaseDelayMs * 2 ** attempt);
    attempt += 1;
  }
}

type RobotsDecision =
  { allowed: true; crawlDelayMs: number } | { allowed: false; reason: string };

async function checkRobots(input: {
  fetchFn: AggregatorFetch;
  feedUrl: string;
  cache: Map<string, RobotsDecision>;
  timeoutMs: number;
}): Promise<RobotsDecision> {
  const origin = new URL(input.feedUrl).origin;
  const cached = input.cache.get(origin);
  if (cached) return cached;
  const result = await input.fetchFn({
    url: `${origin}/robots.txt`,
    headers: {
      accept: "text/plain",
      "user-agent": aggregatorUserAgent,
    },
    timeoutMs: input.timeoutMs,
  });
  let decision: RobotsDecision;
  if (!result.ok) {
    decision = {
      allowed: false,
      reason: `robots_unavailable:${result.errorCode}`,
    };
  } else if (result.status === 404 || result.status === 410) {
    decision = { allowed: true, crawlDelayMs: 0 };
  } else if (result.status !== 200) {
    decision = {
      allowed: false,
      reason: `robots_unavailable:http_${result.status}`,
    };
  } else {
    const evaluated = evaluateRobotsTxt(
      result.body,
      input.feedUrl,
      "IluminarAggregator",
    );
    decision = evaluated.allowed
      ? {
          allowed: true,
          crawlDelayMs: Math.min(
            (evaluated.crawlDelaySeconds ?? 0) * 1_000,
            maximumRobotsCrawlDelayMs,
          ),
        }
      : {
          allowed: false,
          reason: `robots_disallowed: ${evaluated.reason}`,
        };
  }
  input.cache.set(origin, decision);
  return decision;
}

type ParsedFeed =
  | { ok: true; items: RssItem[]; rejected: number }
  | { ok: false; reason: string };

function parseFeedBody(body: string, contentType: string | null): ParsedFeed {
  const trimmed = body.trimStart();
  if (
    (contentType && /text\/html/i.test(contentType)) ||
    /^<!doctype html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed)
  ) {
    return { ok: false, reason: "non_xml_response" };
  }
  if (!inspectRssOrAtom(body).valid) {
    return { ok: false, reason: "non_xml_response" };
  }
  try {
    const parsed = parseRssOrAtomWithDiagnostics(body);
    return { ok: true, items: parsed.items, rejected: parsed.rejected.length };
  } catch {
    return { ok: false, reason: "non_xml_response" };
  }
}

function nativeFallbackReason(result: AggregatorFetchResult): string | null {
  if (result.ok) return null;
  if (result.status === 403) return "http_403";
  if (result.status === 429) return "http_429";
  if (result.status !== null && result.status >= 500) return "http_5xx";
  if (
    result.errorCode === "FEED_TIMEOUT" ||
    (result.errorCode === "FEED_FETCH_FAILED" &&
      /timed?\s*out|timeout|aborted/i.test(result.message))
  ) {
    return "timeout";
  }
  if (result.errorCode === "UNSUPPORTED_CONTENT_TYPE") {
    return "non_xml_response";
  }
  return null;
}

type RequestContext = {
  fetchFn: AggregatorFetch;
  sleepFn: AggregatorSleep;
  timeoutMs: number;
  maxRetries: number;
  conditionalCache: ConditionalRequestCache;
  googleGate: GoogleNewsRequestGate;
};

async function requestFeed(
  url: string,
  isGoogleNews: boolean,
  context: RequestContext,
): Promise<AggregatorFetchResult> {
  const result = await fetchWithRetry({
    request: () =>
      context.fetchFn({
        url,
        headers: {
          accept: aggregatorAccept,
          "user-agent": aggregatorUserAgent,
          ...conditionalHeaders(context.conditionalCache, url),
        },
        timeoutMs: context.timeoutMs,
      }),
    maxRetries: context.maxRetries,
    sleepFn: context.sleepFn,
    beforeAttempt: isGoogleNews ? () => context.googleGate.wait() : undefined,
  });
  if (result.ok && result.status !== 304) {
    context.conditionalCache.set(url, {
      etag: result.etag,
      lastModified: result.lastModified,
    });
  }
  return result;
}

async function fetchFeedOutcome(input: {
  entry: AggregatorCatalogEntry;
  kind: IngestionSource;
  feedUrl: string;
  fallbackUrl: string | null;
  context: RequestContext;
  respectRobots: boolean;
  robotsCache: Map<string, RobotsDecision>;
}): Promise<AggregatorFeedOutcome> {
  const { entry, feedUrl, fallbackUrl, context } = input;
  const base = {
    outletName: entry.outletName,
    feedUrl,
    itemsSeen: 0,
    rejectedEntries: 0,
    items: [] as RssItem[],
  };

  if (input.kind === "native_rss" && input.respectRobots) {
    const robots = await checkRobots({
      fetchFn: context.fetchFn,
      feedUrl,
      cache: input.robotsCache,
      timeoutMs: context.timeoutMs,
    });
    if (!robots.allowed) {
      return {
        ...base,
        kind: input.kind,
        status: "failed",
        failureReason: robots.reason,
      };
    }
    if (robots.crawlDelayMs > 0) await context.sleepFn(robots.crawlDelayMs);
  }

  const result = await requestFeed(
    feedUrl,
    input.kind === "google_news_bridge",
    context,
  );

  if (result.ok && result.status === 304) {
    return { ...base, kind: input.kind, status: "not_modified" };
  }

  if (result.ok) {
    const parsed = parseFeedBody(result.body, result.contentType);
    if (parsed.ok) {
      return {
        ...base,
        kind: input.kind,
        status: "succeeded",
        itemsSeen: parsed.items.length,
        rejectedEntries: parsed.rejected,
        items: parsed.items,
      };
    }
    if (input.kind === "native_rss" && fallbackUrl) {
      return fallbackOutcome({
        entry,
        context,
        fallbackUrl,
        reason: parsed.reason,
        base,
      });
    }
    return {
      ...base,
      kind: input.kind,
      status: "failed",
      failureReason: parsed.reason,
    };
  }

  const fallbackReason = nativeFallbackReason(result);
  if (input.kind === "native_rss" && fallbackUrl && fallbackReason) {
    return fallbackOutcome({
      entry,
      context,
      fallbackUrl,
      reason: fallbackReason,
      base,
    });
  }
  return {
    ...base,
    kind: input.kind,
    status: "failed",
    failureReason: result.status
      ? `${result.errorCode}:http_${result.status}`
      : result.errorCode,
  };
}

async function fallbackOutcome(input: {
  entry: AggregatorCatalogEntry;
  context: RequestContext;
  fallbackUrl: string;
  reason: string;
  base: {
    outletName: string;
    feedUrl: string;
    itemsSeen: number;
    rejectedEntries: number;
    items: RssItem[];
  };
}): Promise<AggregatorFeedOutcome> {
  const result = await requestFeed(input.fallbackUrl, true, input.context);
  if (result.ok && result.status === 304) {
    return {
      ...input.base,
      kind: "google_news_bridge",
      status: "not_modified",
      fallbackReason: input.reason,
    };
  }
  if (result.ok) {
    const parsed = parseFeedBody(result.body, result.contentType);
    if (parsed.ok) {
      return {
        ...input.base,
        kind: "google_news_bridge",
        status: "succeeded",
        itemsSeen: parsed.items.length,
        rejectedEntries: parsed.rejected,
        items: parsed.items,
        fallbackReason: input.reason,
      };
    }
    return {
      ...input.base,
      kind: "google_news_bridge",
      status: "failed",
      fallbackReason: input.reason,
      failureReason: `bridge_${parsed.reason}`,
    };
  }
  return {
    ...input.base,
    kind: "google_news_bridge",
    status: "failed",
    fallbackReason: input.reason,
    failureReason: result.status
      ? `bridge_${result.errorCode}:http_${result.status}`
      : `bridge_${result.errorCode}`,
  };
}

export type AggregatorPlannedFeed = {
  entry: AggregatorCatalogEntry;
  kind: IngestionSource;
  feedUrl: string;
  fallbackUrl: string | null;
};

export type AggregatorFeedPlan = {
  planned: AggregatorPlannedFeed[];
  skipped: AggregatorSkippedEntry[];
};

export function planAggregatorFeeds(
  catalog: AggregatorCatalog,
  options: { limit: number; outlets: string[]; tier?: 1 | 2 },
): AggregatorFeedPlan {
  const outletFilters = options.outlets
    .map((outlet) => outlet.trim().toLowerCase())
    .filter(Boolean);
  const tierLabel =
    options.tier === 1 ? tier1Label : options.tier === 2 ? tier2Label : null;
  const selected = catalog.entries.filter(
    (entry) =>
      (outletFilters.length === 0 ||
        outletFilters.some((filter) =>
          entry.outletName.toLowerCase().includes(filter),
        )) &&
      (tierLabel === null || entry.tier === tierLabel),
  );
  const limited = selected.slice(0, Math.max(0, options.limit));
  const planned: AggregatorPlannedFeed[] = [];
  const skipped: AggregatorSkippedEntry[] = [];

  for (const entry of limited) {
    if (entry.tier === tier1Label) {
      if (entry.recommendedIngestion === nativeRssIngestion) {
        if (entry.nativeFeedUrl) {
          planned.push({
            entry,
            kind: "native_rss",
            feedUrl: entry.nativeFeedUrl,
            fallbackUrl: entry.googleNewsBridgeUrl,
          });
        } else {
          skipped.push({
            outletName: entry.outletName,
            reason: "no_native_feed_url",
          });
        }
      } else if (entry.recommendedIngestion === googleNewsIngestion) {
        if (entry.googleNewsBridgeUrl) {
          planned.push({
            entry,
            kind: "google_news_bridge",
            feedUrl: entry.googleNewsBridgeUrl,
            fallbackUrl: null,
          });
        } else {
          skipped.push({
            outletName: entry.outletName,
            reason: "no_bridge_url",
          });
        }
      } else {
        skipped.push({
          outletName: entry.outletName,
          reason: `unsupported_ingestion:${entry.recommendedIngestion}`,
        });
      }
    } else if (entry.googleNewsBridgeUrl) {
      planned.push({
        entry,
        kind: "google_news_bridge",
        feedUrl: entry.googleNewsBridgeUrl,
        fallbackUrl: null,
      });
    } else {
      skipped.push({ outletName: entry.outletName, reason: "no_bridge_url" });
    }
  }
  return { planned, skipped };
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

async function normalizeItem(input: {
  item: RssItem;
  entry: AggregatorCatalogEntry;
  kind: IngestionSource;
  feedUrl: string;
  resolveGoogleNewsLinks: boolean;
  linkResolver?: GoogleNewsLinkResolver;
}): Promise<NormalizedAggregatorArticle> {
  const { item, entry, kind, feedUrl } = input;
  const outletName =
    entry.outletName || item.sourceName || publisherHostname(entry, item);
  const title = stripOutletSuffix(item.title, [
    entry.outletName,
    item.sourceName ?? "",
  ]);
  let link = item.link;
  if (input.resolveGoogleNewsLinks && input.linkResolver) {
    try {
      const url = new URL(link);
      if (
        url.hostname === "news.google.com" &&
        url.pathname.startsWith("/rss/articles")
      ) {
        link = await input.linkResolver(link);
      }
    } catch {
      // Resolution is optional; the original RSS link remains authoritative.
    }
  }
  const publishedUtc = toUtcIso(item.publishedAt);
  const hostname = publisherHostname(entry, item);
  return {
    outletName,
    category: entry.category,
    title,
    publishedUtc,
    publishedManila: toManilaIso(publishedUtc),
    link,
    ingestionSource: kind,
    dedupHash: createDedupHash(title, hostname),
    publisherHostname: hostname,
    sourceName: item.sourceName ?? null,
    feedUrl,
    guid: item.guid ?? null,
    author: item.author ?? null,
    language: item.language ?? null,
    permittedExcerpt: item.permittedExcerpt ?? null,
    imageUrl: item.imageUrl ?? null,
  };
}

export async function ingestAggregatorCatalog(
  catalog: AggregatorCatalog,
  options: AggregatorIngestionOptions = {},
): Promise<AggregatorIngestionResult> {
  const fetchFn = options.fetch ?? defaultAggregatorFetch;
  const sleepFn: AggregatorSleep =
    options.sleep ??
    ((milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const randomFn = options.random ?? Math.random;
  const timeoutMs = options.timeoutMs ?? aggregatorTimeoutMs;
  const maxRetries = Math.max(0, options.maxRetries ?? defaultMaximumRetries);
  const respectRobots = options.respectRobots ?? true;
  const conditionalCache =
    options.conditionalCache ?? new InMemoryConditionalRequestCache();
  const policyGate = options.policyGate ?? observationOnlyPolicyGate;
  const googleGate = new GoogleNewsRequestGate(sleepFn, randomFn);
  const context: RequestContext = {
    fetchFn,
    sleepFn,
    timeoutMs,
    maxRetries,
    conditionalCache,
    googleGate,
  };
  const robotsCache = new Map<string, RobotsDecision>();

  const { planned, skipped } = planAggregatorFeeds(catalog, {
    limit: options.limit ?? 5,
    outlets: options.outlets ?? [],
    tier: options.tier,
  });

  const outcomes = await mapWithConcurrency(
    planned,
    Math.min(
      options.concurrency ?? aggregatorConcurrency,
      aggregatorConcurrency,
    ),
    (feed) =>
      fetchFeedOutcome({
        entry: feed.entry,
        kind: feed.kind,
        feedUrl: feed.feedUrl,
        fallbackUrl: feed.fallbackUrl,
        context,
        respectRobots,
        robotsCache,
      }),
  );

  const summary: AggregatorRunSummary = {
    feedsAttempted: outcomes.length,
    feedsSucceeded: 0,
    nativeSuccesses: 0,
    bridgeSuccesses: 0,
    bridgeFallbacks: {},
    failedEndpoints: [],
    itemsSeen: 0,
    newUniqueArticles: 0,
    duplicates: 0,
    notModified: 0,
    authorizedArticles: 0,
    persistedArticles: 0,
    observationArticles: 0,
    observationReasons: {},
  };

  for (const outcome of outcomes) {
    if (outcome.fallbackReason) {
      increment(summary.bridgeFallbacks, outcome.fallbackReason);
    }
    if (outcome.status === "not_modified") {
      summary.notModified += 1;
      continue;
    }
    if (outcome.status === "failed") {
      summary.failedEndpoints.push({
        outletName: outcome.outletName,
        url: outcome.feedUrl,
        reason: outcome.failureReason ?? "unknown_failure",
      });
      continue;
    }
    summary.feedsSucceeded += 1;
    summary.itemsSeen += outcome.itemsSeen;
    if (outcome.kind === "native_rss") summary.nativeSuccesses += 1;
    else summary.bridgeSuccesses += 1;
  }

  const byHash = new Map<string, NormalizedAggregatorArticle>();
  let normalizedCount = 0;
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status !== "succeeded") continue;
    const feed = planned[index];
    for (const item of outcome.items) {
      normalizedCount += 1;
      const article = await normalizeItem({
        item,
        entry: feed.entry,
        kind: outcome.kind,
        feedUrl: outcome.feedUrl,
        resolveGoogleNewsLinks: options.resolveGoogleNewsLinks ?? false,
        linkResolver: options.linkResolver,
      });
      const existing = byHash.get(article.dedupHash);
      if (!existing) {
        byHash.set(article.dedupHash, article);
      } else if (
        existing.ingestionSource === "google_news_bridge" &&
        article.ingestionSource === "native_rss"
      ) {
        byHash.set(article.dedupHash, article);
      }
    }
  }

  summary.duplicates = Math.max(0, normalizedCount - byHash.size);
  summary.newUniqueArticles = byHash.size;
  const articles = [...byHash.values()];

  const gateCache = new Map<string, PolicyGateDecision>();
  const authorizedGroups = new Map<string, NormalizedAggregatorArticle[]>();
  for (const article of articles) {
    const hostnames = unique([
      article.publisherHostname,
      hostnameOf(article.link),
      hostnameOf(article.feedUrl),
      ...bridgeSiteHosts(article.feedUrl),
    ]);
    const cacheKey = hostnames.join(",");
    let decision = gateCache.get(cacheKey);
    if (!decision) {
      decision = options.endpointId
        ? { authorized: true, endpointId: options.endpointId }
        : await policyGate({
            outletName: article.outletName,
            hostnames,
            explicitEndpointId: options.endpointId,
          });
      gateCache.set(cacheKey, decision);
    }
    if (!decision.authorized) {
      summary.observationArticles += 1;
      increment(summary.observationReasons, decision.reason);
      continue;
    }
    summary.authorizedArticles += 1;
    const group = authorizedGroups.get(decision.endpointId) ?? [];
    group.push(article);
    authorizedGroups.set(decision.endpointId, group);
  }

  if (options.persist) {
    for (const [endpointId, group] of authorizedGroups) {
      summary.persistedArticles += await options.persist({
        endpointId,
        articles: group,
      });
    }
  }

  return { summary, articles, outcomes, skipped };
}
