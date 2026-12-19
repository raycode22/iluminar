// Synthetic demonstration fixtures. Every identifier, publisher, place, event,
// relationship, and evidence reference here is fictional. Never ingest these
// into production tables or mix them into real coverage analytics.

import { coverageRecordSchema } from "@/domain/coverage";
import {
  syntheticArticles,
  syntheticSources,
  syntheticStories,
} from "@/fixtures/synthetic-media";

export const syntheticCoverageWindow = {
  start: "2026-04-03T00:00:00.000Z",
  end: "2026-04-05T00:00:00.000Z",
} as const;

const sourceById = new Map(
  syntheticSources.map((source) => [source.id, source]),
);

export function getSyntheticCoverageRecords(storyId: string) {
  return coverageRecordSchema.array().parse(
    syntheticArticles
      .filter((article) => article.storyId === storyId)
      .map((article) => {
        const source = sourceById.get(article.sourceId);
        if (!source) {
          throw new Error(
            `Synthetic article references unknown source ${article.sourceId}`,
          );
        }
        return {
          articleId: article.id,
          storyId: article.storyId,
          sourceId: article.sourceId,
          publisherId: article.publisherId,
          sourceRoles: source.sourceRoles,
          contentRole: article.contentRole,
          orientationState: source.orientationState,
          orientationCategory: source.orientationCategory ?? null,
          publishedAt: article.publishedAt,
          eligible: article.eligible,
          exclusionReason: article.exclusionReason,
        };
      }),
  );
}

export function getSyntheticStory(storyId: string) {
  return syntheticStories.find((story) => story.id === storyId);
}

export function getSyntheticArticles(storyId: string) {
  return syntheticArticles.filter((article) => article.storyId === storyId);
}

export function getSyntheticSource(sourceId: string) {
  return sourceById.get(sourceId);
}

export function requireSyntheticSource(sourceId: string) {
  const source = getSyntheticSource(sourceId);
  if (!source) {
    throw new Error(`Unknown source in synthetic fixture: ${sourceId}`);
  }
  return source;
}
