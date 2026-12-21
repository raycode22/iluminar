export const googleNewsRssSearchUrl = "https://news.google.com/rss/search";

export const philippineLocale = {
  hl: "en-PH",
  gl: "PH",
  ceid: "PH:en",
} as const;

export const maximumBatchDomains = 5;
export const maximumTopicsPerQuery = 5;

export type GoogleNewsQueryErrorCode =
  | "invalid_domain"
  | "no_domains"
  | "too_many_domains"
  | "invalid_topic"
  | "no_topics"
  | "too_many_topics";

export class GoogleNewsQueryError extends Error {
  constructor(
    readonly code: GoogleNewsQueryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GoogleNewsQueryError";
  }
}

const domainPattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i;
const topicPattern = /^[\p{L}\p{N}][\p{L}\p{N} .'’_-]{0,59}$/u;
const booleanOperators = new Set(["and", "or", "not"]);

/**
 * Accepts a bare hostname only: no scheme, path, query, port, credentials, or
 * whitespace. Returns the lower-case form without a trailing dot.
 */
export function validateDomain(value: string): string {
  const domain = value.trim().toLowerCase().replace(/\.$/, "");
  if (
    domain.length === 0 ||
    domain.includes("://") ||
    /[/?#@:\s\\]/.test(domain) ||
    !domainPattern.test(domain)
  ) {
    throw new GoogleNewsQueryError(
      "invalid_domain",
      `Invalid domain for a Google News query: ${JSON.stringify(value)}`,
    );
  }
  return domain;
}

export function validateTopic(value: string): string {
  const topic = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (
    topic.length === 0 ||
    !topicPattern.test(topic) ||
    topic.split(" ").some((word) => booleanOperators.has(word.toLowerCase()))
  ) {
    throw new GoogleNewsQueryError(
      "invalid_topic",
      `Invalid topic for a Google News query: ${JSON.stringify(value)}`,
    );
  }
  return topic;
}

function validateDomains(values: string[]): string[] {
  if (values.length === 0) {
    throw new GoogleNewsQueryError(
      "no_domains",
      "At least one domain is required",
    );
  }
  if (values.length > maximumBatchDomains) {
    throw new GoogleNewsQueryError(
      "too_many_domains",
      `At most ${maximumBatchDomains} domains can be batched in one query`,
    );
  }
  return [...new Set(values.map(validateDomain))];
}

function validateTopics(values: string[]): string[] {
  if (values.length === 0) {
    throw new GoogleNewsQueryError(
      "no_topics",
      "At least one topic is required",
    );
  }
  if (values.length > maximumTopicsPerQuery) {
    throw new GoogleNewsQueryError(
      "too_many_topics",
      `At most ${maximumTopicsPerQuery} topics can be combined in one query`,
    );
  }
  return [...new Set(values.map(validateTopic))];
}

function siteExpression(domains: string[]): string {
  return domains.length === 1
    ? `site:${domains[0]}`
    : `(${domains.map((domain) => `site:${domain}`).join(" OR ")})`;
}

function topicExpression(topics: string[]): string {
  return topics.length === 1 ? topics[0] : `(${topics.join(" OR ")})`;
}

/** Single-domain freshness query: `site:example.com when:24h`. */
export function buildFreshnessQuery(domain: string): string {
  return `${siteExpression(validateDomains([domain]))} when:24h`;
}

/** Batched multi-domain freshness query, capped at five domains. */
export function buildBatchFreshnessQuery(domains: string[]): string {
  return `${siteExpression(validateDomains(domains))} when:24h`;
}

/**
 * Topic plus trusted sources:
 * `(typhoon OR earthquake OR inflation) (site:a OR site:b) when:48h`.
 */
export function buildTopicTrustedSourcesQuery(
  topics: string | string[],
  trustedDomains: string[],
): string {
  const topicList = validateTopics(Array.isArray(topics) ? topics : [topics]);
  const domainList = validateDomains(trustedDomains);
  return `${topicExpression(topicList)} ${siteExpression(domainList)} when:48h`;
}

/** Wraps an already validated query in the Philippine-locale RSS search URL. */
export function buildGoogleNewsRssUrl(query: string): string {
  if (query.trim().length === 0 || /[\r\n]/.test(query)) {
    throw new GoogleNewsQueryError(
      "invalid_topic",
      "Google News query must be a non-empty single line",
    );
  }
  return `${googleNewsRssSearchUrl}?q=${encodeURIComponent(query)}&hl=${philippineLocale.hl}&gl=${philippineLocale.gl}&ceid=${philippineLocale.ceid}`;
}

export function buildFreshnessFeedUrl(domain: string): string {
  return buildGoogleNewsRssUrl(buildFreshnessQuery(domain));
}

export function buildBatchFreshnessFeedUrl(domains: string[]): string {
  return buildGoogleNewsRssUrl(buildBatchFreshnessQuery(domains));
}

export function buildTopicTrustedSourcesFeedUrl(
  topics: string | string[],
  trustedDomains: string[],
): string {
  return buildGoogleNewsRssUrl(
    buildTopicTrustedSourcesQuery(topics, trustedDomains),
  );
}
