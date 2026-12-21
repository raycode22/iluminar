import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/server/db/schema";
import {
  articleRelevanceReviews,
  contentItems,
  entities,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  assessPhilippineRelevance,
  philippineRelevanceClassifications,
  philippinesClassifierVersion,
  type PhilippineRelevanceClassification,
} from "@/modules/providers/philippines-relevance";

type Database = PostgresJsDatabase<typeof schema>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * The query surface shared by a database handle and a transaction, so the
 * backfill can run inside a caller-owned transaction when needed.
 */
export type RelevanceBackfillDatabase = Pick<Transaction, "select" | "update">;

export const relevanceBackfillDefaultLimit = 10;
export const relevanceBackfillMaxLimit = 50;
const defaultPageSize = 100;

export type RelevanceBackfillMode = "unclassified" | "reclassify";

export type RelevanceBackfillOptions = {
  limit?: number;
  reclassify?: boolean;
  dryRun?: boolean;
  now?: Date;
  pageSize?: number;
};

export type RelevanceBackfillOutcome =
  | {
      contentItemId: string;
      status: "classified" | "reclassified";
      classification: PhilippineRelevanceClassification;
      previousClassification: string | null;
      confidence: number;
      classifierVersion: string;
      quarantined: boolean;
      persisted: boolean;
    }
  | {
      contentItemId: string;
      status: "skipped_reviewed";
      classification: string | null;
    }
  | {
      contentItemId: string;
      status: "unchanged";
    };

export type RelevanceBackfillCounts = Record<
  PhilippineRelevanceClassification,
  number
> & {
  skippedReviewed: number;
  unchanged: number;
};

export type RelevanceBackfillResult = {
  mode: RelevanceBackfillMode;
  dryRun: boolean;
  limit: number;
  selected: number;
  persisted: number;
  quarantined: number;
  outcomes: RelevanceBackfillOutcome[];
  counts: RelevanceBackfillCounts;
};

type Candidate = {
  id: string;
  title: string;
  canonicalUrl: string;
  permittedExcerpt: string | null;
  language: string | null;
  relevanceClassification: string | null;
  relevanceClassifierVersion: string | null;
  collectedAt: Date;
  publisherName: string;
  publisherDomain: string | null;
};

export function clampRelevanceBackfillLimit(limit: number): number {
  if (!Number.isFinite(limit)) return relevanceBackfillDefaultLimit;
  return Math.max(1, Math.min(relevanceBackfillMaxLimit, Math.trunc(limit)));
}

function emptyCounts(): RelevanceBackfillCounts {
  const counts = {
    skippedReviewed: 0,
    unchanged: 0,
  } as RelevanceBackfillCounts;
  for (const classification of philippineRelevanceClassifications) {
    counts[classification] = 0;
  }
  return counts;
}

function selectionFilter(mode: RelevanceBackfillMode) {
  return mode === "unclassified"
    ? isNull(contentItems.relevanceClassification)
    : and(
        isNotNull(contentItems.relevanceClassification),
        sql`${contentItems.relevanceClassifierVersion} is distinct from ${philippinesClassifierVersion}`,
      );
}

/**
 * Walks stored content items oldest first, skipping records a human has
 * reviewed, until `limit` eligible records are collected.
 */
async function selectCandidates(
  database: RelevanceBackfillDatabase,
  input: {
    mode: RelevanceBackfillMode;
    limit: number;
    pageSize: number;
  },
): Promise<{ selected: Candidate[]; reviewed: Candidate[] }> {
  const selected: Candidate[] = [];
  const reviewed: Candidate[] = [];
  let cursor: { collectedAt: Date; id: string } | null = null;

  for (;;) {
    if (selected.length >= input.limit) break;
    const rows: Candidate[] = await database
      .select({
        id: contentItems.id,
        title: contentItems.title,
        canonicalUrl: contentItems.canonicalUrl,
        permittedExcerpt: contentItems.permittedExcerpt,
        language: contentItems.language,
        relevanceClassification: contentItems.relevanceClassification,
        relevanceClassifierVersion: contentItems.relevanceClassifierVersion,
        collectedAt: contentItems.collectedAt,
        publisherName: entities.canonicalName,
        publisherDomain: entities.canonicalDomain,
      })
      .from(contentItems)
      .innerJoin(
        sourceEndpoints,
        eq(contentItems.endpointId, sourceEndpoints.id),
      )
      .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
      .where(
        and(
          selectionFilter(input.mode),
          cursor
            ? sql`(${contentItems.collectedAt}, ${contentItems.id}) > (${cursor.collectedAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(asc(contentItems.collectedAt), asc(contentItems.id))
      .limit(input.pageSize);

    if (rows.length === 0) break;

    const reviewRows = await database
      .select({ contentItemId: articleRelevanceReviews.contentItemId })
      .from(articleRelevanceReviews)
      .where(
        inArray(
          articleRelevanceReviews.contentItemId,
          rows.map((row) => row.id),
        ),
      );
    const reviewedIds = new Set(reviewRows.map((row) => row.contentItemId));

    for (const row of rows) {
      if (reviewedIds.has(row.id)) {
        reviewed.push(row);
        continue;
      }
      if (selected.length < input.limit) selected.push(row);
    }

    if (rows.length < input.pageSize) break;
    const last = rows[rows.length - 1]!;
    cursor = { collectedAt: last.collectedAt, id: last.id };
  }

  return { selected, reviewed };
}

/**
 * Bounded, idempotent relevance backfill over stored content items.
 *
 * Default mode fills only NULL classifications. `reclassify` targets records
 * whose classifier version predates the current classifier. Records with any
 * human relevance review are skipped and reported. `not_relevant` results stay
 * stored as quarantined records; nothing is deleted.
 */
export async function runRelevanceBackfill(
  database: RelevanceBackfillDatabase,
  options: RelevanceBackfillOptions = {},
): Promise<RelevanceBackfillResult> {
  const mode: RelevanceBackfillMode = options.reclassify
    ? "reclassify"
    : "unclassified";
  const dryRun = Boolean(options.dryRun);
  const limit = clampRelevanceBackfillLimit(
    options.limit ?? relevanceBackfillDefaultLimit,
  );
  const pageSize = Math.max(1, options.pageSize ?? defaultPageSize);
  const now = options.now ?? new Date();

  const { selected, reviewed } = await selectCandidates(database, {
    mode,
    limit,
    pageSize,
  });

  const counts = emptyCounts();
  const outcomes: RelevanceBackfillOutcome[] = reviewed.map((row) => ({
    contentItemId: row.id,
    status: "skipped_reviewed",
    classification: row.relevanceClassification,
  }));
  counts.skippedReviewed = reviewed.length;
  let persisted = 0;
  let quarantined = 0;

  for (const candidate of selected) {
    const assessment = assessPhilippineRelevance({
      title: candidate.title,
      description: candidate.permittedExcerpt ?? undefined,
      url: candidate.canonicalUrl,
      publisherName: candidate.publisherName,
      publisherDomain: candidate.publisherDomain,
      language: candidate.language ?? undefined,
      providerCountry: "ph",
      now,
    });
    counts[assessment.classification] += 1;
    const isQuarantined = assessment.classification === "not_relevant";

    if (!dryRun) {
      const updated = await database
        .update(contentItems)
        .set({
          relevanceClassification: assessment.classification,
          relevanceConfidence: Math.round(assessment.confidence * 100),
          relevanceClassifierVersion: assessment.classifierVersion,
          relevanceEvidence: assessment.evidence.map((item) => ({ ...item })),
        })
        .where(
          and(
            eq(contentItems.id, candidate.id),
            selectionFilter(mode),
            sql`not exists (select 1 from ${articleRelevanceReviews} where ${articleRelevanceReviews.contentItemId} = ${contentItems.id})`,
          ),
        )
        .returning({ id: contentItems.id });
      if (updated.length === 0) {
        counts.unchanged += 1;
        outcomes.push({
          contentItemId: candidate.id,
          status: "unchanged",
        });
        continue;
      }
      persisted += 1;
      if (isQuarantined) quarantined += 1;
    }

    outcomes.push({
      contentItemId: candidate.id,
      status: mode === "reclassify" ? "reclassified" : "classified",
      classification: assessment.classification,
      previousClassification: candidate.relevanceClassification,
      confidence: assessment.confidence,
      classifierVersion: assessment.classifierVersion,
      quarantined: isQuarantined,
      persisted: !dryRun,
    });
  }

  return {
    mode,
    dryRun,
    limit,
    selected: selected.length,
    persisted,
    quarantined,
    outcomes,
    counts,
  };
}
