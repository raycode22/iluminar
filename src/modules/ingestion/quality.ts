export type IngestionRunSummary = {
  status: string;
  itemsSeen: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsRejected: number;
  duplicatesFound: number;
  httpStatus: number | null;
  errorCode: string | null;
  startedAt: Date;
  completedAt: Date | null;
};

export type IngestionQualityInput = {
  runs: IngestionRunSummary[];
  windowStart: Date;
  windowEnd: Date;
  uniquePersistedArticles: number;
  providerObservations: number;
  missingOriginalUrls: number;
  missingPublishedDates: number;
  invalidRecords: number;
  relevance: Record<string, number>;
  provenanceWithPublisher: number;
  provenanceTotal: number;
};

export type IngestionQualityMetrics = {
  window: { start: string; end: string };
  collectionAttempts: number;
  successfulRuns: number;
  failedRuns: number;
  discoveredEntries: number;
  persistedUniqueArticles: number;
  providerObservations: number;
  duplicateObservations: number;
  rejectedEntries: number;
  missingOriginalUrls: number;
  missingPublishedDates: number;
  invalidRecords: number;
  unresolvedEntries: number;
  relevanceDistribution: Record<string, number>;
  attributionCompleteness: number | null;
  duplicateRate: number | null;
  uniqueArticleRate: number | null;
  denominators: Record<string, string>;
};

export function calculateIngestionQuality(
  input: IngestionQualityInput,
): IngestionQualityMetrics {
  const inWindow = input.runs.filter(
    (run) =>
      run.startedAt >= input.windowStart && run.startedAt <= input.windowEnd,
  );
  const discoveredEntries = inWindow.reduce(
    (total, run) => total + run.itemsSeen,
    0,
  );
  const duplicateObservations = inWindow.reduce(
    (total, run) => total + run.duplicatesFound,
    0,
  );
  const rejectedEntries = inWindow.reduce(
    (total, run) => total + run.itemsRejected,
    0,
  );
  const successfulRuns = inWindow.filter((run) =>
    ["succeeded", "partial"].includes(run.status),
  ).length;
  const failedRuns = inWindow.filter((run) => run.status === "failed").length;
  return {
    window: {
      start: input.windowStart.toISOString(),
      end: input.windowEnd.toISOString(),
    },
    collectionAttempts: inWindow.length,
    successfulRuns,
    failedRuns,
    discoveredEntries,
    persistedUniqueArticles: input.uniquePersistedArticles,
    providerObservations: input.providerObservations,
    duplicateObservations,
    rejectedEntries,
    missingOriginalUrls: input.missingOriginalUrls,
    missingPublishedDates: input.missingPublishedDates,
    invalidRecords: input.invalidRecords,
    unresolvedEntries: input.missingOriginalUrls + input.invalidRecords,
    relevanceDistribution: input.relevance,
    attributionCompleteness:
      input.provenanceTotal === 0
        ? null
        : Math.round(
            (input.provenanceWithPublisher / input.provenanceTotal) * 1000,
          ) / 10,
    duplicateRate:
      discoveredEntries === 0
        ? null
        : Math.round((duplicateObservations / discoveredEntries) * 1000) / 10,
    uniqueArticleRate:
      discoveredEntries === 0
        ? null
        : Math.round(
            (input.uniquePersistedArticles / discoveredEntries) * 1000,
          ) / 10,
    denominators: {
      collectionAttempts: "ingestion runs in the stated window",
      successfulRuns: "ingestion runs in the stated window",
      failedRuns: "ingestion runs in the stated window",
      discoveredEntries: "feed entries and provider results in the window",
      persistedUniqueArticles: "distinct canonical article URLs",
      providerObservations: "provider provenance records, not unique articles",
      duplicateObservations: "entries matching an existing article identity",
      rejectedEntries: "entries rejected by relevance or provider validation",
      attributionCompleteness:
        "provider provenance records with a publisher name",
      duplicateRate: "duplicate observations / discovered entries",
      uniqueArticleRate: "persisted unique articles / discovered entries",
    },
  };
}
