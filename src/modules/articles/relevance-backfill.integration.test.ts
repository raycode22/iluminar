import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  articleRelevanceReviews,
  contentItems,
  entities,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  assessPhilippineRelevance,
  philippinesClassifierVersion,
} from "@/modules/providers/philippines-relevance";
import {
  clampRelevanceBackfillLimit,
  relevanceBackfillDefaultLimit,
  relevanceBackfillMaxLimit,
  runRelevanceBackfill,
} from "@/modules/articles/relevance-backfill";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

type TestDatabase = NonNullable<typeof testDb>;
type TestTransaction = Parameters<
  Parameters<TestDatabase["transaction"]>[0]
>[0];

class RollbackSignal extends Error {}

/**
 * Runs a test inside a transaction that is always rolled back. Pre-existing
 * content is neutralized inside the transaction so the backfill's global
 * oldest-first selection only sees records created by this test.
 */
async function withRollback(
  run: (tx: TestTransaction) => Promise<void>,
): Promise<void> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  try {
    await testDb.transaction(async (tx) => {
      await tx.update(contentItems).set({
        relevanceClassification: "confirmed",
        relevanceClassifierVersion: philippinesClassifierVersion,
      });
      await run(tx);
      throw new RollbackSignal();
    });
  } catch (error) {
    if (!(error instanceof RollbackSignal)) throw error;
  }
}

async function createEndpoint(
  tx: TestTransaction,
  publisherDomain = "relevance.example.ph",
): Promise<{ endpointId: string; publisherName: string }> {
  const suffix = randomUUID();
  const publisherName = `Fictional Relevance Source ${suffix}`;
  const [entity] = await tx
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: publisherName,
      canonicalDomain: publisherDomain,
    })
    .returning({ id: entities.id });
  const [endpoint] = await tx
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "web",
      endpointType: "rss_atom",
      url: `https://relevance-${suffix}.example/feed.xml`,
      feedVerificationStatus: "live_verified",
    })
    .returning({ id: sourceEndpoints.id });
  return { endpointId: endpoint.id, publisherName };
}

async function createItem(
  tx: TestTransaction,
  endpointId: string,
  overrides: Partial<typeof contentItems.$inferInsert> & {
    collectedAt: Date;
  },
): Promise<string> {
  const id = randomUUID();
  const [row] = await tx
    .insert(contentItems)
    .values({
      endpointId,
      canonicalUrl: `https://news.example/${id}`,
      title: "Senate of the Philippines committee reviews budget",
      fingerprint: id,
      extractionVersion: "test-extraction",
      ...overrides,
    })
    .returning({ id: contentItems.id });
  return row.id;
}

describe("relevance backfill limits", () => {
  it("clamps the operator limit to the supported range", () => {
    expect(clampRelevanceBackfillLimit(Number.NaN)).toBe(
      relevanceBackfillDefaultLimit,
    );
    expect(clampRelevanceBackfillLimit(0)).toBe(1);
    expect(clampRelevanceBackfillLimit(25)).toBe(25);
    expect(clampRelevanceBackfillLimit(500)).toBe(relevanceBackfillMaxLimit);
  });
});

integrationDescribe("relevance backfill", () => {
  it("selects oldest unclassified records within the limit and persists evidence", async () => {
    await withRollback(async (tx) => {
      const { endpointId, publisherName } = await createEndpoint(tx);
      const now = new Date("2026-12-20T00:00:00.000Z");
      const oldest = await createItem(tx, endpointId, {
        collectedAt: new Date("2026-12-01T00:00:00.000Z"),
        permittedExcerpt:
          "The hearing in Manila examined the Department of Health budget.",
        language: "en",
      });
      await createItem(tx, endpointId, {
        collectedAt: new Date("2026-12-02T00:00:00.000Z"),
      });
      await createItem(tx, endpointId, {
        collectedAt: new Date("2026-12-03T00:00:00.000Z"),
      });

      const result = await runRelevanceBackfill(tx, { limit: 2, now });

      expect(result.selected).toBe(2);
      expect(result.persisted).toBe(2);
      expect(result.outcomes).toHaveLength(2);
      expect(result.outcomes[0]).toMatchObject({
        contentItemId: oldest,
        status: "classified",
      });
      expect(result.counts.confirmed).toBe(2);

      const [stored] = await tx
        .select()
        .from(contentItems)
        .where(eq(contentItems.id, oldest));
      const expected = assessPhilippineRelevance({
        title: stored!.title,
        description: stored!.permittedExcerpt ?? undefined,
        url: stored!.canonicalUrl,
        publisherName,
        publisherDomain: "relevance.example.ph",
        language: stored!.language ?? undefined,
        providerCountry: "ph",
        now,
      });
      expect(stored).toMatchObject({
        relevanceClassification: expected.classification,
        relevanceConfidence: Math.round(expected.confidence * 100),
        relevanceClassifierVersion: philippinesClassifierVersion,
      });
      expect(stored!.relevanceEvidence).toEqual(expected.evidence);
    });
  });

  it("is idempotent once records are classified", async () => {
    await withRollback(async (tx) => {
      const { endpointId } = await createEndpoint(tx);
      for (let index = 0; index < 2; index += 1) {
        await createItem(tx, endpointId, {
          collectedAt: new Date(`2026-10-0${index + 1}T00:00:00.000Z`),
        });
      }

      const first = await runRelevanceBackfill(tx, { limit: 10 });
      expect(first.persisted).toBe(2);
      const second = await runRelevanceBackfill(tx, { limit: 10 });
      expect(second.selected).toBe(0);
      expect(second.persisted).toBe(0);
      expect(second.outcomes).toHaveLength(0);
    });
  });

  it("quarantines not_relevant records without deleting them", async () => {
    await withRollback(async (tx) => {
      const { endpointId } = await createEndpoint(tx, "foreign.example");
      const itemId = await createItem(tx, endpointId, {
        collectedAt: new Date("2026-11-01T00:00:00.000Z"),
        title: "Election results announced in France",
        permittedExcerpt:
          "Paris coalition negotiations continue after the vote.",
        language: "en",
      });

      const result = await runRelevanceBackfill(tx, { limit: 5 });

      expect(result.counts.not_relevant).toBe(1);
      expect(result.quarantined).toBe(1);
      expect(result.outcomes[0]).toMatchObject({
        contentItemId: itemId,
        classification: "not_relevant",
        quarantined: true,
      });
      const [stored] = await tx
        .select()
        .from(contentItems)
        .where(eq(contentItems.id, itemId));
      expect(stored).toBeDefined();
      expect(stored?.relevanceClassification).toBe("not_relevant");
    });
  });

  it("skips and reports records with a human relevance review", async () => {
    await withRollback(async (tx) => {
      const { endpointId } = await createEndpoint(tx);
      const itemId = await createItem(tx, endpointId, {
        collectedAt: new Date("2026-09-01T00:00:00.000Z"),
      });
      await tx.insert(articleRelevanceReviews).values({
        contentItemId: itemId,
        previousClassification: null,
        nextClassification: "confirmed",
        rationale: "Human review confirmed relevance for this test record.",
        methodologyVersion: "manual-relevance-review-v1",
        reviewerLabel: "user:test",
      });

      const result = await runRelevanceBackfill(tx, { limit: 5 });

      expect(result.selected).toBe(0);
      expect(result.counts.skippedReviewed).toBe(1);
      expect(result.outcomes).toEqual([
        {
          contentItemId: itemId,
          status: "skipped_reviewed",
          classification: null,
        },
      ]);
      const [stored] = await tx
        .select()
        .from(contentItems)
        .where(eq(contentItems.id, itemId));
      expect(stored?.relevanceClassification).toBeNull();
      expect(stored?.relevanceEvidence).toEqual([]);
    });
  });

  it("reclassifies only outdated classifier versions, honoring dry run", async () => {
    await withRollback(async (tx) => {
      const { endpointId } = await createEndpoint(tx);
      const outdated = await createItem(tx, endpointId, {
        collectedAt: new Date("2026-08-01T00:00:00.000Z"),
        relevanceClassification: "uncertain",
        relevanceClassifierVersion: "ph-relevance-v0",
        relevanceEvidence: [{ signal: "legacy", weight: 1 }],
      });
      const current = await createItem(tx, endpointId, {
        collectedAt: new Date("2026-08-02T00:00:00.000Z"),
        relevanceClassification: "confirmed",
        relevanceClassifierVersion: philippinesClassifierVersion,
      });

      const dryRun = await runRelevanceBackfill(tx, {
        limit: 5,
        reclassify: true,
        dryRun: true,
      });
      expect(dryRun.selected).toBe(1);
      expect(dryRun.persisted).toBe(0);
      const [unchanged] = await tx
        .select()
        .from(contentItems)
        .where(eq(contentItems.id, outdated));
      expect(unchanged?.relevanceClassifierVersion).toBe("ph-relevance-v0");

      const applied = await runRelevanceBackfill(tx, {
        limit: 5,
        reclassify: true,
      });
      expect(applied.selected).toBe(1);
      expect(applied.persisted).toBe(1);
      expect(applied.outcomes[0]).toMatchObject({
        contentItemId: outdated,
        status: "reclassified",
        previousClassification: "uncertain",
      });
      const [upgraded] = await tx
        .select()
        .from(contentItems)
        .where(eq(contentItems.id, outdated));
      expect(upgraded?.relevanceClassifierVersion).toBe(
        philippinesClassifierVersion,
      );
      expect(upgraded?.relevanceEvidence).not.toEqual([
        { signal: "legacy", weight: 1 },
      ]);
      const [untouched] = await tx
        .select()
        .from(contentItems)
        .where(eq(contentItems.id, current));
      expect(untouched?.relevanceClassification).toBe("confirmed");

      const repeat = await runRelevanceBackfill(tx, {
        limit: 5,
        reclassify: true,
      });
      expect(repeat.selected).toBe(0);
    });
  });
});

afterAll(async () => {
  await client?.end();
});
