import { describe, expect, it } from "vitest";
import { evaluateRobotsTxt, parseRobotsTxt } from "@/modules/ingestion/robots";

describe("robots.txt evaluation", () => {
  it("allows a feed with no matching disallow rule", () => {
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nDisallow:",
        "https://example.com/feed.xml",
      ).allowed,
    ).toBe(true);
  });

  it("blocks a matching disallow rule", () => {
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nDisallow: /feed",
        "https://example.com/feed.xml",
      ).allowed,
    ).toBe(false);
  });

  it("allows a more-specific allow rule", () => {
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nDisallow: /feed\nAllow: /feed/public",
        "https://example.com/feed/public.xml",
      ).allowed,
    ).toBe(true);
  });

  it("uses the most specific matching agent group instead of the wildcard group", () => {
    const policy = [
      "User-agent: *",
      "Disallow: /",
      "User-agent: Iluminar-News-Intelligence",
      "Disallow: /private",
      "Allow: /feed",
    ].join("\n");

    expect(
      evaluateRobotsTxt(policy, "https://example.com/feed.xml").allowed,
    ).toBe(true);
    expect(
      evaluateRobotsTxt(policy, "https://example.com/private").allowed,
    ).toBe(false);
    expect(evaluateRobotsTxt(policy, "https://example.com/other").allowed).toBe(
      true,
    );
  });

  it("combines repeated matching groups and selects the longest agent token", () => {
    const policy = [
      "User-agent: Iluminar",
      "Disallow: /general",
      "User-agent: Iluminar-News-Intelligence",
      "Disallow: /private",
      "User-agent: Iluminar-News-Intelligence",
      "Disallow: /secret",
    ].join("\n");

    expect(
      evaluateRobotsTxt(policy, "https://example.com/general").allowed,
    ).toBe(true);
    expect(
      evaluateRobotsTxt(policy, "https://example.com/secret").allowed,
    ).toBe(false);
  });

  it("applies wildcard and end-anchor matching to path and query", () => {
    const policy = ["User-agent: *", "Disallow: /search/*?preview=1$"].join(
      "\n",
    );

    expect(
      evaluateRobotsTxt(policy, "https://example.com/search/story?preview=1")
        .allowed,
    ).toBe(false);
    expect(
      evaluateRobotsTxt(
        policy,
        "https://example.com/search/story?preview=1&full=1",
      ).allowed,
    ).toBe(true);
  });

  it("prefers Allow when matching rules have equal specificity", () => {
    const policy = ["User-agent: *", "Disallow: /feed", "Allow: /feed"].join(
      "\n",
    );

    expect(evaluateRobotsTxt(policy, "https://example.com/feed").allowed).toBe(
      true,
    );
  });

  it("supports Crawl-delay and takes the strictest matching value", () => {
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nCrawl-delay: 5\nDisallow: /private",
        "https://example.com/feed",
      ),
    ).toEqual({ allowed: true, crawlDelaySeconds: 5 });
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nCrawl-delay: 2\nUser-agent: Iluminar-News-Intelligence\nCrawl-delay: 10",
        "https://example.com/feed",
      ),
    ).toEqual({ allowed: true, crawlDelaySeconds: 10 });
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nCrawl-delay: ten",
        "https://example.com/feed",
      ),
    ).toMatchObject({ allowed: false, malformed: true });
  });

  it("fails closed for malformed rules and unsupported extensions", () => {
    expect(parseRobotsTxt("Disallow: /private").ok).toBe(false);
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nDisaallow: /private",
        "https://example.com/feed",
      ),
    ).toMatchObject({ allowed: false, malformed: true });
    expect(
      evaluateRobotsTxt(
        "User-agent: *\nRequest-rate: 1/5\nDisallow: /private",
        "https://example.com/feed",
      ),
    ).toMatchObject({ allowed: false, malformed: true });
  });
});
