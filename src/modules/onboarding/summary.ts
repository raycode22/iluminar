import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  entityRelationships,
  publisherCorrespondence,
  sourceCollectionPolicyReviews,
  sourceDirectoryEntries,
  sourceEndpoints,
} from "@/server/db/schema";
import { summarizePublisherIndependence } from "@/modules/sources/independence";

export const authorizationFilterValues = [
  "not_reviewed",
  "research_required",
  "permission_requested",
  "awaiting_response",
  "authorized_metadata",
  "authorized_licensed",
  "restricted",
  "declined",
  "expired",
  "under_legal_review",
  "policy_unclear",
  "active_collection",
  "suspended",
] as const;

export type AuthorizationFilter = (typeof authorizationFilterValues)[number];

const authorizedStates = new Set([
  "authorized_metadata",
  "authorized_licensed",
]);

export async function getOnboardingOverview(
  input: { filter?: AuthorizationFilter; search?: string } = {},
) {
  const entries = await db
    .select({
      entryId: sourceDirectoryEntries.id,
      displayName: sourceDirectoryEntries.displayName,
      sourceType: sourceDirectoryEntries.sourceType,
      websiteUrl: sourceDirectoryEntries.websiteUrl,
      entityId: entities.id,
      endpointId: sourceEndpoints.id,
      feedUrl: sourceEndpoints.url,
      feedVerificationStatus: sourceEndpoints.feedVerificationStatus,
      endpointStatus: sourceEndpoints.status,
      deactivatedAt: sourceEndpoints.deactivatedAt,
      language: sourceEndpoints.language,
      geographicCoverage: sourceEndpoints.geographicCoverage,
    })
    .from(sourceDirectoryEntries)
    .innerJoin(entities, eq(sourceDirectoryEntries.entityId, entities.id))
    .leftJoin(
      sourceEndpoints,
      eq(sourceDirectoryEntries.endpointId, sourceEndpoints.id),
    )
    .orderBy(entities.canonicalName);

  const endpointIds = entries.flatMap((entry) =>
    entry.endpointId ? [entry.endpointId] : [],
  );
  const policies = endpointIds.length
    ? await db
        .select()
        .from(sourceCollectionPolicyReviews)
        .where(
          inArray(sourceCollectionPolicyReviews.sourceEndpointId, endpointIds),
        )
        .orderBy(desc(sourceCollectionPolicyReviews.reviewedAt))
    : [];
  const latestPolicy = new Map<string, (typeof policies)[number]>();
  for (const policy of policies) {
    if (!latestPolicy.has(policy.sourceEndpointId)) {
      latestPolicy.set(policy.sourceEndpointId, policy);
    }
  }

  const correspondence = endpointIds.length
    ? await db
        .select()
        .from(publisherCorrespondence)
        .where(inArray(publisherCorrespondence.sourceEndpointId, endpointIds))
        .orderBy(desc(publisherCorrespondence.occurredAt))
    : [];
  const correspondenceByEndpoint = new Map<string, typeof correspondence>();
  for (const record of correspondence) {
    correspondenceByEndpoint.set(record.sourceEndpointId, [
      ...(correspondenceByEndpoint.get(record.sourceEndpointId) ?? []),
      record,
    ]);
  }

  const articleCounts = await db
    .select({ endpointId: contentItems.endpointId })
    .from(contentItems);
  const ingestedEndpointIds = new Set(
    articleCounts.map((row) => row.endpointId),
  );

  const now = new Date();
  const rows = entries.map((entry) => {
    const policy = entry.endpointId
      ? (latestPolicy.get(entry.endpointId) ?? null)
      : null;
    const records = entry.endpointId
      ? (correspondenceByEndpoint.get(entry.endpointId) ?? [])
      : [];
    const active =
      entry.endpointStatus === "active" && entry.deactivatedAt === null;
    const expired = policy?.expiresAt ? policy.expiresAt <= now : false;
    return {
      ...entry,
      authorizationStatus: policy?.authorizationStatus ?? null,
      approvalStatus: policy?.approvalStatus ?? null,
      termsUrl: policy?.termsUrl ?? null,
      reviewedAt: policy?.reviewedAt ?? null,
      expiresAt: policy?.expiresAt ?? null,
      policyId: policy?.id ?? null,
      restrictions: policy?.restrictions ?? [],
      approvedScope: policy?.approvedScope ?? null,
      approvedMetadataFields: policy?.approvedMetadataFields ?? [],
      hasArticles: entry.endpointId
        ? ingestedEndpointIds.has(entry.endpointId)
        : false,
      active,
      expired,
      correspondenceCount: records.length,
      lastCorrespondenceAt: records[0]?.occurredAt ?? null,
    };
  });

  const matches = (
    row: (typeof rows)[number],
    filter?: AuthorizationFilter,
  ) => {
    if (!filter) return true;
    switch (filter) {
      case "policy_unclear":
        return row.authorizationStatus === null && Boolean(row.endpointId);
      case "active_collection":
        return (
          row.active && authorizedStates.has(row.authorizationStatus ?? "")
        );
      case "suspended":
        return row.endpointStatus === "suspended";
      default:
        return row.authorizationStatus === filter;
    }
  };

  const search = input.search?.trim().toLocaleLowerCase();
  const filteredRows = rows.filter(
    (row) =>
      matches(row, input.filter) &&
      (!search || row.displayName.toLocaleLowerCase().includes(search)),
  );

  const publisherRows = rows.filter((row) => row.endpointId);
  const latestStates = publisherRows.map((row) => row.authorizationStatus);
  const correspondenceKinds = new Set(correspondence.map((row) => row.kind));

  const ingestedPublisherIds = [
    ...new Set(
      publisherRows.filter((row) => row.hasArticles).map((row) => row.entityId),
    ),
  ];
  const relationships = ingestedPublisherIds.length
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
        .where(
          inArray(entityRelationships.subjectEntityId, ingestedPublisherIds),
        )
    : [];
  const independence = summarizePublisherIndependence(
    ingestedPublisherIds.map((entityId) => ({ entityId, name: entityId })),
    relationships,
  );

  return {
    summary: {
      registeredPublishers: {
        value: rows.length,
        denominator: "directory entries",
      },
      verifiedWebsites: {
        value: rows.filter((row) => row.websiteUrl).length,
        denominator: `${rows.length} directory entries`,
      },
      verifiedFeeds: {
        value: new Set(
          publisherRows
            .filter((row) => row.feedVerificationStatus === "live_verified")
            .map((row) => row.endpointId),
        ).size,
        denominator: `${publisherRows.length} registered endpoints`,
      },
      researchedPolicies: {
        value: publisherRows.filter((row) => row.policyId).length,
        denominator: `${publisherRows.length} registered endpoints`,
      },
      permissionRequired: {
        value: latestStates.filter((state) =>
          [
            "research_required",
            "permission_requested",
            "awaiting_response",
          ].includes(state ?? ""),
        ).length,
        denominator: `${publisherRows.length} registered endpoints`,
      },
      requestsPrepared: {
        value: correspondenceKinds.has("request_prepared") ? 1 : 0,
        denominator: "distinct correspondence records",
      },
      requestsSubmitted: {
        value: correspondence.filter((row) => row.kind === "request_submitted")
          .length,
        denominator: "distinct correspondence records",
      },
      responsesReceived: {
        value: correspondence.filter((row) =>
          [
            "publisher_response",
            "clarification",
            "permission_granted",
            "permission_declined",
            "permission_withdrawn",
          ].includes(row.kind),
        ).length,
        denominator: "distinct correspondence records",
      },
      approvedPublishers: {
        value: latestStates.filter((state) => authorizedStates.has(state ?? ""))
          .length,
        denominator: `${publisherRows.length} registered endpoints`,
      },
      activeAuthorizedPublishers: {
        value: rows.filter(
          (row) =>
            row.active &&
            authorizedStates.has(row.authorizationStatus ?? "") &&
            !row.expired,
        ).length,
        denominator: `${publisherRows.length} registered endpoints`,
      },
      publishersWithIngestedArticles: {
        value: ingestedPublisherIds.length,
        denominator: `${publisherRows.length} publishers with endpoints`,
      },
      confirmedIndependentPublishers: {
        value: independence.confirmedIndependentPublishers,
        denominator: `${independence.uniquePublishers} publishers in collected data`,
      },
      publishersWithUnknownOwnership: {
        value: independence.unknownOwnershipPublishers,
        denominator: `${independence.uniquePublishers} publishers in collected data`,
      },
    },
    rows: filteredRows,
  };
}
