import { count, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  entityRelationships,
  sourceCollectionPolicyReviews,
  sourceDirectoryEntries,
  sourceEndpoints,
} from "@/server/db/schema";
import { summarizePublisherIndependence } from "@/modules/sources/independence";

export type LandscapeSourceRow = {
  endpointId: string;
  publisherId: string;
  publisherName: string;
  feedUrl: string;
  feedVerificationStatus: string;
  endpointStatus: string;
  deactivatedAt: Date | null;
  language: string | null;
  geographicCoverage: string[];
  articleCount: number;
  authorizationStatus: string | null;
  approvalStatus: string | null;
  policyReviewedAt: Date | null;
};

export async function getMediaLandscape() {
  const [registeredCount] = await db
    .select({ value: count() })
    .from(sourceDirectoryEntries);

  const endpointRows = await db
    .select({
      endpointId: sourceEndpoints.id,
      publisherId: entities.id,
      publisherName: entities.canonicalName,
      feedUrl: sourceEndpoints.url,
      feedVerificationStatus: sourceEndpoints.feedVerificationStatus,
      endpointStatus: sourceEndpoints.status,
      deactivatedAt: sourceEndpoints.deactivatedAt,
      language: sourceEndpoints.language,
      geographicCoverage: sourceEndpoints.geographicCoverage,
    })
    .from(sourceEndpoints)
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .orderBy(entities.canonicalName);

  const policies = endpointRows.length
    ? await db
        .select()
        .from(sourceCollectionPolicyReviews)
        .where(
          inArray(
            sourceCollectionPolicyReviews.sourceEndpointId,
            endpointRows.map((row) => row.endpointId),
          ),
        )
        .orderBy(desc(sourceCollectionPolicyReviews.reviewedAt))
    : [];
  const latestPolicy = new Map<string, (typeof policies)[number]>();
  for (const policy of policies) {
    if (!latestPolicy.has(policy.sourceEndpointId)) {
      latestPolicy.set(policy.sourceEndpointId, policy);
    }
  }

  const articleCounts = await db
    .select({ endpointId: contentItems.endpointId, value: count() })
    .from(contentItems)
    .groupBy(contentItems.endpointId);
  const articlesByEndpoint = new Map(
    articleCounts.map((row) => [row.endpointId, Number(row.value)]),
  );

  const publisherIds = [...new Set(endpointRows.map((row) => row.publisherId))];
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

  const rows: LandscapeSourceRow[] = endpointRows.map((row) => {
    const policy = latestPolicy.get(row.endpointId);
    return {
      ...row,
      articleCount: articlesByEndpoint.get(row.endpointId) ?? 0,
      authorizationStatus: policy?.authorizationStatus ?? null,
      approvalStatus: policy?.approvalStatus ?? null,
      policyReviewedAt: policy?.reviewedAt ?? null,
    };
  });

  const identities = publisherIds.map((entityId) => ({
    entityId,
    name:
      endpointRows.find((row) => row.publisherId === entityId)?.publisherName ??
      entityId,
  }));
  const independence = summarizePublisherIndependence(
    identities,
    relationships,
  );

  return {
    rows,
    registeredSources: Number(registeredCount?.value ?? 0),
    verifiedFeeds: rows.filter(
      (row) => row.feedVerificationStatus === "live_verified",
    ).length,
    authorizedSources: rows.filter(
      (row) =>
        row.approvalStatus === "approved" &&
        ["authorized_metadata", "authorized_licensed"].includes(
          row.authorizationStatus ?? "",
        ),
    ).length,
    activeSources: rows.filter(
      (row) => row.endpointStatus === "active" && !row.deactivatedAt,
    ).length,
    ingestedSources: rows.filter((row) => row.articleCount > 0).length,
    confirmedIndependentPublishers: independence.confirmedIndependentPublishers,
    unknownOwnershipPublishers: independence.unknownOwnershipPublishers,
    parentGroups: independence.parentGroups,
    uniquePublishers: independence.uniquePublishers,
    multiOutletGroups: independence.multiOutletGroups,
    regionalSources: rows.filter((row) => row.geographicCoverage.length > 0)
      .length,
    languages: [
      ...new Set(rows.flatMap((row) => (row.language ? [row.language] : []))),
    ],
  };
}
