import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  entityRelationships,
  ingestionDuplicateDecisions,
  ingestionRuns,
  providerArticleProvenance,
  sourceCollectionPolicyReviews,
  sourceDirectoryEntries,
  sourceEndpoints,
} from "@/server/db/schema";
import { summarizePublisherIndependence } from "@/modules/sources/independence";
import { assessMetadataCompleteness } from "@/modules/sources/metadata-completeness";
import { sourceHealthState } from "@/modules/sources/health";

export async function getSourceIntelligence() {
  const [endpoints, policies, runs, articles, duplicates, provenance] =
    await Promise.all([
      db
        .select({
          endpoint: sourceEndpoints,
          entity: entities,
          directory: sourceDirectoryEntries,
        })
        .from(sourceEndpoints)
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
        .leftJoin(
          sourceDirectoryEntries,
          eq(sourceDirectoryEntries.endpointId, sourceEndpoints.id),
        )
        .orderBy(entities.canonicalName),
      db
        .select()
        .from(sourceCollectionPolicyReviews)
        .orderBy(
          desc(sourceCollectionPolicyReviews.reviewedAt),
          desc(sourceCollectionPolicyReviews.createdAt),
        ),
      db.select().from(ingestionRuns).orderBy(desc(ingestionRuns.startedAt)),
      db
        .select({
          endpointId: contentItems.endpointId,
          relevance: contentItems.relevanceClassification,
          value: contentItems.id,
        })
        .from(contentItems),
      db.select().from(ingestionDuplicateDecisions),
      db
        .select({
          providerKey: providerArticleProvenance.providerKey,
          disposition: providerArticleProvenance.disposition,
          publisherName: providerArticleProvenance.publisherName,
        })
        .from(providerArticleProvenance),
    ]);

  const policyByEndpoint = new Map<string, (typeof policies)[number]>();
  for (const policy of policies) {
    if (!policyByEndpoint.has(policy.sourceEndpointId)) {
      policyByEndpoint.set(policy.sourceEndpointId, policy);
    }
  }
  const latestRunByEndpoint = new Map<string, (typeof runs)[number]>();
  for (const run of runs) {
    if (!latestRunByEndpoint.has(run.endpointId)) {
      latestRunByEndpoint.set(run.endpointId, run);
    }
  }

  const rows = endpoints.map(({ endpoint, entity, directory }) => {
    const policy = policyByEndpoint.get(endpoint.id) ?? null;
    const latestRun = latestRunByEndpoint.get(endpoint.id) ?? null;
    const endpointArticles = articles.filter(
      (article) => article.endpointId === endpoint.id,
    );
    const relevance: Record<string, number> = {};
    for (const article of endpointArticles) {
      const key = article.relevance ?? "unassessed";
      relevance[key] = (relevance[key] ?? 0) + 1;
    }
    const endpointDuplicates = duplicates.filter(
      (decision) => decision.endpointId === endpoint.id,
    );
    const channel = endpoint.platform === "api" ? "api_provider" : "rss_atom";
    const providerRecords = provenance.filter(
      (record) => record.providerKey === (endpoint.metadata.providerKey ?? ""),
    );
    const metadata = assessMetadataCompleteness({
      publisherName: entity.canonicalName,
      canonicalDomain: entity.canonicalDomain,
      website: directory?.websiteUrl,
      feedEndpoint: endpoint.url,
      geographicFocus: endpoint.geographicCoverage,
      language: endpoint.language,
      platform: endpoint.platform,
      sourceType: directory?.sourceType,
      publicDocumentationUrl: entity.publicDocumentationUrl,
      verificationStatus: endpoint.feedVerificationStatus,
      lastVerificationDate: endpoint.feedLastCheckedAt?.toISOString(),
    });
    return {
      endpointId: endpoint.id,
      publisherId: entity.id,
      publisherName: entity.canonicalName,
      identityRole: entity.identityRole,
      canonicalDomain: entity.canonicalDomain,
      channel,
      feedUrl: endpoint.url,
      feedVerificationStatus: endpoint.feedVerificationStatus,
      active: endpoint.status === "active" && endpoint.deactivatedAt === null,
      authorizationStatus: policy?.authorizationStatus ?? null,
      approvalStatus: policy?.approvalStatus ?? null,
      termsUrl: policy?.termsUrl ?? null,
      lastSuccessfulCollection:
        endpoint.feedLastSuccessfulAt ?? latestRun?.completedAt ?? null,
      latestRunStatus: latestRun?.status ?? null,
      latestRunAt: latestRun?.startedAt ?? null,
      failureReason: latestRun?.errorMessage ?? endpoint.feedLastError ?? null,
      health: sourceHealthState({
        endpointRegistered: true,
        feedVerificationStatus: endpoint.feedVerificationStatus,
        active: endpoint.status === "active" && endpoint.deactivatedAt === null,
        latestRunStatus: latestRun?.status ?? null,
        latestRunErrorCode: latestRun?.errorCode ?? null,
        lastSuccessfulAt:
          endpoint.feedLastSuccessfulAt ?? latestRun?.completedAt ?? null,
      }),
      metadata,
      attributionCompleteness:
        channel === "api_provider" && providerRecords.length > 0
          ? Math.round(
              (providerRecords.filter((record) => record.publisherName.trim())
                .length /
                providerRecords.length) *
                1000,
            ) / 10
          : channel === "rss_atom" && endpointArticles.length > 0
            ? 100
            : null,
      relevance,
      duplicateRate:
        latestRun && latestRun.itemsSeen > 0
          ? Math.round(
              (latestRun.duplicatesFound / latestRun.itemsSeen) * 1000,
            ) / 10
          : null,
      duplicateDecisions: endpointDuplicates.length,
      unresolvedRecords:
        providerRecords.filter((record) =>
          record.disposition.startsWith("rejected"),
        ).length +
        endpointDuplicates.filter((decision) =>
          ["near_duplicate"].includes(decision.decision),
        ).length,
      geographicFocus: endpoint.geographicCoverage,
      geographicProvenance: endpoint.geographicCoverageProvenance,
      language: endpoint.language,
      languageProvenance: endpoint.languageProvenance,
    };
  });

  const publisherIds = [...new Set(rows.map((row) => row.publisherId))];
  const relationships = publisherIds.length
    ? await db
        .select({
          id: entityRelationships.id,
          subjectEntityId: entityRelationships.subjectEntityId,
          relatedEntityId: entityRelationships.relatedEntityId,
          relationshipType: entityRelationships.relationshipType,
          status: entityRelationships.status,
          validFrom: entityRelationships.validFrom,
          validTo: entityRelationships.validTo,
        })
        .from(entityRelationships)
        .where(inArray(entityRelationships.subjectEntityId, publisherIds))
    : [];
  const identities = publisherIds.map((entityId) => ({
    entityId,
    name:
      endpoints.find((row) => row.entity.id === entityId)?.entity
        .canonicalName ?? entityId,
  }));
  const independence = summarizePublisherIndependence(
    identities,
    relationships,
  );

  return {
    rows,
    summary: {
      registeredSources: endpoints.length,
      registeredPublishers: publisherIds.length,
      publishersWithVerifiedIdentity: new Set(
        endpoints
          .filter(({ entity }) => entity.canonicalDomain !== null)
          .map(({ entity }) => entity.id),
      ).size,
      publishersWithActiveIngestion: new Set(
        rows.filter((row) => row.active).map((row) => row.publisherId),
      ).size,
      publishersWithCollectedArticles: new Set(
        rows
          .filter((row) =>
            Object.values(row.relevance).some((value) => value > 0),
          )
          .map((row) => row.publisherId),
      ).size,
      publishersWithUniqueContributions: new Set(
        rows
          .filter(
            (row) => row.channel === "rss_atom" || row.duplicateDecisions === 0,
          )
          .map((row) => row.publisherId),
      ).size,
      verifiedParentOrganizations: relationships.filter(
        (relationship) => relationship.status === "verified",
      ).length,
      ...independence,
    },
  };
}
