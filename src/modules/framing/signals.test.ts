import { describe, expect, it } from "vitest";
import { extractFramingSignals } from "@/modules/framing/signals";

describe("extractFramingSignals", () => {
  it("counts explainable headline and excerpt markers", () => {
    const signals = extractFramingSignals({
      title: 'SLAMMED: Senator "must resign" over P2B scandal?',
      excerpt:
        "The senator allegedly ignored warnings. Critics said the alleged deal was a disaster.",
    });
    expect(signals.availableMaterial).toBe("headline_and_excerpt");
    expect(signals.headline.isQuestion).toBe(true);
    expect(signals.headline.allCapsWords).toContain("SLAMMED");
    expect(signals.headline.quotedPhrases).toEqual(["must resign"]);
    expect(signals.headline.numbers).toEqual(["2"]);
    expect(signals.headline.loadedTerms).toEqual(
      expect.arrayContaining(["scandal", "slammed"]),
    );
    expect(signals.excerpt.hedgeTerms).toEqual(
      expect.arrayContaining(["alleged", "allegedly"]),
    );
    expect(signals.deterministicIntensity.score).toBeGreaterThan(30);
    expect(signals.deterministicIntensity.reasons.length).toBeGreaterThan(2);
  });

  it("marks headline-only material and stays bounded", () => {
    const signals = extractFramingSignals({
      title: "Committee schedules budget hearing",
      excerpt: null,
    });
    expect(signals.availableMaterial).toBe("headline_only");
    expect(signals.excerpt.wordCount).toBe(0);
    expect(signals.deterministicIntensity.score).toBeGreaterThanOrEqual(0);
    expect(signals.deterministicIntensity.score).toBeLessThanOrEqual(100);
  });
});
