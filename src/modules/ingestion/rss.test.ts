import { describe, expect, it } from "vitest";
import {
  inspectRssOrAtom,
  parseRssOrAtom,
  parseRssOrAtomWithDiagnostics,
} from "@/modules/ingestion/rss";

describe("parseRssOrAtom", () => {
  it("parses RSS 2.0 metadata and permitted excerpts", () => {
    const items = parseRssOrAtom(`<?xml version="1.0"?>
      <rss><channel><item>
        <title>Test story</title>
        <link>https://example.com/news/test?utm_source=rss</link>
        <guid>item-1</guid>
        <pubDate>Mon, 15 Dec 2025 10:30:00 GMT</pubDate>
        <description><![CDATA[<p>Short permitted excerpt.</p>]]></description>
      </item></channel></rss>`);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: "Test story",
      link: "https://example.com/news/test",
      guid: "item-1",
      publishedAt: "2025-12-15T10:30:00.000Z",
      permittedExcerpt: "Short permitted excerpt.",
    });
  });

  it("parses Atom entries", () => {
    const items = parseRssOrAtom(`<?xml version="1.0"?>
      <feed><entry>
        <title>Atom story</title>
        <id>atom-1</id>
        <link href="https://example.com/atom-story"/>
        <published>2025-12-15T10:30:00Z</published>
        <author><name>Example Writer</name></author>
        <summary>Short summary</summary>
      </entry></feed>`);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: "Atom story",
      link: "https://example.com/atom-story",
      author: "Example Writer",
      permittedExcerpt: "Short summary",
    });
  });

  it("reports malformed entries instead of silently dropping them", () => {
    const result = parseRssOrAtomWithDiagnostics(
      "<rss><channel><item><title>Missing link</title></item><item><title>Good</title><link>https://example.com/good</link></item></channel></rss>",
    );
    expect(result.items).toHaveLength(1);
    expect(result.rejected).toEqual([
      { title: "Missing link", reason: "Feed entry has no link or identifier" },
    ]);
  });

  it("accepts entries without dates, excerpts, or authors", () => {
    const result = parseRssOrAtomWithDiagnostics(
      "<rss><channel><item><title>Bare entry</title><link>https://example.com/bare</link></item></channel></rss>",
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: "Bare entry",
      link: "https://example.com/bare",
    });
    expect(result.items[0].publishedAt).toBeUndefined();
    expect(result.items[0].author).toBeUndefined();
    expect(result.items[0].permittedExcerpt).toBeUndefined();
  });

  it("keeps categories, image URLs, and language metadata when supplied", () => {
    const result = parseRssOrAtomWithDiagnostics(`<?xml version="1.0"?>
      <rss><channel><language>fil-PH</language><item>
        <title>With media</title>
        <link>https://example.com/media</link>
        <category>News</category>
        <enclosure url="https://example.com/photo.jpg" type="image/jpeg" length="10"/>
      </item></channel></rss>`);
    expect(result.items[0]).toMatchObject({
      category: "News",
      imageUrl: "https://example.com/photo.jpg",
      language: "fil-PH",
    });
  });

  it("ignores non-image enclosures as image sources", () => {
    const result = parseRssOrAtomWithDiagnostics(
      '<rss><channel><item><title>Audio</title><link>https://example.com/audio</link><enclosure url="https://example.com/a.mp3" type="audio/mpeg"/></item></channel></rss>',
    );
    expect(result.items[0].imageUrl).toBeUndefined();
  });

  it("verifies feed structure independently of whether it contains items", () => {
    expect(
      inspectRssOrAtom(
        "<rss><channel><title>Empty feed</title></channel></rss>",
      ),
    ).toEqual({ valid: true, format: "rss", itemsParsed: 0 });
    expect(inspectRssOrAtom("<html><body>Not a feed</body></html>")).toEqual({
      valid: false,
      error: "XML root is not an RSS or Atom feed",
    });
  });

  it("reports malformed XML as invalid instead of throwing", () => {
    expect(inspectRssOrAtom("<rss><channel><item></channel>")).toEqual({
      valid: false,
      error: "Response is not well-formed XML",
    });
    expect(parseRssOrAtomWithDiagnostics("<rss><channel>").items).toEqual([]);
  });

  it("keeps entries with unparseable dates but drops the bad date", () => {
    const result = parseRssOrAtomWithDiagnostics(
      "<rss><channel><item><title>Bad date</title><link>https://example.com/bad-date</link><pubDate>not a date</pubDate></item></channel></rss>",
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0].publishedAt).toBeUndefined();
    expect(result.rejected).toEqual([]);
  });

  it("handles an XML encoding declaration and character entities", () => {
    const result = parseRssOrAtomWithDiagnostics(
      `<?xml version="1.0" encoding="UTF-8"?><rss><channel><item><title>Café &amp; news</title><link>https://example.com/encoded</link></item></channel></rss>`,
    );
    expect(result.items[0]).toMatchObject({
      title: "Café & news",
      link: "https://example.com/encoded",
    });
  });

  it("rejects Atom entries without a usable alternate link", () => {
    const result = parseRssOrAtomWithDiagnostics(
      '<feed><entry><title>No link</title><id>atom-missing</id></entry><entry><title>Good</title><id>atom-good</id><link rel="alternate" href="https://example.com/atom-good"/></entry></feed>',
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0].link).toBe("https://example.com/atom-good");
    expect(result.rejected).toEqual([
      { title: "No link", reason: "Feed entry has no link or identifier" },
    ]);
  });
});
