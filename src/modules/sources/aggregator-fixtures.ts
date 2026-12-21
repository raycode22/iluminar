import type {
  AggregatorFetch,
  AggregatorFetchResult,
} from "@/modules/sources/aggregator-ingestion";

/** Offline RSS fixtures used by tests (and available for fixture-only runs). */
export const nativeFeedFixtureXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Example News</title>
    <link>https://example.com</link>
    <item>
      <title>Typhoon Phanfone nears Luzon - Example News</title>
      <link>https://example.com/news/typhoon-phanfone?utm_source=rss</link>
      <guid>native-1</guid>
      <pubDate>Mon, 15 Dec 2025 10:30:00 GMT</pubDate>
      <description>Short permitted excerpt.</description>
    </item>
    <item>
      <title>Inflation slows in November</title>
      <link>https://example.com/news/inflation</link>
      <guid>native-2</guid>
      <pubDate>Tue, 16 Dec 2025 01:05:00 +0800</pubDate>
    </item>
  </channel>
</rss>`;

export const googleNewsFeedFixtureXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Google News</title>
    <item>
      <title>Typhoon Phanfone nears Luzon - Example News</title>
      <link>https://news.google.com/rss/articles/bridge-1</link>
      <guid>bridge-1</guid>
      <pubDate>Mon, 15 Dec 2025 10:30:00 GMT</pubDate>
      <source url="https://example.com">Example News</source>
    </item>
    <item>
      <title>Bridge only story - Example News</title>
      <link>https://news.google.com/rss/articles/bridge-2</link>
      <guid>bridge-2</guid>
      <pubDate>Wed, 17 Dec 2025 03:00:00 GMT</pubDate>
      <source url="https://example.com">Example News</source>
    </item>
  </channel>
</rss>`;

export const allowAllRobotsFixture = "User-agent: *\nAllow: /\n";

export const disallowAllRobotsFixture = "User-agent: *\nDisallow: /\n";

function xmlResponse(body: string): AggregatorFetchResult {
  return {
    ok: true,
    status: 200,
    body,
    contentType: "application/rss+xml",
    etag: null,
    lastModified: null,
  };
}

/**
 * Fake transport: Google News URLs get the bridge fixture, robots.txt is
 * allowed, and every other URL gets the native fixture.
 */
export function createFixtureAggregatorFetch(): AggregatorFetch {
  return async ({ url }) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/robots.txt") {
      return {
        ok: true,
        status: 200,
        body: allowAllRobotsFixture,
        contentType: "text/plain",
        etag: null,
        lastModified: null,
      };
    }
    if (parsed.hostname === "news.google.com") {
      return xmlResponse(googleNewsFeedFixtureXml);
    }
    return xmlResponse(nativeFeedFixtureXml);
  };
}
