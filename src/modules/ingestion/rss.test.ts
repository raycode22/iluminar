import { describe, expect, it } from "vitest";
import { inspectRssOrAtom, parseRssOrAtom } from "@/modules/ingestion/rss";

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

  it("skips malformed or unsupported entries", () => {
    const items = parseRssOrAtom(
      "<rss><channel><item><title>Missing link</title></item></channel></rss>",
    );
    expect(items).toHaveLength(0);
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
});
