import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  collectionAuthorizationStatusEnum,
  entities,
  ingestionJobs,
  ingestionProviders,
  ingestionRuns,
  providerCollectionRuns,
  providerCollectionState,
  sourceActivationHistory,
  sourceCollectionPolicyReviews,
  sourceEndpoints,
} from "@/server/db/schema";
import { providerAdapters } from "@/modules/providers/registry";
import { providerKeys, type ProviderKey } from "@/modules/providers/types";
import {
  sourceHealthState,
  type SourceHealthState,
} from "@/modules/sources/health";

export const sourcePollIntervalBounds = {
  minSeconds: 300,
  maxSeconds: 86_400,
} as const;

export const providerPollIntervalBounds = {
  minSeconds: 300,
  maxSeconds: 86_400,
} as const;

const sourceHealthStates = [
  "unavailable",
  "unverified",
  "inactive",
  "failed",
  "stale",
  "healthy",
] as const;

export type IngestionOperationsSummary = {
  generatedAt: Date;
  counts: {
    ingestionJobsByStatus: {
      source: "ingestion_jobs.status";
      timeWindow: "all time";
      byStatus: Record<string, number>;
      total: number;
    };
    ingestionRunsByStatus: {
      source: "ingestion_runs.status";
      timeWindow: "all time";
      byStatus: Record<string, number>;
      total: number;
    };
    failedRunsLast24Hours: {
      source: "ingestion_runs.status / provider_collection_runs.status";
      timeWindow: "last 24 hours by started_at";
      ingestionRuns: number;
      providerRuns: number;
    };
    workerLeases: {
      source: "ingestion_jobs.lease_expires_at";
      timeWindow: "as of generatedAt";
      active: number;
      expired: number;
    };
    oldestPendingJob: {
      source: "ingestion_jobs";
      timeWindow: "as of generatedAt";
      jobId: string | null;
      createdAt: Date | null;
      scheduledAt: Date | null;
      ageSeconds: number | null;
    };
  };
  lastSuccessfulRunByChannel: Array<{
    channelType: "source_endpoint" | "provider";
    channelKey: string;
    channelLabel: string;
    lastSuccessfulAt: Date | null;
    source: "ingestion_runs" | "provider_collection_state";
  }>;
  providerCircuits: Array<{
    source: "provider_collection_state";
    providerKey: string;
    circuitState: string;
    consecutiveFailures: number;
    cooldownUntil: Date | null;
    lastSuccessfulAt: Date | null;
  }>;
  sourceEndpoints: {
    source: "source_endpoints + latest source_collection_policy_reviews";
    timeWindow: "as of generatedAt";
    total: number;
    byValidationStatus: Record<string, number>;
    byAuthorizationStatus: Record<string, number>;
    byActiveState: { active: number; inactive: number; suspended: number };
  };
};

const latestAuthorizationStatusSql = sql<string | null>`(
  select p.authorization_status
  from source_collection_policy_reviews p
  where p.source_endpoint_id = ${sourceEndpoints.id}
  order by p.reviewed_at desc, p.created_at desc
  limit 1
)`;

const latestApprovalStatusSql = sql<string | null>`(
  select p.approval_status
  from source_collection_policy_reviews p
  where p.source_endpoint_id = ${sourceEndpoints.id}
  order by p.reviewed_at desc, p.created_at desc
  limit 1
)`;

function countBy<T extends string>(
  values: T[],
  all: readonly T[],
): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(
    all.map((value) => [value, 0]),
  );
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

export async function getIngestionOperationsSummary(
  now = new Date(),
): Promise<IngestionOperationsSummary> {
  const nowIso = now.toISOString();
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [
    jobStatusRows,
    runStatusRows,
    oldestPendingRows,
    leaseRows,
    failedIngestionRows,
    failedProviderRows,
    endpointRows,
    providerStateRows,
    endpointSuccessRows,
  ] = await Promise.all([
    db
      .select({ status: ingestionJobs.status, value: count() })
      .from(ingestionJobs)
      .groupBy(ingestionJobs.status),
    db
      .select({ status: ingestionRuns.status, value: count() })
      .from(ingestionRuns)
      .groupBy(ingestionRuns.status),
    db
      .select({
        id: ingestionJobs.id,
        createdAt: ingestionJobs.createdAt,
        scheduledAt: ingestionJobs.scheduledAt,
      })
      .from(ingestionJobs)
      .where(eq(ingestionJobs.status, "pending"))
      .orderBy(asc(ingestionJobs.createdAt))
      .limit(1),
    db
      .select({
        active: sql<number>`coalesce(sum(case when ${ingestionJobs.leaseExpiresAt} > ${nowIso}::timestamptz then 1 else 0 end), 0)`,
        expired: sql<number>`coalesce(sum(case when ${ingestionJobs.leaseExpiresAt} <= ${nowIso}::timestamptz then 1 else 0 end), 0)`,
      })
      .from(ingestionJobs)
      .where(isNotNull(ingestionJobs.leaseExpiresAt)),
    db
      .select({ value: count() })
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.status, "failed"),
          gte(ingestionRuns.startedAt, cutoff),
        ),
      ),
    db
      .select({ value: count() })
      .from(providerCollectionRuns)
      .where(
        and(
          eq(providerCollectionRuns.status, "failed"),
          gte(providerCollectionRuns.startedAt, cutoff),
        ),
      ),
    db
      .select({
        id: sourceEndpoints.id,
        status: sourceEndpoints.status,
        deactivatedAt: sourceEndpoints.deactivatedAt,
        validationStatus: sourceEndpoints.validationStatus,
        authorizationStatus: latestAuthorizationStatusSql,
      })
      .from(sourceEndpoints),
    db
      .select({
        providerKey: providerCollectionState.providerKey,
        circuitState: providerCollectionState.circuitState,
        consecutiveFailures: providerCollectionState.consecutiveFailures,
        cooldownUntil: providerCollectionState.cooldownUntil,
        lastSuccessfulAt: providerCollectionState.lastSuccessfulAt,
      })
      .from(providerCollectionState)
      .orderBy(asc(providerCollectionState.providerKey)),
    db
      .select({
        endpointId: ingestionRuns.endpointId,
        lastSuccessfulAt: sql<Date | null>`max(${ingestionRuns.completedAt})`,
      })
      .from(ingestionRuns)
      .where(eq(ingestionRuns.status, "succeeded"))
      .groupBy(ingestionRuns.endpointId),
  ]);

  const endpointLabels = new Map(
    (
      await db
        .select({
          endpointId: sourceEndpoints.id,
          publisherName: entities.canonicalName,
        })
        .from(sourceEndpoints)
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    ).map((row) => [row.endpointId, row.publisherName]),
  );

  const jobCounts = countBy(
    jobStatusRows.map((row) => row.status),
    ["pending", "claimed", "running", "succeeded", "failed"] as const,
  );
  const runCounts = countBy(
    runStatusRows.map((row) => row.status),
    ["running", "succeeded", "partial", "failed"] as const,
  );
  const oldest = oldestPendingRows[0];
  const lease = leaseRows[0];
  const validationStatuses: Record<string, number> = {};
  const authorizationStatuses: Record<string, number> = {};
  const activeStates = { active: 0, inactive: 0, suspended: 0 };
  for (const endpoint of endpointRows) {
    validationStatuses[endpoint.validationStatus] =
      (validationStatuses[endpoint.validationStatus] ?? 0) + 1;
    const authorization = endpoint.authorizationStatus ?? "no_policy_review";
    authorizationStatuses[authorization] =
      (authorizationStatuses[authorization] ?? 0) + 1;
    if (endpoint.status === "active" && endpoint.deactivatedAt === null) {
      activeStates.active += 1;
    } else if (endpoint.status === "suspended") {
      activeStates.suspended += 1;
    } else {
      activeStates.inactive += 1;
    }
  }

  return {
    generatedAt: now,
    counts: {
      ingestionJobsByStatus: {
        source: "ingestion_jobs.status",
        timeWindow: "all time",
        byStatus: jobCounts,
        total: jobStatusRows.reduce((sum, row) => sum + Number(row.value), 0),
      },
      ingestionRunsByStatus: {
        source: "ingestion_runs.status",
        timeWindow: "all time",
        byStatus: runCounts,
        total: runStatusRows.reduce((sum, row) => sum + Number(row.value), 0),
      },
      failedRunsLast24Hours: {
        source: "ingestion_runs.status / provider_collection_runs.status",
        timeWindow: "last 24 hours by started_at",
        ingestionRuns: Number(failedIngestionRows[0]?.value ?? 0),
        providerRuns: Number(failedProviderRows[0]?.value ?? 0),
      },
      workerLeases: {
        source: "ingestion_jobs.lease_expires_at",
        timeWindow: "as of generatedAt",
        active: Number(lease?.active ?? 0),
        expired: Number(lease?.expired ?? 0),
      },
      oldestPendingJob: {
        source: "ingestion_jobs",
        timeWindow: "as of generatedAt",
        jobId: oldest?.id ?? null,
        createdAt: oldest?.createdAt ?? null,
        scheduledAt: oldest?.scheduledAt ?? null,
        ageSeconds: oldest
          ? Math.max(
              0,
              Math.round((now.getTime() - oldest.createdAt.getTime()) / 1000),
            )
          : null,
      },
    },
    lastSuccessfulRunByChannel: [
      ...endpointSuccessRows.map((row) => ({
        channelType: "source_endpoint" as const,
        channelKey: row.endpointId,
        channelLabel: endpointLabels.get(row.endpointId) ?? row.endpointId,
        lastSuccessfulAt: row.lastSuccessfulAt
          ? new Date(row.lastSuccessfulAt)
          : null,
        source: "ingestion_runs" as const,
      })),
      ...providerStateRows.map((row) => ({
        channelType: "provider" as const,
        channelKey: row.providerKey,
        channelLabel:
          providerAdapters[row.providerKey as ProviderKey]?.displayName ??
          row.providerKey,
        lastSuccessfulAt: row.lastSuccessfulAt,
        source: "provider_collection_state" as const,
      })),
    ],
    providerCircuits: providerStateRows.map((row) => ({
      source: "provider_collection_state" as const,
      providerKey: row.providerKey,
      circuitState: row.circuitState,
      consecutiveFailures: row.consecutiveFailures,
      cooldownUntil: row.cooldownUntil,
      lastSuccessfulAt: row.lastSuccessfulAt,
    })),
    sourceEndpoints: {
      source: "source_endpoints + latest source_collection_policy_reviews",
      timeWindow: "as of generatedAt",
      total: endpointRows.length,
      byValidationStatus: validationStatuses,
      byAuthorizationStatus: authorizationStatuses,
      byActiveState: activeStates,
    },
  };
}

const listSourcesInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  active: z.boolean().optional(),
  authorizationStatus: z
    .enum(collectionAuthorizationStatusEnum.enumValues)
    .optional(),
  health: z.enum(sourceHealthStates).optional(),
});

export type ListSchedulableSourcesInput = z.input<
  typeof listSourcesInputSchema
>;

export type SchedulableSourceEntry = {
  endpointId: string;
  publisherName: string;
  platform: string;
  endpointType: string;
  authorizationStatus: string;
  approvalStatus: string | null;
  active: boolean;
  status: string;
  pollIntervalSeconds: number;
  nextPollAt: Date | null;
  lastPolledAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  validationStatus: string;
  termsReviewed: boolean;
  robotsDirective: string | null;
  health: SourceHealthState;
};

export type SchedulableSourceList = {
  page: number;
  pageSize: number;
  total: number;
  rows: SchedulableSourceEntry[];
};

/**
 * Explicit projection for schedulable sources. The health filter is evaluated
 * in-process because it depends on the latest run and feed verification state.
 */
export async function listSchedulableSources(
  input: ListSchedulableSourcesInput = {},
  now = new Date(),
): Promise<SchedulableSourceList> {
  const parsed = listSourcesInputSchema.parse(input);
  const conditions = [];
  if (parsed.search) {
    const pattern = `%${parsed.search}%`;
    conditions.push(
      or(
        ilike(entities.canonicalName, pattern),
        ilike(sourceEndpoints.url, pattern),
        ilike(sourceEndpoints.platform, pattern),
      ),
    );
  }
  if (parsed.authorizationStatus) {
    conditions.push(
      sql`${latestAuthorizationStatusSql} = ${parsed.authorizationStatus}`,
    );
  }
  const rows = await db
    .select({
      endpointId: sourceEndpoints.id,
      publisherName: entities.canonicalName,
      platform: sourceEndpoints.platform,
      endpointType: sourceEndpoints.endpointType,
      authorizationStatus: latestAuthorizationStatusSql,
      approvalStatus: latestApprovalStatusSql,
      status: sourceEndpoints.status,
      deactivatedAt: sourceEndpoints.deactivatedAt,
      pollIntervalSeconds: sourceEndpoints.pollIntervalSeconds,
      nextPollAt: sourceEndpoints.nextPollAt,
      lastPolledAt: sourceEndpoints.lastPolledAt,
      lastSuccessAt: sourceEndpoints.feedLastSuccessfulAt,
      lastError: sourceEndpoints.feedLastError,
      validationStatus: sourceEndpoints.validationStatus,
      feedVerificationStatus: sourceEndpoints.feedVerificationStatus,
      termsReviewed: sourceEndpoints.termsReviewed,
      robotsDirective: sourceEndpoints.robotsDirective,
    })
    .from(sourceEndpoints)
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(entities.canonicalName), asc(sourceEndpoints.id));

  const endpointIds = rows.map((row) => row.endpointId);
  const latestRuns =
    endpointIds.length > 0
      ? await db
          .select({
            endpointId: ingestionRuns.endpointId,
            status: ingestionRuns.status,
            errorCode: ingestionRuns.errorCode,
            startedAt: ingestionRuns.startedAt,
          })
          .from(ingestionRuns)
          .where(inArray(ingestionRuns.endpointId, endpointIds))
          .orderBy(desc(ingestionRuns.startedAt))
      : [];
  const latestRunByEndpoint = new Map<
    string,
    { status: string; errorCode: string | null }
  >();
  for (const run of latestRuns) {
    if (!latestRunByEndpoint.has(run.endpointId)) {
      latestRunByEndpoint.set(run.endpointId, {
        status: run.status,
        errorCode: run.errorCode,
      });
    }
  }

  const entries: SchedulableSourceEntry[] = rows.map((row) => {
    const active = row.status === "active" && row.deactivatedAt === null;
    const latestRun = latestRunByEndpoint.get(row.endpointId) ?? null;
    return {
      endpointId: row.endpointId,
      publisherName: row.publisherName,
      platform: row.platform,
      endpointType: row.endpointType,
      authorizationStatus: row.authorizationStatus ?? "no_policy_review",
      approvalStatus: row.approvalStatus,
      active,
      status: row.status,
      pollIntervalSeconds: row.pollIntervalSeconds,
      nextPollAt: row.nextPollAt,
      lastPolledAt: row.lastPolledAt,
      lastSuccessAt: row.lastSuccessAt,
      lastError: row.lastError,
      validationStatus: row.validationStatus,
      termsReviewed: row.termsReviewed,
      robotsDirective: row.robotsDirective,
      health: sourceHealthState({
        endpointRegistered: true,
        feedVerificationStatus: row.feedVerificationStatus,
        active,
        latestRunStatus: latestRun?.status ?? null,
        latestRunErrorCode: latestRun?.errorCode ?? null,
        lastSuccessfulAt: row.lastSuccessAt,
        now,
      }),
    };
  });
  const filtered =
    parsed.active === undefined
      ? entries
      : entries.filter((entry) => entry.active === parsed.active);
  const byHealth = parsed.health
    ? filtered.filter((entry) => entry.health === parsed.health)
    : filtered;
  const offset = (parsed.page - 1) * parsed.pageSize;
  return {
    page: parsed.page,
    pageSize: parsed.pageSize,
    total: byHealth.length,
    rows: byHealth.slice(offset, offset + parsed.pageSize),
  };
}

const intervalSchema = (bounds: { minSeconds: number; maxSeconds: number }) =>
  z.number().int().min(bounds.minSeconds).max(bounds.maxSeconds);

const rationaleSchema = z.string().trim().min(10).max(1000);
const actorSchema = z.string().uuid().nullish();

export class SourceOperationsError extends Error {
  constructor(
    message: string,
    readonly code:
      | "not_found"
      | "terms_not_reviewed"
      | "policy_not_approved"
      | "robots_disallowed"
      | "invalid_interval",
  ) {
    super(message);
    this.name = "SourceOperationsError";
  }
}

export type SourceOperationalSettingsInput = {
  endpointId: string;
  active: boolean;
  pollIntervalSeconds: number;
  actorUserId?: string | null;
  rationale: string;
};

export type SourceOperationalSettingsResult = {
  endpointId: string;
  previousActive: boolean;
  active: boolean;
  previousPollIntervalSeconds: number;
  pollIntervalSeconds: number;
  policyReviewId: string | null;
  activationHistoryId: string | null;
  changed: boolean;
};

function activationState(input: {
  active: boolean;
  suspended: boolean;
}): "active" | "inactive" | "suspended" {
  if (input.active) return "active";
  return input.suspended ? "suspended" : "inactive";
}

/**
 * Applies source operational settings. Activation requires reviewed terms, an
 * approved latest collection-policy review, and a robots directive that does
 * not disallow collection. Policy and activation history tables are reused.
 */
export async function applySourceOperationalSettings(
  input: SourceOperationalSettingsInput,
): Promise<SourceOperationalSettingsResult> {
  const endpointId = z.string().uuid().parse(input.endpointId);
  const active = z.boolean().parse(input.active);
  const pollIntervalSeconds = intervalSchema(sourcePollIntervalBounds).parse(
    input.pollIntervalSeconds,
  );
  const actorUserId = actorSchema.parse(input.actorUserId ?? null);
  const rationale = rationaleSchema.parse(input.rationale);
  return db.transaction(async (transaction) => {
    const [endpoint] = await transaction
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, endpointId))
      .limit(1)
      .for("update");
    if (!endpoint) {
      throw new SourceOperationsError(
        "Source endpoint was not found",
        "not_found",
      );
    }
    const currentlyActive =
      endpoint.status === "active" && endpoint.deactivatedAt === null;
    const [policy] = await transaction
      .select({
        id: sourceCollectionPolicyReviews.id,
        approvalStatus: sourceCollectionPolicyReviews.approvalStatus,
        authorizationStatus: sourceCollectionPolicyReviews.authorizationStatus,
      })
      .from(sourceCollectionPolicyReviews)
      .where(eq(sourceCollectionPolicyReviews.sourceEndpointId, endpointId))
      .orderBy(
        desc(sourceCollectionPolicyReviews.reviewedAt),
        desc(sourceCollectionPolicyReviews.createdAt),
      )
      .limit(1);
    if (active && !currentlyActive) {
      if (!endpoint.termsReviewed) {
        throw new SourceOperationsError(
          "Activation requires reviewed terms for this endpoint",
          "terms_not_reviewed",
        );
      }
      if (!policy || policy.approvalStatus !== "approved") {
        throw new SourceOperationsError(
          "Activation requires an approved collection policy review",
          "policy_not_approved",
        );
      }
      if (/disallow/i.test(endpoint.robotsDirective ?? "")) {
        throw new SourceOperationsError(
          `Activation refused: robots directive is ${endpoint.robotsDirective}`,
          "robots_disallowed",
        );
      }
    }
    const activeChanged = active !== currentlyActive;
    const intervalChanged =
      endpoint.pollIntervalSeconds !== pollIntervalSeconds;
    if (!activeChanged && !intervalChanged) {
      return {
        endpointId,
        previousActive: currentlyActive,
        active: currentlyActive,
        previousPollIntervalSeconds: endpoint.pollIntervalSeconds,
        pollIntervalSeconds: endpoint.pollIntervalSeconds,
        policyReviewId: policy?.id ?? null,
        activationHistoryId: null,
        changed: false,
      };
    }
    await transaction
      .update(sourceEndpoints)
      .set({
        ...(activeChanged
          ? {
              status: active ? "active" : "inactive",
              deactivatedAt: active ? null : new Date(),
            }
          : {}),
        pollIntervalSeconds,
        nextPollAt: active
          ? new Date(Date.now() + pollIntervalSeconds * 1000)
          : endpoint.nextPollAt,
      })
      .where(eq(sourceEndpoints.id, endpointId));
    let activationHistoryId: string | null = null;
    if (activeChanged) {
      const previousState = activationState({
        active: currentlyActive,
        suspended: endpoint.status === "suspended",
      });
      const [history] = await transaction
        .insert(sourceActivationHistory)
        .values({
          sourceEndpointId: endpointId,
          previousState,
          nextState: activationState({
            active,
            suspended: false,
          }),
          reason: rationale,
          reviewerUserId: actorUserId ?? null,
          reviewerLabel: actorUserId ?? "local_operator",
          policyReviewId: policy?.id ?? null,
        })
        .returning({ id: sourceActivationHistory.id });
      activationHistoryId = history?.id ?? null;
    }
    await transaction.insert(auditEvents).values({
      actorUserId: actorUserId ?? null,
      action: "source.operational_settings_updated",
      targetType: "source_endpoint",
      targetId: endpointId,
      metadata: {
        previousActive: currentlyActive,
        active,
        previousPollIntervalSeconds: endpoint.pollIntervalSeconds,
        pollIntervalSeconds,
        rationale,
        policyReviewId: policy?.id ?? null,
        activationHistoryId,
      },
    });
    return {
      endpointId,
      previousActive: currentlyActive,
      active,
      previousPollIntervalSeconds: endpoint.pollIntervalSeconds,
      pollIntervalSeconds,
      policyReviewId: policy?.id ?? null,
      activationHistoryId,
      changed: true,
    };
  });
}

export type ProviderScheduleSettingsInput = {
  providerKey: ProviderKey;
  pollIntervalSeconds: number;
  enabled: boolean;
  actorUserId?: string | null;
  rationale: string;
};

export type ProviderScheduleSettingsResult = {
  providerKey: ProviderKey;
  enabled: boolean;
  pollIntervalSeconds: number;
  previousEnabled: boolean | null;
  previousPollIntervalSeconds: number | null;
};

/** Bounded, adapter-validated, audited provider schedule settings. */
export async function applyProviderScheduleSettings(
  input: ProviderScheduleSettingsInput,
): Promise<ProviderScheduleSettingsResult> {
  const providerKey = z.enum(providerKeys).parse(input.providerKey);
  const pollIntervalSeconds = intervalSchema(providerPollIntervalBounds).parse(
    input.pollIntervalSeconds,
  );
  const enabled = z.boolean().parse(input.enabled);
  const actorUserId = actorSchema.parse(input.actorUserId ?? null);
  const rationale = rationaleSchema.parse(input.rationale);
  const adapter = providerAdapters[providerKey];
  return db.transaction(async (transaction) => {
    const [existing] = await transaction
      .select({
        enabled: ingestionProviders.enabled,
        pollIntervalSeconds: ingestionProviders.pollIntervalSeconds,
      })
      .from(ingestionProviders)
      .where(eq(ingestionProviders.providerKey, providerKey))
      .limit(1)
      .for("update");
    const [row] = await transaction
      .insert(ingestionProviders)
      .values({
        providerKey,
        displayName: adapter.displayName,
        enabled,
        eligibility: "development_only",
        pollIntervalSeconds,
        docsUrl: adapter.docsUrl,
        lastConfiguredAt: new Date(),
      })
      .onConflictDoUpdate({
        target: ingestionProviders.providerKey,
        set: {
          enabled,
          pollIntervalSeconds,
          displayName: adapter.displayName,
          docsUrl: adapter.docsUrl,
          lastConfiguredAt: new Date(),
        },
      })
      .returning();
    if (!row) throw new Error("Provider schedule settings could not be stored");
    await transaction.insert(auditEvents).values({
      actorUserId: actorUserId ?? null,
      action: "provider.schedule_updated",
      targetType: "ingestion_provider",
      targetId: providerKey,
      metadata: {
        previousEnabled: existing?.enabled ?? null,
        enabled,
        previousPollIntervalSeconds: existing?.pollIntervalSeconds ?? null,
        pollIntervalSeconds,
        rationale,
      },
    });
    return {
      providerKey,
      enabled: row.enabled,
      pollIntervalSeconds: row.pollIntervalSeconds,
      previousEnabled: existing?.enabled ?? null,
      previousPollIntervalSeconds: existing?.pollIntervalSeconds ?? null,
    };
  });
}
