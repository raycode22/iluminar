import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  entities,
  entitySourceRoles,
  sourceCollectionPolicyReviews,
  sourceDirectoryEntries,
  sourceEndpoints,
} from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";
import { redactReviewerIdentities } from "@/modules/auth/reviewer-visibility";
import {
  enforcePublicReadLimit,
  PUBLIC_DIRECTORY_LIMIT_PER_MINUTE,
} from "@/modules/auth/request-rate-limit";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).default(""),
  role: z
    .enum([
      "news_publisher",
      "broadcast_newsroom",
      "radio_newsroom",
      "state_broadcaster",
      "regional_local_publisher",
      "government_communications_agency",
      "official_data_public_information_agency",
      "investigative_organization",
      "fact_checking_organization",
      "media_watchdog",
      "alternative_grassroots_media",
      "news_aggregator",
      "international_news_organization",
      "diaspora_publication",
      "other_unclassified",
    ])
    .optional(),
  feedStatus: z
    .enum([
      "not_checked",
      "live_verified",
      "third_party_listed_not_tested",
      "not_found",
      "invalid_feed",
      "blocked",
      "robots_disallowed",
      "temporarily_unavailable",
      "under_review",
      "no_feed",
    ])
    .optional(),
});

export async function GET(request: Request) {
  // The directory is public; content.read only unlocks reviewer identifiers.
  const viewer = await requirePermission(request, "content.read");
  const canViewReviewerIdentities = viewer.ok;
  try {
    const limited = await enforcePublicReadLimit(
      db,
      request,
      "public-directory",
      { limit: PUBLIC_DIRECTORY_LIMIT_PER_MINUTE },
    );
    if (limited) return limited;
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      search: url.searchParams.get("search") ?? "",
      role: url.searchParams.get("role") ?? undefined,
      feedStatus: url.searchParams.get("feedStatus") ?? undefined,
    });
    const filters = [];
    if (query.search) {
      const pattern = `%${query.search}%`;
      filters.push(
        or(
          ilike(sourceDirectoryEntries.displayName, pattern),
          ilike(sourceDirectoryEntries.sourceType, pattern),
          ilike(sourceDirectoryEntries.coverageFocus, pattern),
          ilike(entities.canonicalName, pattern),
        ),
      );
    }
    if (query.role) {
      filters.push(
        inArray(
          sourceDirectoryEntries.entityId,
          db
            .select({ entityId: entitySourceRoles.entityId })
            .from(entitySourceRoles)
            .where(eq(entitySourceRoles.role, query.role)),
        ),
      );
    }
    if (query.feedStatus === "no_feed") {
      filters.push(isNull(sourceDirectoryEntries.endpointId));
    } else if (query.feedStatus) {
      filters.push(
        eq(sourceEndpoints.feedVerificationStatus, query.feedStatus),
      );
    }
    const where = filters.length ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          entry: sourceDirectoryEntries,
          entity: entities,
          endpoint: sourceEndpoints,
        })
        .from(sourceDirectoryEntries)
        .innerJoin(entities, eq(sourceDirectoryEntries.entityId, entities.id))
        .leftJoin(
          sourceEndpoints,
          eq(sourceDirectoryEntries.endpointId, sourceEndpoints.id),
        )
        .where(where)
        .orderBy(asc(sourceDirectoryEntries.displayName))
        .limit(query.pageSize)
        .offset(offset),
      db
        .select({ value: count() })
        .from(sourceDirectoryEntries)
        .innerJoin(entities, eq(sourceDirectoryEntries.entityId, entities.id))
        .leftJoin(
          sourceEndpoints,
          eq(sourceDirectoryEntries.endpointId, sourceEndpoints.id),
        )
        .where(where),
    ]);

    const endpointIds = rows.flatMap(({ endpoint }) =>
      endpoint ? [endpoint.id] : [],
    );
    const policyReviews = endpointIds.length
      ? await db
          .select()
          .from(sourceCollectionPolicyReviews)
          .where(
            inArray(
              sourceCollectionPolicyReviews.sourceEndpointId,
              endpointIds,
            ),
          )
          .orderBy(desc(sourceCollectionPolicyReviews.reviewedAt))
      : [];
    const latestPolicyByEndpoint = new Map<
      string,
      (typeof policyReviews)[number]
    >();
    for (const review of policyReviews) {
      if (!latestPolicyByEndpoint.has(review.sourceEndpointId)) {
        latestPolicyByEndpoint.set(review.sourceEndpointId, review);
      }
    }
    const entityIds = rows.map(({ entry }) => entry.entityId);
    const roles = entityIds.length
      ? await db
          .select()
          .from(entitySourceRoles)
          .where(inArray(entitySourceRoles.entityId, entityIds))
      : [];
    const rolesByEntity = new Map<string, typeof roles>();
    for (const role of roles) {
      const current = rolesByEntity.get(role.entityId) ?? [];
      current.push(role);
      rolesByEntity.set(role.entityId, current);
    }

    return Response.json({
      data: rows.map(({ entry, entity, endpoint }) => ({
        // Explicit list projection: raw import cells and internal keys stay
        // out of the public directory listing.
        id: entry.id,
        entityId: entry.entityId,
        displayName: entry.displayName,
        sourceType: entry.sourceType,
        coverageFocus: entry.coverageFocus,
        websiteUrl: entry.websiteUrl,
        candidateFeedUrl: entry.candidateFeedUrl,
        feedStatusClaim: entry.feedStatusClaim,
        socialPresenceNotes: entry.socialPresenceNotes,
        verificationNotes: entry.verificationNotes,
        notes: entry.notes,
        entity: { id: entity.id, name: entity.canonicalName },
        endpoint: endpoint
          ? {
              id: endpoint.id,
              url: endpoint.url,
              status: endpoint.status,
              validationStatus: endpoint.validationStatus,
              feedVerificationStatus: endpoint.feedVerificationStatus,
              feedLastCheckedAt: endpoint.feedLastCheckedAt,
              feedLastSuccessfulAt: endpoint.feedLastSuccessfulAt,
              feedLastError: endpoint.feedLastError,
              language: endpoint.language,
              geographicCoverage: endpoint.geographicCoverage,
              active: endpoint.status === "active" && !endpoint.deactivatedAt,
              termsReviewed: endpoint.termsReviewed,
            }
          : null,
        policy: endpoint
          ? (() => {
              const review = latestPolicyByEndpoint.get(endpoint.id);
              return review
                ? {
                    approvalStatus: review.approvalStatus,
                    authorizationStatus: review.authorizationStatus,
                    collectionMethod: review.collectionMethod,
                    termsUrl: review.termsUrl,
                    reviewedAt: review.reviewedAt,
                  }
                : null;
            })()
          : null,
        roles: (rolesByEntity.get(entry.entityId) ?? []).map((role) =>
          redactReviewerIdentities(
            {
              id: role.id,
              role: role.role,
              reviewStatus: role.reviewStatus,
            },
            canViewReviewerIdentities,
          ),
        ),
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
