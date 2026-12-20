import { describe, expect, it } from "vitest";
import {
  calculateCoverageShare,
  type CoverageShareObservation,
} from "@/modules/coverage/share";

const at = (iso: string) => new Date(iso);
const defaultTime = at("2026-12-01T00:00:00Z");

function observation(
  input: Partial<CoverageShareObservation> & { articleId: string },
): CoverageShareObservation {
  return { publishedAt: defaultTime, ...input };
}

describe("calculateCoverageShare", () => {
  it("handles an empty sample without inventing percentages", () => {
    const summary = calculateCoverageShare({ observations: [] });
    expect(summary.sampleLabel).toBe("Observed sample");
    expect(summary.denominator).toBe(0);
    expect(summary.window).toBeNull();
    expect(summary.uniquePublishers).toBe(0);
    expect(summary.publisherCounts).toEqual([]);
    expect(summary.unknownPublisher).toEqual({ observations: 0, share: null });
    expect(summary.concentration).toEqual({
      topPublisher: null,
      topPublisherShare: null,
      top3Share: null,
      publishersNeededFor50: null,
    });
    expect(summary.disclosure.denominator).toContain("observed sample");
    expect(summary.disclosure.denominator).toContain("No shares");
  });

  it("reports full share for a single publisher", () => {
    const summary = calculateCoverageShare({
      observations: [
        observation({ articleId: "a1", publisherName: "Publisher A" }),
        observation({ articleId: "a2", publisherName: "Publisher A" }),
      ],
    });
    expect(summary.denominator).toBe(2);
    expect(summary.uniquePublishers).toBe(1);
    expect(summary.publisherCounts[0]).toMatchObject({
      publisherName: "Publisher A",
      count: 2,
      share: 1,
    });
    expect(summary.concentration.topPublisherShare).toBe(1);
    expect(summary.concentration.top3Share).toBe(1);
    expect(summary.concentration.publishersNeededFor50).toBe(1);
  });

  it("orders tied publishers deterministically and discloses the denominator", () => {
    const summary = calculateCoverageShare({
      observations: [
        observation({ articleId: "a1", publisherName: "Publisher B" }),
        observation({ articleId: "a2", publisherName: "Publisher A" }),
        observation({ articleId: "a3", publisherName: "Publisher B" }),
        observation({ articleId: "a4", publisherName: "Publisher A" }),
        observation({ articleId: "c1", publisherName: "Publisher C" }),
        observation({ articleId: "d1", publisherName: "Publisher D" }),
      ],
    });
    expect(
      summary.publisherCounts.map((publisher) => publisher.publisherName),
    ).toEqual(["Publisher A", "Publisher B", "Publisher C", "Publisher D"]);
    expect(summary.publisherCounts.map((publisher) => publisher.share)).toEqual(
      [2 / 6, 2 / 6, 1 / 6, 1 / 6],
    );
    expect(summary.concentration.topPublisherShare).toBeCloseTo(2 / 6);
    expect(summary.concentration.top3Share).toBeCloseTo(5 / 6);
    expect(summary.concentration.publishersNeededFor50).toBe(2);
    expect(summary.disclosure.denominator).toContain("6 unique article");
  });

  it("counts unknown publisher observations separately without dropping them", () => {
    const summary = calculateCoverageShare({
      observations: [
        observation({ articleId: "a1", publisherName: "Publisher A" }),
        observation({ articleId: "u1" }),
        observation({ articleId: "u2", publisherName: "   " }),
        observation({ articleId: "u3", publisherId: null }),
      ],
    });
    expect(summary.denominator).toBe(4);
    expect(summary.uniquePublishers).toBe(1);
    expect(summary.unknownPublisher).toEqual({
      observations: 3,
      share: 0.75,
    });
    expect(summary.publisherCounts[0]?.share).toBe(0.25);
    expect(summary.disclosure.denominator).toContain("Unclassified publisher");
  });

  it("merges a publisher by id and falls back to a normalized name", () => {
    const summary = calculateCoverageShare({
      observations: [
        observation({
          articleId: "a1",
          publisherId: "publisher-1",
          publisherName: "First Name",
        }),
        observation({
          articleId: "a2",
          publisherId: "publisher-1",
          publisherName: "Other Name",
        }),
        observation({ articleId: "b1", publisherName: "  Name  Only " }),
      ],
    });
    expect(summary.uniquePublishers).toBe(2);
    expect(summary.publisherCounts[0]).toMatchObject({
      publisherKey: "id:publisher-1",
      count: 2,
    });
    expect(summary.publisherCounts[1]).toMatchObject({
      publisherKey: "name:name only",
      publisherName: "Name Only",
      count: 1,
    });
  });

  it("applies the window and deduplicates article observations", () => {
    const summary = calculateCoverageShare({
      window: {
        start: at("2026-12-01T00:00:00Z"),
        end: at("2026-12-02T00:00:00Z"),
      },
      observations: [
        observation({ articleId: "a1", publisherName: "Publisher A" }),
        observation({ articleId: "a1", publisherName: "Publisher A" }),
        observation({
          articleId: "old",
          publisherName: "Publisher A",
          publishedAt: at("2026-11-01T00:00:00Z"),
        }),
      ],
    });
    expect(summary.denominator).toBe(1);
    expect(summary.excluded).toEqual({
      duplicateObservations: 1,
      outsideWindow: 1,
    });
    expect(summary.window).toEqual({
      start: at("2026-12-01T00:00:00Z"),
      end: at("2026-12-02T00:00:00Z"),
    });
  });

  it("flags story-level absences only as observed sample disparities", () => {
    const summary = calculateCoverageShare({
      observations: [
        observation({
          articleId: "s1a",
          publisherName: "Publisher A",
          storyId: "story-1",
          storyTitle: "Story one",
        }),
        observation({
          articleId: "s2b",
          publisherName: "Publisher B",
          storyId: "story-2",
          storyTitle: "Story two",
        }),
        observation({
          articleId: "s2b2",
          publisherName: "Publisher B",
          storyId: "story-2",
          storyTitle: "Story two",
        }),
        observation({ articleId: "loose", publisherName: "Publisher C" }),
      ],
    });
    expect(summary.unassignedObservations).toBe(1);
    const storyOne = summary.stories.find(
      (story) => story.storyId === "story-1",
    );
    expect(storyOne).toMatchObject({
      storyTitle: "Story one",
      observationCount: 1,
      publisherCount: 1,
      publishersElsewhereCount: 2,
      observedDisparity: true,
      disparityLabel: "Observed sample disparity",
    });
    expect(
      storyOne?.absentPublishersElsewhere.map((entry) => entry.publisherName),
    ).toEqual(["Publisher B", "Publisher C"]);
    expect(storyOne?.disparityNote).toContain("not evidence of suppression");
    expect(storyOne?.disparityNote).toContain("Observed sample");
    expect(summary.disclosure.gaps).toContain("not evidence of suppression");
  });

  it("does not flag a story where every sample publisher is present", () => {
    const summary = calculateCoverageShare({
      observations: [
        observation({
          articleId: "a1",
          publisherName: "Publisher A",
          storyId: "story-1",
        }),
        observation({
          articleId: "b1",
          publisherName: "Publisher B",
          storyId: "story-1",
        }),
      ],
    });
    expect(summary.stories).toHaveLength(1);
    expect(summary.stories[0]?.observedDisparity).toBe(false);
    expect(summary.stories[0]?.absentPublishersElsewhere).toEqual([]);
  });
});
