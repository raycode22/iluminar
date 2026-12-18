import { describe, expect, it } from "vitest";
import { canonicalizeArticleUrl } from "@/modules/ingestion/url";

describe("canonicalizeArticleUrl", () => {
  it("removes tracking parameters and fragments", () => {
    expect(
      canonicalizeArticleUrl(
        "https://Example.COM/news/story/?utm_source=feed&b=2&a=1#section",
      ),
    ).toBe("https://example.com/news/story?a=1&b=2");
  });

  it("removes default ports and trailing slashes", () => {
    expect(
      canonicalizeArticleUrl("https://example.com:443/news/story/?b=2"),
    ).toBe("https://example.com/news/story?b=2");
  });

  it("rejects non-http protocols", () => {
    expect(() =>
      canonicalizeArticleUrl("javascript://example.com/article"),
    ).toThrow();
  });
});
