import { describe, expect, it } from "vitest";
import { calculateIngestionQuality } from "@/modules/ingestion/quality";

const windowStart = new Date("2026-12-19T00:00:00.000Z");
const windowEnd = new Date("2026-12-20T00:00:00.000Z");

describe("ingestion quality metrics", () => {
  it("keeps provider observations distinct from unique articles", () => {
    const metrics = calculateIngestionQuality({
      windowStart,
      windowEnd,
      uniquePersistedArticles: 12,
      providerObservations: 30,
      missingOriginalUrls: 5,
      missingPublishedDates: 2,
      invalidRecords: 1,
      relevance: { confirmed: 3, probable: 4, uncertain: 2, not_relevant: 3 },
      provenanceWithPublisher: 27,
      provenanceTotal: 30,
      runs: [
        {
          status: "succeeded",
          itemsSeen: 20,
          itemsCreated: 8,
          itemsUpdated: 1,
          itemsRejected: 2,
          duplicatesFound: 9,
          httpStatus: 200,
          errorCode: null,
          startedAt: new Date("2026-12-19T08:00:00.000Z"),
          completedAt: new Date("2026-12-19T08:01:00.000Z"),
        },
        {
          status: "failed",
          itemsSeen: 0,
          itemsCreated: 0,
          itemsUpdated: 0,
          itemsRejected: 0,
          duplicatesFound: 0,
          httpStatus: 503,
          errorCode: "PROVIDER_HTTP_ERROR",
          startedAt: new Date("2026-12-19T09:00:00.000Z"),
          completedAt: null,
        },
        {
          status: "succeeded",
          itemsSeen: 10,
          itemsCreated: 4,
          itemsUpdated: 0,
          itemsRejected: 1,
          duplicatesFound: 5,
          httpStatus: 200,
          errorCode: null,
          startedAt: new Date("2026-12-18T09:00:00.000Z"),
          completedAt: new Date("2026-12-18T09:01:00.000Z"),
        },
      ],
    });
    expect(metrics.collectionAttempts).toBe(2);
    expect(metrics.successfulRuns).toBe(1);
    expect(metrics.failedRuns).toBe(1);
    expect(metrics.discoveredEntries).toBe(20);
    expect(metrics.persistedUniqueArticles).toBe(12);
    expect(metrics.providerObservations).toBe(30);
    expect(metrics.duplicateRate).toBe(45);
    expect(metrics.uniqueArticleRate).toBe(60);
    expect(metrics.attributionCompleteness).toBe(90);
    expect(metrics.unresolvedEntries).toBe(6);
  });

  it("reports unknown rates instead of dividing by zero", () => {
    const metrics = calculateIngestionQuality({
      windowStart,
      windowEnd,
      uniquePersistedArticles: 0,
      providerObservations: 0,
      missingOriginalUrls: 0,
      missingPublishedDates: 0,
      invalidRecords: 0,
      relevance: {},
      provenanceWithPublisher: 0,
      provenanceTotal: 0,
      runs: [],
    });
    expect(metrics.duplicateRate).toBeNull();
    expect(metrics.uniqueArticleRate).toBeNull();
    expect(metrics.attributionCompleteness).toBeNull();
  });
});
