import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/server/db/schema";
import { ingestionJobs, sourceEndpoints } from "@/server/db/schema";
import { getRetryDelayMs } from "@/modules/ingestion/retry";

type Database = PostgresJsDatabase<typeof schema>;

export type ClaimedIngestionJob = {
  job: typeof ingestionJobs.$inferSelect;
  leaseToken: string;
};

function hashLeaseToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function enqueueIngestionJob(
  database: Database,
  input: {
    endpointId: string;
    idempotencyKey: string;
    scheduledAt: Date;
    availableAt?: Date;
    maxAttempts?: number;
  },
): Promise<typeof ingestionJobs.$inferSelect> {
  const [inserted] = await database
    .insert(ingestionJobs)
    .values({
      endpointId: input.endpointId,
      idempotencyKey: input.idempotencyKey,
      scheduledAt: input.scheduledAt,
      availableAt: input.availableAt ?? input.scheduledAt,
      maxAttempts: input.maxAttempts ?? 3,
    })
    .onConflictDoNothing({ target: ingestionJobs.idempotencyKey })
    .returning();
  if (inserted) return inserted;

  const [existing] = await database
    .select()
    .from(ingestionJobs)
    .where(eq(ingestionJobs.idempotencyKey, input.idempotencyKey))
    .limit(1);
  if (!existing) {
    throw new Error("Idempotent ingestion job could not be retrieved");
  }
  return existing;
}

export async function claimIngestionJob(
  database: Database,
  jobId: string,
  now = new Date(),
  leaseSeconds = 300,
): Promise<ClaimedIngestionJob | null> {
  const leaseToken = randomBytes(32).toString("base64url");
  const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000);
  const [claimed] = await database.transaction(async (transaction) => {
    const [candidate] = await transaction
      .select({ endpointId: ingestionJobs.endpointId })
      .from(ingestionJobs)
      .where(eq(ingestionJobs.id, jobId))
      .limit(1);
    if (!candidate) return [];

    const [endpoint] = await transaction
      .select({
        id: sourceEndpoints.id,
        status: sourceEndpoints.status,
        validationStatus: sourceEndpoints.validationStatus,
        termsReviewed: sourceEndpoints.termsReviewed,
        deactivatedAt: sourceEndpoints.deactivatedAt,
      })
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, candidate.endpointId))
      .for("update")
      .limit(1);
    if (
      !endpoint ||
      endpoint.status !== "active" ||
      endpoint.validationStatus !== "validated" ||
      !endpoint.termsReviewed ||
      endpoint.deactivatedAt
    ) {
      return [];
    }

    const [job] = await transaction
      .select()
      .from(ingestionJobs)
      .where(
        and(
          eq(ingestionJobs.id, jobId),
          eq(ingestionJobs.status, "pending"),
          lte(ingestionJobs.availableAt, now),
        ),
      )
      .for("update")
      .limit(1);
    if (!job) return [];
    const [activeJob] = await transaction
      .select({ id: ingestionJobs.id })
      .from(ingestionJobs)
      .where(
        and(
          eq(ingestionJobs.endpointId, job.endpointId),
          inArray(ingestionJobs.status, ["claimed", "running"]),
          ne(ingestionJobs.id, jobId),
        ),
      )
      .limit(1);
    if (activeJob) return [];

    return transaction
      .update(ingestionJobs)
      .set({
        status: "claimed",
        claimTokenHash: hashLeaseToken(leaseToken),
        claimedAt: now,
        leaseExpiresAt,
        updatedAt: now,
      })
      .where(eq(ingestionJobs.id, jobId))
      .returning();
  });
  return claimed ? { job: claimed, leaseToken } : null;
}

export async function claimDueIngestionJobs(
  database: Database,
  now = new Date(),
  limit = 100,
  leaseSeconds = 300,
): Promise<ClaimedIngestionJob[]> {
  return database.transaction(async (transaction) => {
    const staleCandidates = await transaction
      .select()
      .from(ingestionJobs)
      .where(
        and(
          inArray(ingestionJobs.status, ["claimed", "running"]),
          lte(ingestionJobs.leaseExpiresAt, now),
        ),
      )
      .orderBy(asc(ingestionJobs.leaseExpiresAt))
      .limit(limit);

    for (const candidate of staleCandidates) {
      const [endpoint] = await transaction
        .select({ id: sourceEndpoints.id })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.id, candidate.endpointId))
        .for("update")
        .limit(1);
      if (!endpoint) continue;

      const [staleJob] = await transaction
        .select()
        .from(ingestionJobs)
        .where(
          and(
            eq(ingestionJobs.id, candidate.id),
            inArray(ingestionJobs.status, ["claimed", "running"]),
            lte(ingestionJobs.leaseExpiresAt, now),
          ),
        )
        .for("update")
        .limit(1);
      if (!staleJob) continue;

      const exhausted =
        staleJob.status === "running" &&
        staleJob.attemptCount >= staleJob.maxAttempts;
      const availableAt =
        staleJob.status === "running"
          ? new Date(now.getTime() + getRetryDelayMs(staleJob.attemptCount))
          : now;
      await transaction
        .update(ingestionJobs)
        .set({
          status: exhausted ? "failed" : "pending",
          availableAt,
          claimTokenHash: null,
          claimedAt: null,
          leaseExpiresAt: null,
          completedAt: exhausted ? now : null,
          lastErrorCode: "LEASE_EXPIRED",
          lastErrorMessage: "The claimed ingestion job lease expired",
          updatedAt: now,
        })
        .where(eq(ingestionJobs.id, staleJob.id));
      if (exhausted) {
        await transaction
          .update(sourceEndpoints)
          .set({ status: "error" })
          .where(
            and(
              eq(sourceEndpoints.id, staleJob.endpointId),
              eq(sourceEndpoints.status, "active"),
            ),
          );
      }
    }

    const dueCandidates = await transaction
      .select({
        id: ingestionJobs.id,
        endpointId: ingestionJobs.endpointId,
      })
      .from(ingestionJobs)
      .innerJoin(
        sourceEndpoints,
        eq(ingestionJobs.endpointId, sourceEndpoints.id),
      )
      .where(
        and(
          eq(ingestionJobs.status, "pending"),
          lte(ingestionJobs.availableAt, now),
          eq(sourceEndpoints.status, "active"),
          eq(sourceEndpoints.validationStatus, "validated"),
          eq(sourceEndpoints.termsReviewed, true),
          isNull(sourceEndpoints.deactivatedAt),
        ),
      )
      .orderBy(asc(ingestionJobs.availableAt))
      .limit(limit);

    const claimedJobs: ClaimedIngestionJob[] = [];
    for (const candidate of dueCandidates) {
      const [eligibleEndpoint] = await transaction
        .select({ id: sourceEndpoints.id })
        .from(sourceEndpoints)
        .where(
          and(
            eq(sourceEndpoints.id, candidate.endpointId),
            eq(sourceEndpoints.status, "active"),
            eq(sourceEndpoints.validationStatus, "validated"),
            eq(sourceEndpoints.termsReviewed, true),
            isNull(sourceEndpoints.deactivatedAt),
          ),
        )
        .for("update")
        .limit(1);
      if (!eligibleEndpoint) continue;

      const [job] = await transaction
        .select()
        .from(ingestionJobs)
        .where(
          and(
            eq(ingestionJobs.id, candidate.id),
            eq(ingestionJobs.status, "pending"),
            lte(ingestionJobs.availableAt, now),
          ),
        )
        .for("update")
        .limit(1);
      if (!job) continue;
      const [activeJob] = await transaction
        .select({ id: ingestionJobs.id })
        .from(ingestionJobs)
        .where(
          and(
            eq(ingestionJobs.endpointId, job.endpointId),
            inArray(ingestionJobs.status, ["claimed", "running"]),
            ne(ingestionJobs.id, job.id),
          ),
        )
        .limit(1);
      if (activeJob) continue;

      const leaseToken = randomBytes(32).toString("base64url");
      const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000);
      const [claimed] = await transaction
        .update(ingestionJobs)
        .set({
          status: "claimed",
          claimTokenHash: hashLeaseToken(leaseToken),
          claimedAt: now,
          leaseExpiresAt,
          updatedAt: now,
        })
        .where(
          and(
            eq(ingestionJobs.id, job.id),
            eq(ingestionJobs.status, "pending"),
          ),
        )
        .returning();
      if (claimed) claimedJobs.push({ job: claimed, leaseToken });
    }
    return claimedJobs;
  });
}

export async function startIngestionJob(
  database: Database,
  jobId: string,
  leaseToken: string,
  now = new Date(),
): Promise<typeof ingestionJobs.$inferSelect | null> {
  return database.transaction(async (transaction) => {
    const [candidate] = await transaction
      .select({ endpointId: ingestionJobs.endpointId })
      .from(ingestionJobs)
      .where(eq(ingestionJobs.id, jobId))
      .limit(1);
    if (!candidate) return null;

    const [endpoint] = await transaction
      .select({
        status: sourceEndpoints.status,
        validationStatus: sourceEndpoints.validationStatus,
        termsReviewed: sourceEndpoints.termsReviewed,
        deactivatedAt: sourceEndpoints.deactivatedAt,
      })
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, candidate.endpointId))
      .for("update")
      .limit(1);
    if (
      !endpoint ||
      endpoint.status !== "active" ||
      endpoint.validationStatus !== "validated" ||
      !endpoint.termsReviewed ||
      endpoint.deactivatedAt
    ) {
      return null;
    }

    const [started] = await transaction
      .update(ingestionJobs)
      .set({
        status: "running",
        attemptCount: sql`${ingestionJobs.attemptCount} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(ingestionJobs.id, jobId),
          eq(ingestionJobs.status, "claimed"),
          eq(ingestionJobs.claimTokenHash, hashLeaseToken(leaseToken)),
          gt(ingestionJobs.leaseExpiresAt, now),
        ),
      )
      .returning();
    return started ?? null;
  });
}

export async function finishIngestionJob(
  database: Pick<Database, "update">,
  input: {
    job: typeof ingestionJobs.$inferSelect;
    succeeded: boolean;
    retryable?: boolean;
    errorCode?: string;
    errorMessage?: string;
    retryAt?: Date;
    countAttempt?: boolean;
    now?: Date;
  },
): Promise<{
  status: "pending" | "succeeded" | "failed";
  nextAttemptAt: Date | null;
}> {
  const now = input.now ?? new Date();
  const retry =
    !input.succeeded &&
    input.retryable === true &&
    (input.countAttempt === false ||
      input.job.attemptCount < input.job.maxAttempts);
  const nextAttemptAt = retry
    ? (input.retryAt ??
      new Date(now.getTime() + getRetryDelayMs(input.job.attemptCount)))
    : null;
  const status = input.succeeded ? "succeeded" : retry ? "pending" : "failed";
  if (!input.job.claimTokenHash) {
    throw new Error("Ingestion job execution lease is missing");
  }

  const [updated] = await database
    .update(ingestionJobs)
    .set({
      status,
      availableAt: nextAttemptAt ?? input.job.availableAt,
      attemptCount:
        retry && input.countAttempt === false
          ? Math.max(0, input.job.attemptCount - 1)
          : input.job.attemptCount,
      claimTokenHash: null,
      claimedAt: null,
      leaseExpiresAt: null,
      completedAt: retry ? null : now,
      lastErrorCode: input.succeeded
        ? null
        : (input.errorCode ?? "INGESTION_FAILED"),
      lastErrorMessage: input.succeeded
        ? null
        : (input.errorMessage?.slice(0, 2000) ?? "Ingestion failed"),
      updatedAt: now,
    })
    .where(
      and(
        eq(ingestionJobs.id, input.job.id),
        eq(ingestionJobs.status, "running"),
        eq(ingestionJobs.attemptCount, input.job.attemptCount),
        eq(ingestionJobs.claimTokenHash, input.job.claimTokenHash),
        gt(ingestionJobs.leaseExpiresAt, now),
      ),
    )
    .returning({ id: ingestionJobs.id });
  if (!updated) {
    throw new Error("Ingestion job execution lease is no longer current");
  }

  return { status, nextAttemptAt };
}
