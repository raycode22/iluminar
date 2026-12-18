import { describe, expect, it } from "vitest";
import { evaluateRobotsTxt } from "@/modules/ingestion/robots";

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
});
