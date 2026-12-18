import { describe, expect, it } from "vitest";
import {
  calculateObservedCoverage,
  evaluateCoverageGap,
  type CoverageGapPolicy,
  type CoverageRecord,
} from "@/domain/coverage";

const window = {
  start: "2026-04-03T00:00:00.000Z",
  end: "2026-04-05T00:00:00.000Z",
};

function item(
  overrides: Partial<CoverageRecord> & Pick<CoverageRecord, "articleId">,
): CoverageRecord {
  const { articleId, ...provided } = overrides;
  return {
    storyId: "story-1",
    sourceId: "source-1",
    publisherId: "publisher-1",
    sourceRoles: [{ role: "news_publisher", reviewStatus: "reviewed" }],
    contentRole: "journalism_reporting",
    orientationState: "category_assigned",
    orientationCategory: "grassroots_progressive_left",
    publishedAt: "2026-04-03T08:00:00.000Z",
    eligible: true,
    ...provided,
    articleId,
  };
}

describe("calculateObservedCoverage", () => {
  it("maps categories and discloses unique counts and exclusions", () => {
    const records = [
      item({ articleId: "a1" }),
      item({
        articleId: "a2",
        sourceId: "source-2",
        publisherId: "publisher-2",
        orientationCategory: "institutional_corporate_center",
      }),
      item({
        articleId: "a3",
        sourceId: "source-3",
        publisherId: "publisher-3",
        orientationState: "unclassified",
        orientationCategory: null,
      }),
      item({
        articleId: "a4",
        sourceId: "source-4",
        publisherId: "publisher-4",
        orientationState: "under_review",
        orientationCategory: null,
      }),
      item({ articleId: "a1" }),
      item({
        articleId: "a5",
        publishedAt: "2026-04-06T08:00:00.000Z",
      }),
      item({
        articleId: "a6",
        eligible: false,
        exclusionReason: "Not about the clustered event",
      }),
    ];

    const result = calculateObservedCoverage({
      storyId: "story-1",
      methodologyVersion: "coverage-counts-test-v1",
      items: records,
      window,
    });

    expect(result.denominator).toBe(4);
    expect(result.numeratorByBucket).toEqual({
      grassroots_watchdog: 1,
      institutional_corporate: 1,
      establishment_factional: 0,
    });
    expect(result.uniquePublisherCount).toBe(4);
    expect(result.uniqueSourceCount).toBe(4);
    expect(result.stateCounts.unclassified).toBe(1);
    expect(result.stateCounts.under_review).toBe(1);
    expect(result.percentages).toBeNull();
    expect(result.sufficiency).toBe("not_configured");
    expect(result.exclusions).toEqual(
      expect.arrayContaining([
        { reason: "duplicate_record", count: 1 },
        { reason: "outside_time_window", count: 1 },
        { reason: "Not about the clustered event", count: 1 },
      ]),
    );
  });

  it("shows percentages only when the explicit policy is satisfied", () => {
    const records = [
      item({ articleId: "a1" }),
      item({
        articleId: "a2",
        sourceId: "source-2",
        publisherId: "publisher-2",
        orientationCategory: "institutional_corporate_center",
      }),
      item({
        articleId: "a3",
        sourceId: "source-3",
        publisherId: "publisher-3",
        orientationState: "unclassified",
        orientationCategory: null,
      }),
    ];

    const sufficientResult = calculateObservedCoverage({
      storyId: "story-1",
      methodologyVersion: "coverage-counts-test-v1",
      items: records,
      window,
      sufficiencyPolicy: {
        methodologyVersion: "reviewed-demo-policy-v1",
        minimumItems: 3,
        minimumPublishers: 3,
        minimumClassificationCoverage: 0.6,
      },
    });
    expect(sufficientResult.sufficiency).toBe("sufficient");
    expect(sufficientResult.methodologyVersion).toBe("coverage-counts-test-v1");
    expect(sufficientResult.percentages?.grassroots_watchdog).toBeCloseTo(
      33.333,
      2,
    );
    expect(sufficientResult.percentages?.unclassified).toBeCloseTo(33.333, 2);

    const insufficientResult = calculateObservedCoverage({
      storyId: "story-1",
      methodologyVersion: "coverage-counts-test-v1",
      items: records,
      window,
      sufficiencyPolicy: {
        methodologyVersion: "reviewed-demo-policy-v1",
        minimumItems: 4,
        minimumPublishers: 3,
        minimumClassificationCoverage: 0.6,
      },
    });
    expect(insufficientResult.sufficiency).toBe("insufficient");
    expect(insufficientResult.percentages).toBeNull();
  });

  it("does not let an out-of-window duplicate hide an in-window article", () => {
    const result = calculateObservedCoverage({
      storyId: "story-1",
      methodologyVersion: "coverage-counts-test-v1",
      items: [
        item({
          articleId: "same-article",
          publishedAt: "2026-04-06T08:00:00.000Z",
        }),
        item({ articleId: "same-article" }),
      ],
      window,
    });

    expect(result.denominator).toBe(1);
    expect(result.exclusions).toEqual([
      { reason: "outside_time_window", count: 1 },
    ]);
  });

  it("excludes government primary-information records from newsroom coverage", () => {
    const result = calculateObservedCoverage({
      storyId: "story-1",
      methodologyVersion: "coverage-counts-test-v1",
      items: [
        item({ articleId: "news-report" }),
        item({
          articleId: "official-release",
          sourceId: "agency-endpoint",
          publisherId: "agency-entity",
          sourceRoles: [
            {
              role: "official_data_public_information_agency",
              reviewStatus: "reviewed",
            },
          ],
          contentRole: "official_statistical_release",
          orientationState: "unclassified",
          orientationCategory: null,
        }),
      ],
      window,
    });

    expect(result.denominator).toBe(1);
    expect(result.uniquePublisherCount).toBe(1);
    expect(result.exclusions).toEqual([
      { reason: "not_independent_newsroom_coverage", count: 1 },
    ]);
  });

  it("rejects mismatched classification states and missing exclusion reasons", () => {
    expect(() =>
      calculateObservedCoverage({
        storyId: "story-1",
        methodologyVersion: "coverage-counts-test-v1",
        items: [
          item({
            articleId: "invalid",
            orientationState: "unclassified",
          }),
        ],
        window,
      }),
    ).toThrow();

    expect(() =>
      calculateObservedCoverage({
        storyId: "story-1",
        methodologyVersion: "coverage-counts-test-v1",
        items: [item({ articleId: "excluded", eligible: false })],
        window,
      }),
    ).toThrow();
  });
});

describe("evaluateCoverageGap", () => {
  const policy: CoverageGapPolicy = {
    gapType: "establishment",
    methodologyVersion: "reviewed-gap-policy-v1",
    window,
    referenceSourceIds: ["reference-1"],
    comparisonSourceIds: ["comparison-1"],
    baseline: {
      referenceArticleCount: 10,
      comparisonArticleCount: 8,
      description: "Synthetic baseline for the unit test.",
      sourceReferences: ["synthetic-baseline-record"],
    },
    thresholdPolicy: {
      minimumObservedReferenceArticles: 4,
      maximumObservedToBaselineRatio: 0.5,
    },
    sourceSetComplete: false,
  };

  it("does not evaluate a gap without a documented policy", () => {
    expect(
      evaluateCoverageGap({ storyId: "story-1", items: [] }),
    ).toMatchObject({ status: "not_configured" });
  });

  it("marks qualifying observations provisional when source coverage is incomplete", () => {
    const records = [
      ...Array.from({ length: 4 }, (_, index) =>
        item({
          articleId: `ref-${index}`,
          sourceId: "reference-1",
        }),
      ),
      item({
        articleId: "comparison",
        sourceId: "comparison-1",
      }),
    ];

    expect(
      evaluateCoverageGap({
        storyId: "story-1",
        items: records,
        policy,
      }),
    ).toMatchObject({
      status: "provisional_candidate",
      observedReferenceCount: 4,
      observedComparisonCount: 1,
      sourceSetComplete: false,
    });
  });

  it("does not produce a candidate below the configured minimum evidence", () => {
    const result = evaluateCoverageGap({
      storyId: "story-1",
      items: [item({ articleId: "ref", sourceId: "reference-1" })],
      policy,
    });
    expect(result.status).toBe("not_evaluable");
  });
});
