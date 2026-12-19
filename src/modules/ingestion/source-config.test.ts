import { describe, expect, it } from "vitest";
import {
  normalizeFeedEndpointUrl,
  normalizeSourceFeedConfig,
} from "@/modules/ingestion/source-config";

describe("feed endpoint normalization", () => {
  it("preserves a meaningful trailing slash on feed paths", () => {
    expect(normalizeFeedEndpointUrl("https://example.com/feed/")).toBe(
      "https://example.com/feed/",
    );
    expect(normalizeFeedEndpointUrl("https://example.com/feed")).toBe(
      "https://example.com/feed",
    );
  });

  it("removes fragments, default ports, and host case differences", () => {
    expect(
      normalizeFeedEndpointUrl("HTTPS://Example.COM:443/rss.xml#latest"),
    ).toBe("https://example.com/rss.xml");
    expect(normalizeFeedEndpointUrl("http://example.com:80/feed")).toBe(
      "http://example.com/feed",
    );
  });

  it("rejects non-HTTP schemes and embedded credentials", () => {
    expect(() => normalizeFeedEndpointUrl("file:///etc/passwd")).toThrow();
    expect(() =>
      normalizeFeedEndpointUrl("https://user:secret@example.com/feed"),
    ).toThrow();
  });

  it("keeps feed paths exact when validating a full source configuration", () => {
    const config = normalizeSourceFeedConfig({
      ownerEntityId: "9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
      url: "https://www.officialgazette.gov.ph/feed/",
      termsReviewed: false,
    });
    expect(config.url).toBe("https://www.officialgazette.gov.ph/feed/");
    expect(config.pollIntervalSeconds).toBe(3600);
  });
});
