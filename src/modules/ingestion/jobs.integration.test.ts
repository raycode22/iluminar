import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import {
  claimDueIngestionJobs,
  claimIngestionJob,
  enqueueIngestionJob,
  finishIngestionJob,
  startIngestionJob,
} from "@/modules/ingestion/jobs";
import * as schema from "@/server/db/schema";
import { entities, sourceEndpoints } from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

integrationDescribe("persistent ingestion jobs", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("is idempotent, fenced, source-serialized, and retryable with backoff", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");

    const testId = randomUUID();
    const [entity] = await testDb
      .insert(entities)
      .values({
        entityType: "publisher",
        canonicalName: `Job Integration Source ${testId}`,
      })
      .returning({ id: entities.id });
    const [endpoint] = await testDb
      .insert(sourceEndpoints)
      .values({
        ownerEntityId: entity.id,
        platform: "web",
        endpointType: "rss_atom",
        url: `https://${testId}.example/feed.xml`,
        termsReviewed: true,
        validationStatus: "validated",
      })
      .returning({ id: sourceEndpoints.id });
    const now = new Date(Date.now() + 1_000);
    const firstKey = `source:${endpoint.id}:integration:${testId}`;
    const laterKey = `source:${endpoint.id}:later:${testId}`;

    try {
      const firstJob = await enqueueIngestionJob(testDb, {
        endpointId: endpoint.id,
        idempotencyKey: firstKey,
        scheduledAt: now,
        availableAt: now,
      });
      const repeatedJob = await enqueueIngestionJob(testDb, {
        endpointId: endpoint.id,
        idempotencyKey: firstKey,
        scheduledAt: now,
        availableAt: now,
      });
      expect(repeatedJob.id).toBe(firstJob.id);

      const simultaneousClaims = await Promise.all([
        claimIngestionJob(testDb, firstJob.id, now),
        claimIngestionJob(testDb, firstJob.id, now),
      ]);
      const claims = simultaneousClaims.filter((claim) => claim !== null);
      expect(claims).toHaveLength(1);
      const claim = claims[0];
      if (!claim) throw new Error("No ingestion job claim was created");

      const started = await startIngestionJob(
        testDb,
        firstJob.id,
        claim.leaseToken,
        now,
      );
      expect(started).toMatchObject({ status: "running", attemptCount: 1 });
      if (!started) throw new Error("Claimed job did not enter running state");
      expect(
        await startIngestionJob(testDb, firstJob.id, claim.leaseToken, now),
      ).toBeNull();

      const laterJob = await enqueueIngestionJob(testDb, {
        endpointId: endpoint.id,
        idempotencyKey: laterKey,
        scheduledAt: new Date(now.getTime() + 60_000),
        availableAt: new Date(now.getTime() + 60_000),
      });
      expect(
        await claimDueIngestionJobs(testDb, new Date(now.getTime() + 1_000)),
      ).toHaveLength(0);

      const retry = await finishIngestionJob(testDb, {
        job: started,
        succeeded: false,
        retryable: true,
        errorCode: "FEED_TIMEOUT",
        errorMessage: "Synthetic integration timeout",
        now,
      });
      expect(retry.status).toBe("pending");
      expect(retry.nextAttemptAt?.getTime()).toBe(now.getTime() + 30_000);
      expect(
        await claimDueIngestionJobs(testDb, new Date(now.getTime() + 29_000)),
      ).toHaveLength(0);

      const retryClaim = await claimDueIngestionJobs(
        testDb,
        new Date(now.getTime() + 31_000),
      );
      expect(retryClaim).toHaveLength(1);
      const retryStarted = await startIngestionJob(
        testDb,
        firstJob.id,
        retryClaim[0].leaseToken,
        new Date(now.getTime() + 31_000),
      );
      expect(retryStarted).toMatchObject({
        status: "running",
        attemptCount: 2,
      });
      if (!retryStarted) {
        throw new Error("Retry job did not enter running state");
      }
      expect(
        await claimDueIngestionJobs(testDb, new Date(now.getTime() + 61_000)),
      ).toHaveLength(0);

      await finishIngestionJob(testDb, {
        job: retryStarted,
        succeeded: true,
        now: new Date(now.getTime() + 32_000),
      });
      const laterClaim = await claimDueIngestionJobs(
        testDb,
        new Date(now.getTime() + 61_000),
      );
      expect(laterClaim).toHaveLength(1);
      expect(laterClaim[0].job.id).toBe(laterJob.id);
    } finally {
      await testDb
        .delete(sourceEndpoints)
        .where(eq(sourceEndpoints.id, endpoint.id));
      await testDb.delete(entities).where(eq(entities.id, entity.id));
    }
  });

  it("fences expired workers and refuses to claim inactive sources", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");

    const testId = randomUUID();
    const [entity] = await testDb
      .insert(entities)
      .values({
        entityType: "publisher",
        canonicalName: `Expired Job Source ${testId}`,
      })
      .returning({ id: entities.id });
    const [endpoint] = await testDb
      .insert(sourceEndpoints)
      .values({
        ownerEntityId: entity.id,
        platform: "web",
        endpointType: "rss_atom",
        url: `https://${testId}.example/expired-feed.xml`,
        termsReviewed: true,
        validationStatus: "validated",
      })
      .returning({ id: sourceEndpoints.id });
    const now = new Date(Date.now() + 1_000);
    const idempotencyKey = `source:${endpoint.id}:expired:${testId}`;

    try {
      const job = await enqueueIngestionJob(testDb, {
        endpointId: endpoint.id,
        idempotencyKey,
        scheduledAt: now,
        availableAt: now,
      });
      const initialClaim = await claimIngestionJob(testDb, job.id, now, 1);
      if (!initialClaim) throw new Error("Initial claim was not created");
      const initialRun = await startIngestionJob(
        testDb,
        job.id,
        initialClaim.leaseToken,
        now,
      );
      if (!initialRun) throw new Error("Initial run did not start");

      const retryAvailableAt = new Date(now.getTime() + 31_001);
      expect(
        await claimDueIngestionJobs(testDb, new Date(now.getTime() + 1_001)),
      ).toHaveLength(0);
      const retryClaim = await claimDueIngestionJobs(testDb, retryAvailableAt);
      expect(retryClaim).toHaveLength(1);
      const retryRun = await startIngestionJob(
        testDb,
        job.id,
        retryClaim[0].leaseToken,
        retryAvailableAt,
      );
      if (!retryRun) throw new Error("Retry run did not start");

      await expect(
        finishIngestionJob(testDb, {
          job: initialRun,
          succeeded: true,
          now: new Date(retryAvailableAt.getTime() + 1),
        }),
      ).rejects.toThrow("execution lease is no longer current");
      await finishIngestionJob(testDb, {
        job: retryRun,
        succeeded: true,
        now: new Date(retryAvailableAt.getTime() + 2),
      });

      await testDb
        .update(sourceEndpoints)
        .set({ status: "error" })
        .where(eq(sourceEndpoints.id, endpoint.id));
      const inactiveJob = await enqueueIngestionJob(testDb, {
        endpointId: endpoint.id,
        idempotencyKey: `source:${endpoint.id}:inactive:${testId}`,
        scheduledAt: retryAvailableAt,
        availableAt: retryAvailableAt,
      });
      expect(
        await claimIngestionJob(
          testDb,
          inactiveJob.id,
          new Date(retryAvailableAt.getTime() + 3),
        ),
      ).toBeNull();
    } finally {
      await testDb
        .delete(sourceEndpoints)
        .where(eq(sourceEndpoints.id, endpoint.id));
      await testDb.delete(entities).where(eq(entities.id, entity.id));
    }
  });
});
