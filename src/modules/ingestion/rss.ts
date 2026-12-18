import { XMLParser, XMLValidator } from "fast-xml-parser";
import { z } from "zod";
import { canonicalizeArticleUrl } from "@/modules/ingestion/url";

export const rssItemSchema = z.object({
  title: z.string().min(1).max(500),
  link: z.string().min(1),
  guid: z.string().optional(),
  author: z.string().optional(),
  publishedAt: z.string().datetime().optional(),
  permittedExcerpt: z.string().max(1000).optional(),
  language: z.string().max(40).optional(),
});

export type RssItem = z.infer<typeof rssItemSchema>;

export type FeedInspection =
  | { valid: true; format: "rss" | "atom"; itemsParsed: number }
  | { valid: false; error: string };

function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (value && typeof value === "object" && "#" in value) {
    const textValue = (value as unknown as { "#text": unknown })["#text"];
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

export function parseRssOrAtom(xml: string): RssItem[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    trimValues: true,
    removeNSPrefix: true,
  });
  const document = parser.parse(xml);
  const channel = document?.rss?.channel;
  const feed = document?.feed;

  if (channel) {
    const entries = Array.isArray(channel.item)
      ? channel.item
      : channel.item
        ? [channel.item]
        : [];
    return entries.flatMap((entry: Record<string, unknown>) => {
      const rawLink =
        text(entry.link) ?? text((entry as { guid?: unknown }).guid);
      if (!rawLink) return [];
      try {
        const item = rssItemSchema.parse({
          title: text(entry.title) ?? "Untitled",
          link: canonicalizeArticleUrl(rawLink),
          guid: text(entry.guid),
          author: text(entry["dc:creator"]) ?? text(entry.author),
          publishedAt: parseDate(entry.pubDate) ?? parseDate(entry["dc:date"]),
          permittedExcerpt:
            stripMarkup(entry.description) ??
            stripMarkup(entry["content:encoded"]),
        });
        return [item];
      } catch {
        return [];
      }
    });
  }

  if (feed) {
    const entries = Array.isArray(feed.entry)
      ? feed.entry
      : feed.entry
        ? [feed.entry]
        : [];
    return entries.flatMap((entry: Record<string, unknown>) => {
      const linkValue = first(entry.link);
      const href =
        typeof linkValue === "object" && linkValue
          ? text((linkValue as Record<string, unknown>)["@_href"])
          : text(linkValue);
      if (!href) return [];
      try {
        const item = rssItemSchema.parse({
          title: text(entry.title) ?? "Untitled",
          link: canonicalizeArticleUrl(href),
          guid: text(entry.id),
          author:
            text((entry.author as { name?: unknown })?.name) ??
            text(entry.author),
          publishedAt: parseDate(entry.published) ?? parseDate(entry.updated),
          permittedExcerpt:
            stripMarkup(entry.summary) ?? stripMarkup(entry.content),
        });
        return [item];
      } catch {
        return [];
      }
    });
  }

  return [];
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
