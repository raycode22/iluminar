import { describe, expect, it } from "vitest";
import {
  buildBatchFreshnessFeedUrl,
  buildBatchFreshnessQuery,
  buildFreshnessFeedUrl,
  buildFreshnessQuery,
  buildGoogleNewsRssUrl,
  buildTopicTrustedSourcesFeedUrl,
  buildTopicTrustedSourcesQuery,
  GoogleNewsQueryError,
  maximumBatchDomains,
  validateDomain,
  validateTopic,
} from "@/modules/sources/google-news-rss";

describe("Google News RSS query builder", () => {
  it("builds the single-domain freshness query", () => {
    expect(buildFreshnessQuery("example.com")).toBe(
      "site:example.com when:24h",
    );
    expect(buildFreshnessFeedUrl("Example.COM.")).toBe(
      "https://news.google.com/rss/search?q=site%3Aexample.com%20when%3A24h&hl=en-PH&gl=PH&ceid=PH:en",
    );
  });

  it("batches up to five domains with OR inside parentheses", () => {
    expect(buildBatchFreshnessQuery(["a.com", "b.com", "c.com"])).toBe(
      "(site:a.com OR site:b.com OR site:c.com) when:24h",
    );
    const five = ["a.com", "b.com", "c.com", "d.com", "e.com"];
    expect(buildBatchFreshnessQuery(five)).toContain("(site:a.com");
    expect(() => buildBatchFreshnessQuery([...five, "f.com"])).toThrow(
      /at most 5 domains/i,
    );
    expect(maximumBatchDomains).toBe(5);
    expect(buildBatchFreshnessFeedUrl(["a.com", "b.com"])).toContain(
      "q=(site%3Aa.com%20OR%20site%3Ab.com)%20when%3A24h",
    );
  });

  it("builds the topic plus trusted-sources query", () => {
    expect(
      buildTopicTrustedSourcesQuery(
        ["typhoon", "earthquake", "inflation"],
        ["a.com", "b.com"],
      ),
    ).toBe(
      "(typhoon OR earthquake OR inflation) (site:a.com OR site:b.com) when:48h",
    );
    expect(buildTopicTrustedSourcesQuery("typhoon", ["a.com"])).toBe(
      "typhoon site:a.com when:48h",
    );
    expect(
      buildTopicTrustedSourcesFeedUrl("inflation", ["bsp.gov.ph"]),
    ).toContain("q=inflation%20site%3Absp.gov.ph%20when%3A48h");
  });

  it.each([
    ["https://example.com"],
    ["example.com/path"],
    ["user:pass@example.com"],
    ["example.com:443"],
    ["exa mple.com"],
    [""],
  ])("rejects an invalid domain %s", (domain) => {
    expect(() => validateDomain(domain)).toThrow(GoogleNewsQueryError);
    expect(() => buildFreshnessFeedUrl(domain)).toThrow(GoogleNewsQueryError);
  });

  it.each([
    ["typhoon OR earthquake"],
    ["(typhoon"],
    ["site:example.com"],
    [""],
    ["x".repeat(61)],
  ])("rejects an invalid topic %s", (topic) => {
    expect(() => validateTopic(topic)).toThrow(GoogleNewsQueryError);
  });

  it("never puts an unvalidated domain into a generated URL", () => {
    expect(() => buildBatchFreshnessFeedUrl(["good.com", "bad.com/x"])).toThrow(
      GoogleNewsQueryError,
    );
    expect(() => buildTopicTrustedSourcesFeedUrl("typhoon", [])).toThrow(
      GoogleNewsQueryError,
    );
  });

  it("rejects empty queries when wrapping a URL", () => {
    expect(() => buildGoogleNewsRssUrl("  ")).toThrow(GoogleNewsQueryError);
    expect(() => buildGoogleNewsRssUrl("a\nb")).toThrow(GoogleNewsQueryError);
  });
});
