import { describe, expect, it } from "vitest";
import {
  editorialOrientationCategories,
  orientationBucketMap,
} from "@/domain/media-intelligence";
import {
  syntheticArticles,
  syntheticClaim,
  syntheticFramingObservations,
  syntheticOwnershipIllustration,
  syntheticSources,
  syntheticStories,
} from "@/fixtures/synthetic-media";
import { getSyntheticArticles } from "@/fixtures/synthetic-demo-data";

describe("media intelligence fixtures", () => {
  it("preserves the five umbrellas and separate mixed/unclassified states", () => {
    expect(editorialOrientationCategories).toHaveLength(6);
    expect(orientationBucketMap.grassroots_progressive_left).toBe(
      "grassroots_watchdog",
    );
    expect(orientationBucketMap.opposition_administration_critical).toBe(
      "grassroots_watchdog",
    );
    expect(orientationBucketMap.institutional_corporate_center).toBe(
      "institutional_corporate",
    );
    expect(orientationBucketMap.establishment_pro_administration).toBe(
      "establishment_factional",
    );
    expect(orientationBucketMap.populist_factional_partisan).toBe(
      "establishment_factional",
    );
    expect(orientationBucketMap.mixed_issue_dependent).toBeNull();
    expect(
      syntheticSources.some(
        (source) => source.orientationState === "unclassified",
      ),
    ).toBe(true);
    expect(
      syntheticSources.some(
        (source) => source.orientationState === "under_review",
      ),
    ).toBe(true);
  });

  it("keeps every article linked to a fictional story and source", () => {
    const storyIds = new Set(syntheticStories.map((story) => story.id));
    const sourceIds = new Set(syntheticSources.map((source) => source.id));

    for (const article of syntheticArticles) {
      expect(article.synthetic).toBe(true);
      expect(storyIds.has(article.storyId)).toBe(true);
      expect(sourceIds.has(article.sourceId)).toBe(true);
      expect(article.canonicalUrl).toContain(".example");
      expect(getSyntheticArticles(article.storyId)).toContainEqual(article);
    }

    expect(syntheticArticles.some((article) => !article.eligible)).toBe(true);
  });

  it("keeps framing, ownership, and claim fixtures synthetic and unresolved", () => {
    expect(
      syntheticFramingObservations.every(
        (observation) => observation.synthetic,
      ),
    ).toBe(true);
    expect(syntheticOwnershipIllustration.relationship.synthetic).toBe(true);
    expect(syntheticOwnershipIllustration.relationship.status).toContain(
      "Not assessed",
    );
    expect(syntheticClaim.synthetic).toBe(true);
    expect(syntheticClaim.status).toBe("unresolved");
  });
});
