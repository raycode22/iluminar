import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  ingestionProviders,
  ingestionRuns,
  providerArticleProvenance,
  providerCollectionState,
  providerQuotaSnapshots,
  sourceCollectionPolicyReviews,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  providerAdapters,
  providerIsCredentialConfigured,
} from "@/modules/providers/registry";
import { providerKeys, type ProviderKey } from "@/modules/providers/types";
import {
  summarizeSourceCoverage,
  type SourceCoverageEntry,
  type SourceCoverageSource,
  type SourceCoverageTotals,
} from "@/modules/source-operations/coverage-rules";

const inputSchema = z.object({
  now: z.coerce.date().default(() => new Date()),
  windowDays: z.number().int().min(1).max(365).default(30),
});

export type SourceCoverageReportInput = z.input<typeof inputSchema>;

export type ProviderChannelCoverage = {
  providerKey: ProviderKey;
  displayName: string;
  enabled: boolean;
  eligibility: "development_only" | "production_eligible";
  credentialConfigured: boolean;
  circuitState: string;
  consecutiveFailures: number;
  cooldownUntil: Date | null;
  lastSuccessfulAt: Date | null;
  quota: {
    remaining: number | null;
    limit: number | null;
    resetAt: Date | null;
    rateLimited: boolean;
    capturedAt: Date | null;
  } | null;
  provenanceRecordsInWindow: number;
  deliveredContentItems: number;
  acceptedRecords: number;
  duplicateRecords: number;
  rejectedRecords: number;
  correctlyAttributedRecords: number;
  attributionConflicts: number;
  uniquePublishers: number;
};

export type SourceCoverageReport = {
  generatedAt: Date;
  methodVersion: string;
  window: { start: Date; end: Date; days: number };
  denominatorPolicy: string;
  totals: SourceCoverageTotals;
  sources: SourceCoverageSource[];
  unavailable: Array<{
    endpointId: string;
    publisherName: string;
    blockers: string[];
  }>;
  providerChannels: {
    keptSeparate: true;
    channels: ProviderChannelCoverage[];
  };
  disclosure: string;
};

const methodVersion = "source-coverage-v1";

const denominatorPolicy =
  "Eligible = a registered RSS/Atom source whose latest policy review authorizes metadata collection and whose feed is live-verified. The operational rate is operational/eligible; eligible sources with zero records or a failed latest run remain in the denominator. Provider API channels are reported separately and are never counted as registered sources or as publishers.";

const disclosure =
  "This report describes only the persisted records in the stated observation window and the configuration observed at generation time. A missing source record is an observed coverage gap for this sample, not proof of suppression, censorship, coordination, or editorial intent. Feed availability is not collection permission.";

function normalizedName(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export async function getSourceCoverageReport(
  input: SourceCoverageReportInput = {},
): Promise<SourceCoverageReport> {
  const { now, windowDays } = inputSchema.parse(input);
  const windowStart = new Date(
    now.getTime() - windowDays * 24 * 60 * 60 * 1000,
  );

  return db.transaction(async (tx) => {
    const endpointRows = await tx
      .select({
        id: sourceEndpoints.id,
        url: sourceEndpoints.url,
        endpointType: sourceEndpoints.endpointType,
        status: sourceEndpoints.status,
        deactivatedAt: sourceEndpoints.deactivatedAt,
        feedVerificationStatus: sourceEndpoints.feedVerificationStatus,
        feedLastCheckedAt: sourceEndpoints.feedLastCheckedAt,
        feedLastSuccessfulAt: sourceEndpoints.feedLastSuccessfulAt,
        feedLastError: sourceEndpoints.feedLastError,
        publisherName: entities.canonicalName,
        ownerMetadata: entities.metadata,
        endpointMetadata: sourceEndpoints.metadata,
      })
      .from(sourceEndpoints)
      .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
      .orderBy(sourceEndpoints.url);

    const isProviderEndpoint = (row: (typeof endpointRows)[number]) =>
      row.ownerMetadata?.apiProvider === true ||
      row.endpointMetadata?.apiProvider === true;
    const rssEndpoints = endpointRows.filter(
      (row) => row.endpointType === "rss_atom" && !isProviderEndpoint(row),
    );
    const rssEndpointById = new Map(rssEndpoints.map((row) => [row.id, row]));
    const providerEndpoints = endpointRows.filter(isProviderEndpoint);
    const providerEndpointById = new Map(
      providerEndpoints.map((row) => [
        row.id,
        {
          providerKey:
            typeof row.endpointMetadata?.providerKey === "string"
              ? (row.endpointMetadata.providerKey as ProviderKey)
              : null,
          channelName: row.publisherName,
        },
      ]),
    );

    const policyRows = await tx
      .select({
        endpointId: sourceCollectionPolicyReviews.sourceEndpointId,
        authorizationStatus: sourceCollectionPolicyReviews.authorizationStatus,
        approvalStatus: sourceCollectionPolicyReviews.approvalStatus,
        expiresAt: sourceCollectionPolicyReviews.expiresAt,
        reviewedAt: sourceCollectionPolicyReviews.reviewedAt,
      })
      .from(sourceCollectionPolicyReviews)
      .orderBy(
        desc(sourceCollectionPolicyReviews.reviewedAt),
        desc(sourceCollectionPolicyReviews.createdAt),
      );
    const policyByEndpoint = new Map<string, (typeof policyRows)[number]>();
    for (const row of policyRows) {
      if (!policyByEndpoint.has(row.endpointId)) {
        policyByEndpoint.set(row.endpointId, row);
      }
    }

    const itemRows = await tx
      .select({
        id: contentItems.id,
        endpointId: contentItems.endpointId,
        collectedAt: contentItems.collectedAt,
        acquisitionMethod: contentItems.acquisitionMethod,
        provenancePublisherName: providerArticleProvenance.publisherName,
        provenanceProviderKey: providerArticleProvenance.providerKey,
        provenanceDisposition: providerArticleProvenance.disposition,
      })
      .from(contentItems)
      .leftJoin(
        providerArticleProvenance,
        eq(providerArticleProvenance.contentItemId, contentItems.id),
      )
      .where(
        and(
          gte(contentItems.collectedAt, windowStart),
          lte(contentItems.collectedAt, now),
        ),
      );

    const itemsById = new Map<
      string,
      {
        endpointId: string;
        collectedAt: Date;
        acquisitionMethod: string;
        publishers: Set<string>;
        providerKeys: Set<string>;
        dispositions: string[];
      }
    >();
    for (const row of itemRows) {
      const current = itemsById.get(row.id) ?? {
        endpointId: row.endpointId,
        collectedAt: row.collectedAt,
        acquisitionMethod: row.acquisitionMethod,
        publishers: new Set<string>(),
        providerKeys: new Set<string>(),
        dispositions: [],
      };
      if (row.provenancePublisherName) {
        current.publishers.add(row.provenancePublisherName);
      }
      if (row.provenanceProviderKey) {
        current.providerKeys.add(row.provenanceProviderKey);
      }
      if (row.provenanceDisposition) {
        current.dispositions.push(row.provenanceDisposition);
      }
      itemsById.set(row.id, current);
    }

    const recordsByEndpoint = new Map<
      string,
      { records: number; conflicts: number }
    >();
    for (const item of itemsById.values()) {
      if (providerEndpointById.has(item.endpointId)) continue;
      const endpoint = rssEndpointById.get(item.endpointId);
      if (!endpoint) continue;
      const current = recordsByEndpoint.get(item.endpointId) ?? {
        records: 0,
        conflicts: 0,
      };
      const publishers = [...item.publishers];
      const correctlyAttributed =
        publishers.length === 0 ||
        publishers.some(
          (publisher) =>
            normalizedName(publisher) ===
            normalizedName(endpoint.publisherName),
        );
      if (correctlyAttributed) current.records += 1;
      else current.conflicts += 1;
      recordsByEndpoint.set(item.endpointId, current);
    }

    const latestRunRows = (await tx.execute(sql`
      SELECT DISTINCT ON (endpoint_id)
        endpoint_id, status, error_code, error_message, started_at
      FROM ${ingestionRuns}
      ORDER BY endpoint_id, started_at DESC
    `)) as unknown as Array<{
      endpoint_id: string;
      status: string;
      error_code: string | null;
      error_message: string | null;
      started_at: string | Date;
    }>;
    const latestRunByEndpoint = new Map(
      Array.from(latestRunRows).map((row) => [
        row.endpoint_id,
        {
          startedAt: new Date(row.started_at),
          status: row.status,
          errorCode: row.error_code,
          errorMessage: row.error_message,
        },
      ]),
    );

    const entries: SourceCoverageEntry[] = rssEndpoints.map((endpoint) => {
      const policy = policyByEndpoint.get(endpoint.id);
      const records = recordsByEndpoint.get(endpoint.id) ?? {
        records: 0,
        conflicts: 0,
      };
      return {
        endpointId: endpoint.id,
        publisherName: endpoint.publisherName,
        feedUrl: endpoint.url,
        feedVerificationStatus: endpoint.feedVerificationStatus,
        authorizationStatus: policy?.authorizationStatus ?? null,
        approvalStatus: policy?.approvalStatus ?? null,
        authorizationExpiresAt: policy?.expiresAt ?? null,
        activationStatus:
          endpoint.status === "active" && endpoint.deactivatedAt === null
            ? "active"
            : endpoint.status,
        recordsInWindow: records.records,
        attributionConflicts: records.conflicts,
        lastFeedCheckedAt: endpoint.feedLastCheckedAt,
        lastFeedSuccessAt: endpoint.feedLastSuccessfulAt,
        feedError: endpoint.feedLastError,
        lastRun: latestRunByEndpoint.get(endpoint.id) ?? null,
        now,
      };
    });

    const summary = summarizeSourceCoverage(entries);

    const providerConfiguration = await tx
      .select({
        providerKey: ingestionProviders.providerKey,
        enabled: ingestionProviders.enabled,
        eligibility: ingestionProviders.eligibility,
      })
      .from(ingestionProviders);
    const configurationByProvider = new Map(
      providerConfiguration.map((row) => [row.providerKey, row]),
    );
    const providerStates = await tx
      .select({
        providerKey: providerCollectionState.providerKey,
        circuitState: providerCollectionState.circuitState,
        consecutiveFailures: providerCollectionState.consecutiveFailures,
        cooldownUntil: providerCollectionState.cooldownUntil,
        lastSuccessfulAt: providerCollectionState.lastSuccessfulAt,
      })
      .from(providerCollectionState);
    const stateByProvider = new Map(
      providerStates.map((row) => [row.providerKey, row]),
    );
    const quotaRows = (await tx.execute(sql`
      SELECT DISTINCT ON (provider_key)
        provider_key, remaining, quota_limit, reset_at, rate_limited, captured_at
      FROM ${providerQuotaSnapshots}
      ORDER BY provider_key, captured_at DESC
    `)) as unknown as Array<{
      provider_key: string;
      remaining: number | null;
      quota_limit: number | null;
      reset_at: string | Date | null;
      rate_limited: boolean;
      captured_at: string | Date;
    }>;
    const quotaByProvider = new Map(
      Array.from(quotaRows).map((row) => [row.provider_key, row]),
    );

    const provenanceRows = await tx
      .select({
        providerKey: providerArticleProvenance.providerKey,
        contentItemId: providerArticleProvenance.contentItemId,
        publisherName: providerArticleProvenance.publisherName,
        disposition: providerArticleProvenance.disposition,
      })
      .from(providerArticleProvenance)
      .where(
        and(
          gte(providerArticleProvenance.fetchedAt, windowStart),
          lte(providerArticleProvenance.fetchedAt, now),
        ),
      );

    const channels: ProviderChannelCoverage[] = providerKeys.map(
      (providerKey) => {
        const adapter = providerAdapters[providerKey];
        const configuration = configurationByProvider.get(providerKey);
        const state = stateByProvider.get(providerKey);
        const quota = quotaByProvider.get(providerKey);
        const channelNames = new Set(
          providerEndpoints
            .filter(
              (row) =>
                providerEndpointById.get(row.id)?.providerKey === providerKey,
            )
            .map((row) => normalizedName(row.publisherName)),
        );
        const rows = provenanceRows.filter(
          (row) => row.providerKey === providerKey,
        );
        const accepted = rows.filter((row) => row.disposition === "accepted");
        const duplicates = rows.filter(
          (row) => row.disposition === "duplicate",
        );
        const rejected = rows.filter((row) =>
          row.disposition.startsWith("rejected"),
        );
        const attributable = [...accepted, ...duplicates];
        const publisherNames = new Set(
          attributable
            .map((row) => normalizedName(row.publisherName))
            .filter((name) => name.length > 0 && name !== "unknown"),
        );
        const correctlyAttributed = attributable.filter((row) => {
          const name = normalizedName(row.publisherName);
          return (
            name.length > 0 && name !== "unknown" && !channelNames.has(name)
          );
        }).length;
        return {
          providerKey,
          displayName: adapter.displayName,
          enabled: configuration?.enabled ?? false,
          eligibility:
            configuration?.eligibility === "production_eligible"
              ? "production_eligible"
              : "development_only",
          credentialConfigured: providerIsCredentialConfigured(providerKey),
          circuitState: state?.circuitState ?? "closed",
          consecutiveFailures: state?.consecutiveFailures ?? 0,
          cooldownUntil: state?.cooldownUntil ?? null,
          lastSuccessfulAt: state?.lastSuccessfulAt ?? null,
          quota: quota
            ? {
                remaining: quota.remaining,
                limit: quota.quota_limit,
                resetAt: quota.reset_at ? new Date(quota.reset_at) : null,
                rateLimited: quota.rate_limited,
                capturedAt: new Date(quota.captured_at),
              }
            : null,
          provenanceRecordsInWindow: rows.length,
          deliveredContentItems: new Set(
            rows
              .map((row) => row.contentItemId)
              .filter((id): id is string => id !== null),
          ).size,
          acceptedRecords: accepted.length,
          duplicateRecords: duplicates.length,
          rejectedRecords: rejected.length,
          correctlyAttributedRecords: correctlyAttributed,
          attributionConflicts: attributable.length - correctlyAttributed,
          uniquePublishers: publisherNames.size,
        };
      },
    );

    return {
      generatedAt: now,
      methodVersion,
      window: { start: windowStart, end: now, days: windowDays },
      denominatorPolicy,
      totals: summary.totals,
      sources: summary.sources,
      unavailable: summary.unavailable,
      providerChannels: { keptSeparate: true, channels },
      disclosure,
    };
  });
}
