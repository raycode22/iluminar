import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  entities,
  ingestionJobs,
  ingestionProviders,
  ingestionRuns,
  providerCollectionRuns,
  sourceActivationHistory,
  sourceCollectionPolicyReviews,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  applyProviderScheduleSettings,
  applySourceOperationalSettings,
  getIngestionOperationsSummary,
  listSchedulableSources,
} from "@/modules/operations/administration";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function createSourceEndpoint(
  options: {
    termsReviewed?: boolean;
    robotsDirective?: string | null;
    status?: string;
    validationStatus?: "unvalidated" | "validated";
  } = {},
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Operations Test Publisher ${suffix}`,
    })
    .returning();
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss_atom",
      url: `https://operations-test-${suffix}.example/feed.xml`,
      termsReviewed: options.termsReviewed ?? false,
      robotsDirective: options.robotsDirective ?? null,
      status: options.status ?? "inactive",
      validationStatus: options.validationStatus ?? "validated",
      pollIntervalSeconds: 3600,
    })
    .returning();
  return { entity, endpoint };
}

async function createPolicyReview(
  endpointId: string,
  options: {
    approvalStatus?: "approved" | "rejected" | "pending";
    authorizationStatus?: "authorized_metadata" | "declined" | "restricted";
  } = {},
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [policy] = await testDb
    .insert(sourceCollectionPolicyReviews)
    .values({
      sourceEndpointId: endpointId,
      termsUrl: "https://operations-test.example/terms",
      reviewedAt: new Date(),
      reviewedByLabel: "Test reviewer",
      collectionMethod: "rss_metadata_only",
      approvalStatus: options.approvalStatus ?? "approved",
      authorizationStatus: options.authorizationStatus ?? "authorized_metadata",
    })
    .returning();
  return policy;
}

async function cleanupEndpoint(input: {
  entityId: string;
  endpointId: string;
}) {
  if (!testDb) return;
  await testDb
    .delete(auditEvents)
    .where(eq(auditEvents.targetId, input.endpointId));
  await testDb
    .delete(ingestionRuns)
    .where(eq(ingestionRuns.endpointId, input.endpointId));
  await testDb
    .delete(ingestionJobs)
    .where(eq(ingestionJobs.endpointId, input.endpointId));
  await testDb
    .delete(sourceActivationHistory)
    .where(eq(sourceActivationHistory.sourceEndpointId, input.endpointId));
  await testDb
    .delete(sourceCollectionPolicyReviews)
    .where(
      eq(sourceCollectionPolicyReviews.sourceEndpointId, input.endpointId),
    );
  await testDb
    .delete(sourceEndpoints)
    .where(eq(sourceEndpoints.id, input.endpointId));
  await testDb.delete(entities).where(eq(entities.id, input.entityId));
}

integrationDescribe("source operations administration", () => {
  it("refuses activation without terms, an approved policy, or allowed robots", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createSourceEndpoint();
    try {
      await expect(
        applySourceOperationalSettings({
          endpointId: graph.endpoint.id,
          active: true,
          pollIntervalSeconds: 3600,
          actorUserId: null,
          rationale: "Activating a source for ingestion.",
        }),
      ).rejects.toMatchObject({
        code: "terms_not_reviewed",
      });
      await testDb
        .update(sourceEndpoints)
        .set({ termsReviewed: true })
        .where(eq(sourceEndpoints.id, graph.endpoint.id));
      await expect(
        applySourceOperationalSettings({
          endpointId: graph.endpoint.id,
          active: true,
          pollIntervalSeconds: 3600,
          actorUserId: null,
          rationale: "Activating a source for ingestion.",
        }),
      ).rejects.toMatchObject({ code: "policy_not_approved" });
      await createPolicyReview(graph.endpoint.id, {
        approvalStatus: "pending",
      });
      await expect(
        applySourceOperationalSettings({
          endpointId: graph.endpoint.id,
          active: true,
          pollIntervalSeconds: 3600,
          actorUserId: null,
          rationale: "Activating a source for ingestion.",
        }),
      ).rejects.toMatchObject({ code: "policy_not_approved" });
      await createPolicyReview(graph.endpoint.id, {
        approvalStatus: "approved",
      });
      await testDb
        .update(sourceEndpoints)
        .set({ robotsDirective: "disallowed" })
        .where(eq(sourceEndpoints.id, graph.endpoint.id));
      await expect(
        applySourceOperationalSettings({
          endpointId: graph.endpoint.id,
          active: true,
          pollIntervalSeconds: 3600,
          actorUserId: null,
          rationale: "Activating a source for ingestion.",
        }),
      ).rejects.toMatchObject({ code: "robots_disallowed" });

      await testDb
        .update(sourceEndpoints)
        .set({ robotsDirective: null })
        .where(eq(sourceEndpoints.id, graph.endpoint.id));
      const result = await applySourceOperationalSettings({
        endpointId: graph.endpoint.id,
        active: true,
        pollIntervalSeconds: 1800,
        actorUserId: null,
        rationale: "Activating after policy review.",
      });
      expect(result).toMatchObject({
        previousActive: false,
        active: true,
        previousPollIntervalSeconds: 3600,
        pollIntervalSeconds: 1800,
        changed: true,
      });
      expect(result.activationHistoryId).not.toBeNull();
      const [stored] = await testDb
        .select()
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.id, graph.endpoint.id));
      expect(stored).toMatchObject({
        status: "active",
        deactivatedAt: null,
        pollIntervalSeconds: 1800,
      });
      const history = await testDb
        .select()
        .from(sourceActivationHistory)
        .where(eq(sourceActivationHistory.sourceEndpointId, graph.endpoint.id));
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        previousState: "inactive",
        nextState: "active",
      });
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, graph.endpoint.id),
            eq(auditEvents.action, "source.operational_settings_updated"),
          ),
        );
      expect(audit?.metadata).toMatchObject({
        previousActive: false,
        active: true,
        previousPollIntervalSeconds: 3600,
        pollIntervalSeconds: 1800,
      });
    } finally {
      await cleanupEndpoint({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
      });
    }
  });

  it("enforces poll interval bounds and audits interval-only changes", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createSourceEndpoint();
    try {
      await expect(
        applySourceOperationalSettings({
          endpointId: graph.endpoint.id,
          active: false,
          pollIntervalSeconds: 299,
          rationale: "Below the minimum interval.",
        }),
      ).rejects.toThrow();
      await expect(
        applySourceOperationalSettings({
          endpointId: graph.endpoint.id,
          active: false,
          pollIntervalSeconds: 86_401,
          rationale: "Above the maximum interval.",
        }),
      ).rejects.toThrow();
      const result = await applySourceOperationalSettings({
        endpointId: graph.endpoint.id,
        active: false,
        pollIntervalSeconds: 86_400,
        rationale: "Setting the maximum interval.",
      });
      expect(result).toMatchObject({
        previousActive: false,
        active: false,
        pollIntervalSeconds: 86_400,
        changed: true,
      });
      const noChange = await applySourceOperationalSettings({
        endpointId: graph.endpoint.id,
        active: false,
        pollIntervalSeconds: 86_400,
        rationale: "Repeating the same settings.",
      });
      expect(noChange.changed).toBe(false);
    } finally {
      await cleanupEndpoint({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
      });
    }
  });

  it("lists schedulable sources with explicit projections and no secrets", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createSourceEndpoint({ termsReviewed: true });
    await createPolicyReview(graph.endpoint.id);
    try {
      const list = await listSchedulableSources({
        search: graph.endpoint.url,
        page: 1,
        pageSize: 10,
      });
      expect(list.total).toBe(1);
      expect(list.rows[0]).toMatchObject({
        endpointId: graph.endpoint.id,
        authorizationStatus: "authorized_metadata",
        approvalStatus: "approved",
        active: false,
        pollIntervalSeconds: 3600,
      });
      expect(list.rows[0]).toHaveProperty("health");
      expect(JSON.stringify(list)).not.toContain("claimTokenHash");
      const authorized = await listSchedulableSources({
        authorizationStatus: "authorized_metadata",
        pageSize: 100,
      });
      expect(
        authorized.rows.some((row) => row.endpointId === graph.endpoint.id),
      ).toBe(true);
    } finally {
      await cleanupEndpoint({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
      });
    }
  });

  it("summarizes operations with explicit sources, windows, and consistent denominators", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createSourceEndpoint();
    const before = await getIngestionOperationsSummary();
    const [pendingJob] = await testDb
      .insert(ingestionJobs)
      .values({
        endpointId: graph.endpoint.id,
        idempotencyKey: `summary-pending-${randomUUID()}`,
        scheduledAt: new Date(),
      })
      .returning();
    const [runningJob] = await testDb
      .insert(ingestionJobs)
      .values({
        endpointId: graph.endpoint.id,
        idempotencyKey: `summary-running-${randomUUID()}`,
        scheduledAt: new Date(),
        status: "running",
        claimedAt: new Date(),
        leaseExpiresAt: new Date(Date.now() - 60_000),
      })
      .returning();
    const [failedRun] = await testDb
      .insert(ingestionRuns)
      .values({
        endpointId: graph.endpoint.id,
        status: "failed",
        extractionVersion: "test-v1",
        errorCode: "TEST_FAILURE",
      })
      .returning();
    const [succeededRun] = await testDb
      .insert(ingestionRuns)
      .values({
        endpointId: graph.endpoint.id,
        status: "succeeded",
        extractionVersion: "test-v1",
        completedAt: new Date(),
      })
      .returning();
    const [providerRun] = await testDb
      .insert(providerCollectionRuns)
      .values({ providerKey: "newsapi_org", status: "failed" })
      .returning();
    try {
      const after = await getIngestionOperationsSummary();
      const jobDelta = (status: string) =>
        (after.counts.ingestionJobsByStatus.byStatus[status] ?? 0) -
        (before.counts.ingestionJobsByStatus.byStatus[status] ?? 0);
      expect(jobDelta("pending")).toBe(1);
      expect(jobDelta("running")).toBe(1);
      expect(after.counts.workerLeases.expired).toBe(
        before.counts.workerLeases.expired + 1,
      );
      const runDelta = (status: string) =>
        (after.counts.ingestionRunsByStatus.byStatus[status] ?? 0) -
        (before.counts.ingestionRunsByStatus.byStatus[status] ?? 0);
      expect(runDelta("failed")).toBe(1);
      expect(after.counts.failedRunsLast24Hours.ingestionRuns).toBe(
        before.counts.failedRunsLast24Hours.ingestionRuns + 1,
      );
      expect(after.counts.failedRunsLast24Hours.providerRuns).toBe(
        before.counts.failedRunsLast24Hours.providerRuns + 1,
      );
      expect(
        Object.values(after.counts.ingestionJobsByStatus.byStatus).reduce(
          (sum, value) => sum + value,
          0,
        ),
      ).toBe(after.counts.ingestionJobsByStatus.total);
      expect(
        Object.values(after.counts.ingestionRunsByStatus.byStatus).reduce(
          (sum, value) => sum + value,
          0,
        ),
      ).toBe(after.counts.ingestionRunsByStatus.total);
      expect(after.counts.ingestionJobsByStatus.source).toBe(
        "ingestion_jobs.status",
      );
      expect(after.counts.failedRunsLast24Hours.timeWindow).toContain(
        "24 hours",
      );
      expect(after.counts.oldestPendingJob.jobId).not.toBeNull();
      if (before.counts.oldestPendingJob.jobId === null) {
        expect(after.counts.oldestPendingJob.jobId).toBe(pendingJob.id);
      }
      const sourceTotals =
        after.sourceEndpoints.byActiveState.active +
        after.sourceEndpoints.byActiveState.inactive +
        after.sourceEndpoints.byActiveState.suspended;
      expect(sourceTotals).toBe(after.sourceEndpoints.total);
      expect(
        Object.values(after.sourceEndpoints.byValidationStatus).reduce(
          (sum, value) => sum + value,
          0,
        ),
      ).toBe(after.sourceEndpoints.total);
      expect(
        Object.values(after.sourceEndpoints.byAuthorizationStatus).reduce(
          (sum, value) => sum + value,
          0,
        ),
      ).toBe(after.sourceEndpoints.total);
      expect(
        after.lastSuccessfulRunByChannel.some(
          (channel) => channel.channelKey === graph.endpoint.id,
        ),
      ).toBe(true);
    } finally {
      await testDb
        .delete(providerCollectionRuns)
        .where(eq(providerCollectionRuns.id, providerRun.id));
      await testDb
        .delete(ingestionRuns)
        .where(inArray(ingestionRuns.id, [failedRun.id, succeededRun.id]));
      await testDb
        .delete(ingestionJobs)
        .where(inArray(ingestionJobs.id, [pendingJob.id, runningJob.id]));
      await cleanupEndpoint({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
      });
    }
  });

  it("applies bounded provider schedule settings with audit", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const providerKey = "newsapi_org" as const;
    const [before] = await testDb
      .select()
      .from(ingestionProviders)
      .where(eq(ingestionProviders.providerKey, providerKey));
    const auditBefore = (
      await testDb
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.targetId, providerKey))
    ).map((row) => row.id);
    try {
      const result = await applyProviderScheduleSettings({
        providerKey,
        pollIntervalSeconds: 900,
        enabled: true,
        actorUserId: null,
        rationale: "Tightening provider polling for the pilot.",
      });
      expect(result).toMatchObject({
        providerKey,
        enabled: true,
        pollIntervalSeconds: 900,
      });
      const newAudits = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, providerKey),
            auditBefore.length > 0
              ? notInArray(auditEvents.id, auditBefore)
              : undefined,
          ),
        );
      const scheduleAudit = newAudits.find(
        (audit) => audit.action === "provider.schedule_updated",
      );
      expect(scheduleAudit?.metadata).toMatchObject({
        enabled: true,
        pollIntervalSeconds: 900,
      });
      await expect(
        applyProviderScheduleSettings({
          providerKey: "unknown_provider" as never,
          pollIntervalSeconds: 900,
          enabled: true,
          rationale: "Unknown adapter must be rejected.",
        }),
      ).rejects.toThrow();
      await expect(
        applyProviderScheduleSettings({
          providerKey,
          pollIntervalSeconds: 299,
          enabled: true,
          rationale: "Below the minimum interval.",
        }),
      ).rejects.toThrow();
    } finally {
      if (before) {
        await testDb
          .update(ingestionProviders)
          .set(before)
          .where(eq(ingestionProviders.providerKey, providerKey));
      } else {
        await testDb
          .delete(ingestionProviders)
          .where(eq(ingestionProviders.providerKey, providerKey));
      }
      await testDb
        .delete(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, providerKey),
            auditBefore.length > 0
              ? notInArray(auditEvents.id, auditBefore)
              : undefined,
          ),
        );
    }
  });
});

afterAll(async () => {
  await client?.end();
});
