import { XMLParser, XMLValidator } from "fast-xml-parser";
import { z } from "zod";
import { canonicalizeArticleUrl } from "@/modules/ingestion/url";

export const rssItemSchema = z.object({
  title: z.string().min(1).max(500),
  link: z.string().min(1),
  guid: z.string().max(1000).optional(),
  author: z.string().max(300).optional(),
  publishedAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
  permittedExcerpt: z.string().max(1000).optional(),
  language: z.string().max(40).optional(),
  category: z.string().max(200).optional(),
  imageUrl: z.string().url().max(2048).optional(),
  sourceName: z.string().max(300).optional(),
  sourceUrl: z.string().url().max(2048).optional(),
});

export type RssItem = z.infer<typeof rssItemSchema>;

export type RejectedFeedEntry = {
  reason: string;
  title?: string;
};

export type FeedParseResult = {
  items: RssItem[];
  rejected: RejectedFeedEntry[];
};

export type FeedInspection =
  | { valid: true; format: "rss" | "atom"; itemsParsed: number }
  | { valid: false; error: string };

function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const textValue = record["#text"] ?? record["#"];
    return typeof textValue === "string"
      ? textValue.trim() || undefined
      : undefined;
  }
  return undefined;
}

function stripMarkup(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  return (
    raw
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1000) || undefined
  );
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function parseDate(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function httpUrl(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function attribute(value: unknown, name: string): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  return text((value as Record<string, unknown>)[`@_${name}`]);
}

function atomAuthor(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return text(value);
  const author = value as Record<string, unknown>;
  return text(author.name) ?? text(author);
}

function entryImageUrl(entry: Record<string, unknown>): string | undefined {
  const media = [first(entry.content), first(entry.thumbnail)].flatMap(
    (value) => {
      if (!value || typeof value !== "object") return [];
      const type = attribute(value, "type") ?? attribute(value, "medium");
      if (type && !/^image/i.test(type)) return [];
      return [attribute(value, "url")];
    },
  );
  const enclosure = first(entry.enclosure);
  const enclosureType = attribute(enclosure, "type");
  const candidates = [
    ...media,
    ...(enclosureType?.startsWith("image/")
      ? [attribute(enclosure, "url")]
      : []),
    typeof entry.image === "object" && entry.image
      ? attribute(entry.image, "url")
      : undefined,
  ];
  return candidates.map(httpUrl).find((value) => value !== undefined);
}

function entryCategory(entry: Record<string, unknown>): string | undefined {
  const value = first(entry.category);
  return attribute(value, "term") ?? text(value);
}

function atomAlternateHref(entry: Record<string, unknown>): string | undefined {
  const links = Array.isArray(entry.link)
    ? entry.link
    : entry.link
      ? [entry.link]
      : [];
  for (const link of links) {
    if (!link || typeof link !== "object") continue;
    const rel = attribute(link, "rel");
    const href = attribute(link, "href");
    if (href && (!rel || rel === "alternate")) return href;
  }
  const [firstLink] = links;
  return typeof firstLink === "object" && firstLink
    ? attribute(firstLink, "href")
    : text(firstLink);
}

function buildEntry(
  entry: Record<string, unknown>,
  rawLink: string | undefined,
  fallbackLanguage: string | undefined,
  idField: unknown,
): RssItem {
  if (!rawLink) throw new Error("Feed entry has no link or identifier");
  const source = first(entry.source);
  return rssItemSchema.parse({
    title: text(entry.title) ?? "Untitled",
    link: canonicalizeArticleUrl(rawLink),
    guid: text(idField),
    author: text(entry.creator) ?? atomAuthor(entry.author),
    publishedAt:
      parseDate(entry.pubDate) ??
      parseDate(entry.date) ??
      parseDate(entry.published) ??
      parseDate(entry.updated),
    updatedAt: parseDate(entry.modified) ?? parseDate(entry.updated),
    permittedExcerpt:
      stripMarkup(entry.description) ??
      stripMarkup(entry.encoded) ??
      stripMarkup(entry.summary) ??
      stripMarkup(entry.content),
    language: text(entry.language) ?? fallbackLanguage,
    category: entryCategory(entry),
    imageUrl: entryImageUrl(entry),
    sourceName: text(source),
    sourceUrl:
      source && typeof source === "object"
        ? httpUrl(attribute(source, "url"))
        : undefined,
  });
}

export function parseRssOrAtomWithDiagnostics(xml: string): FeedParseResult {
  const parser = new XMLParser({
    ignoreAttributes: false,
    trimValues: true,
    removeNSPrefix: true,
  });
  const document = parser.parse(xml);
  const channel = document?.rss?.channel;
  const feed = document?.feed;
  const items: RssItem[] = [];
  const rejected: RejectedFeedEntry[] = [];

  const parseEntries = (
    entries: unknown[],
    linkFor: (entry: Record<string, unknown>) => string | undefined,
    idFor: (entry: Record<string, unknown>) => unknown,
    fallbackLanguage: string | undefined,
  ) => {
    for (const value of entries) {
      if (!value || typeof value !== "object") {
        rejected.push({ reason: "Feed entry is not an XML element" });
        continue;
      }
      const entry = value as Record<string, unknown>;
      try {
        items.push(
          buildEntry(entry, linkFor(entry), fallbackLanguage, idFor(entry)),
        );
      } catch (error) {
        rejected.push({
          title: text(entry.title),
          reason: error instanceof Error ? error.message : "Invalid feed entry",
        });
      }
    }
  };

  if (channel) {
    const entries = Array.isArray(channel.item)
      ? channel.item
      : channel.item
        ? [channel.item]
        : [];
    parseEntries(
      entries,
      (entry) => text(entry.link) ?? text(entry.guid),
      (entry) => entry.guid,
      text(channel.language) ?? attribute(document.rss, "lang"),
    );
  } else if (feed) {
    const entries = Array.isArray(feed.entry)
      ? feed.entry
      : feed.entry
        ? [feed.entry]
        : [];
    parseEntries(
      entries,
      (entry) => atomAlternateHref(entry),
      (entry) => entry.id,
      attribute(feed, "lang"),
    );
  }

  return { items, rejected };
}

export function parseRssOrAtom(xml: string): RssItem[] {
  return parseRssOrAtomWithDiagnostics(xml).items;
}

export function inspectRssOrAtom(xml: string): FeedInspection {
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    return { valid: false, error: "Response is not well-formed XML" };
  }

  let document: unknown;
  try {
    document = new XMLParser({
      ignoreAttributes: false,
      trimValues: true,
      removeNSPrefix: true,
    }).parse(xml);
  } catch {
    return { valid: false, error: "Response could not be parsed as XML" };
  }
  if (!document || typeof document !== "object") {
    return { valid: false, error: "XML document has no feed root" };
  }

  const root = document as Record<string, unknown>;
  const rss = root.rss;
  if (
    rss &&
    typeof rss === "object" &&
    "channel" in rss &&
    (rss as { channel?: unknown }).channel &&
    typeof (rss as { channel: unknown }).channel === "object"
  ) {
    return {
      valid: true,
      format: "rss",
      itemsParsed: parseRssOrAtom(xml).length,
    };
  }
  if (root.feed && typeof root.feed === "object") {
    return {
      valid: true,
      format: "atom",
      itemsParsed: parseRssOrAtom(xml).length,
    };
  }
  return { valid: false, error: "XML root is not an RSS or Atom feed" };
}
