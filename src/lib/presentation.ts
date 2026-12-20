const manilaTimeZone = "Asia/Manila";

export function formatManilaDate(
  value: Date | string | null | undefined,
  style: "date" | "datetime" | "time" = "datetime",
): string {
  if (!value) return "Date not supplied";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-PH", {
    ...(style === "date" ? { dateStyle: "medium" as const } : {}),
    ...(style === "time" ? { timeStyle: "short" as const } : {}),
    ...(style === "datetime"
      ? {
          dateStyle: "medium" as const,
          timeStyle: "short" as const,
        }
      : {}),
    timeZone: manilaTimeZone,
  }).format(date);
}

export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * Image hosts the application is allowed to load under its content security
 * policy. Publisher images on other hosts fall back to a branded placeholder
 * rather than weakening the policy.
 */
const renderableImageHosts = new Set(["cdn.jsdelivr.net"]);

export function renderableImageUrl(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  const safe = safeHttpUrl(value);
  if (!safe) return null;
  return renderableImageHosts.has(new URL(safe).hostname) ? safe : null;
}

export function publisherInitial(name: string): string {
  const words = name
    .replace(/^www\./i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "I";
  if (words.length === 1) return words[0]!.slice(0, 1).toUpperCase();
  return `${words[0]!.slice(0, 1)}${words[1]!.slice(0, 1)}`.toUpperCase();
}

/** Display-only capitalization of lowercase feed labels such as "sports". */
export function displayCategory(value: string): string {
  if (value !== value.toLowerCase()) return value;
  return value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

const genericSectionLabels = new Set([
  "top",
  "breaking",
  "latest",
  "latest stories",
  "news",
  "featured",
  "homepage",
]);

/**
 * Provider and publisher bucket labels that do not describe a topic. They are
 * hidden only from homepage section selection; the records themselves and the
 * category index keep the supplied labels.
 */
export function isGenericSection(category: string): boolean {
  return genericSectionLabels.has(category.trim().toLowerCase());
}

export function categoryHref(category: string): string {
  return `/articles?category=${encodeURIComponent(category)}`;
}

export function truncate(value: string, maximum: number): string {
  if (value.length <= maximum) return value;
  return `${value.slice(0, maximum - 1).trimEnd()}…`;
}

export type HeadlineSignals = {
  wordCount: number;
  firstWords: string;
  isQuestion: boolean;
  isExclamation: boolean;
  quotedPhrases: string[];
  numbers: string[];
};

export function headlineSignals(title: string): HeadlineSignals {
  const words = title.split(/\s+/).filter(Boolean);
  return {
    wordCount: words.length,
    firstWords: words.slice(0, 6).join(" "),
    isQuestion: title.includes("?"),
    isExclamation: title.includes("!"),
    quotedPhrases: [...title.matchAll(/[“"']([^”"']{3,80})[”"']/g)].map(
      (match) => match[1]!,
    ),
    numbers: [...title.matchAll(/\d[\d,.%]*/g)].map((match) => match[0]),
  };
}

const headlineStopWords = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "after",
  "over",
  "into",
  "amid",
  "says",
  "said",
  "will",
  "their",
  "they",
  "have",
  "has",
  "its",
  "his",
  "her",
  "are",
  "was",
  "were",
  "not",
  "but",
  "you",
  "all",
  "new",
  "may",
  "can",
  "how",
  "why",
  "what",
  "when",
  "who",
  "vs",
  "via",
]);

/**
 * Distinctive words that appear in more than one headline of a story. This is
 * a lexical observation only, not a conclusion about framing or intent.
 */
export function sharedHeadlineTerms(titles: string[]): string[] {
  const counts = new Map<string, number>();
  for (const title of titles) {
    const seen = new Set<string>();
    for (const token of title.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (token.length < 4 || headlineStopWords.has(token) || seen.has(token)) {
        continue;
      }
      seen.add(token);
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([token]) => token);
}

const providerDisplayNames: Record<string, string> = {
  newsapi_org: "NewsAPI.org",
  freenewsapi_io: "FreeNewsAPI.io",
  newsdata_io: "NewsData.io",
};

export function providerDisplayName(providerKey: string): string {
  return providerDisplayNames[providerKey] ?? providerKey.replaceAll("_", " ");
}
