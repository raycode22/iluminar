import { describe, expect, it } from "vitest";
import { assessMetadataCompleteness } from "@/modules/sources/metadata-completeness";

describe("source metadata completeness", () => {
  it("counts only supplied fields over a fixed denominator", () => {
    const result = assessMetadataCompleteness({
      publisherName: "Example News",
      canonicalDomain: "example.com.ph",
      language: [],
      website: null,
    });
    expect(result.denominator).toBe(13);
    expect(result.present).toEqual(["publisherName", "canonicalDomain"]);
    expect(result.missing).toContain("website");
    expect(result.missing).toContain("language");
    expect(result.score).toBeCloseTo(15.4, 1);
  });

  it("keeps missing metadata explicitly unknown and never a credibility claim", () => {
    const result = assessMetadataCompleteness({});
    expect(result.score).toBe(0);
    expect(result.missing).toHaveLength(13);
    expect(result.note).toContain("not editorial credibility");
  });
});
