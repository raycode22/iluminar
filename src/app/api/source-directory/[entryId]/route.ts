import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  entities,
  entitySourceRoleReviewHistory,
  entitySourceRoles,
  feedVerificationAttempts,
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

export async function GET(
  request: Request,
  context: { params: Promise<{ entryId: string }> },
) {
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
    const { entryId } = z
      .object({ entryId: z.string().uuid() })
      .parse(await context.params);
    const [row] = await db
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
      .where(eq(sourceDirectoryEntries.id, entryId))
      .limit(1);
    if (!row) {
      return Response.json(
        {
          error: {
            code: "NOT_FOUND",
            message: "Source directory entry not found",
          },
        },
        { status: 404 },
      );
    }

    const [policy] = row.endpoint
      ? await db
          .select()
          .from(sourceCollectionPolicyReviews)
          .where(
            eq(sourceCollectionPolicyReviews.sourceEndpointId, row.endpoint.id),
          )
          .orderBy(desc(sourceCollectionPolicyReviews.reviewedAt))
          .limit(1)
      : [];
    const [roles, attempts, roleReviewHistory] = await Promise.all([
      db
        .select()
        .from(entitySourceRoles)
        .where(eq(entitySourceRoles.entityId, row.entity.id)),
      row.endpoint
        ? db
            .select()
            .from(feedVerificationAttempts)
            .where(
              eq(feedVerificationAttempts.sourceEndpointId, row.endpoint.id),
            )
            .orderBy(desc(feedVerificationAttempts.checkedAt))
            .limit(100)
        : Promise.resolve([]),
      db
        .select({
          history: entitySourceRoleReviewHistory,
          role: entitySourceRoles.role,
        })
        .from(entitySourceRoleReviewHistory)
        .innerJoin(
          entitySourceRoles,
          eq(
            entitySourceRoleReviewHistory.entitySourceRoleId,
            entitySourceRoles.id,
          ),
        )
        .where(
          inArray(
            entitySourceRoleReviewHistory.entitySourceRoleId,
            db
              .select({ id: entitySourceRoles.id })
              .from(entitySourceRoles)
              .where(eq(entitySourceRoles.entityId, row.entity.id)),
          ),
        )
        .orderBy(desc(entitySourceRoleReviewHistory.createdAt))
        .limit(100),
    ]);

    return Response.json({
      data: {
        // Explicit reader projection of the directory snapshot.
        id: row.entry.id,
        entityId: row.entry.entityId,
        displayName: row.entry.displayName,
        sourceType: row.entry.sourceType,
        coverageFocus: row.entry.coverageFocus,
        websiteUrl: row.entry.websiteUrl,
        candidateFeedUrl: row.entry.candidateFeedUrl,
        feedStatusClaim: row.entry.feedStatusClaim,
        socialPresenceNotes: row.entry.socialPresenceNotes,
        verificationNotes: row.entry.verificationNotes,
        notes: row.entry.notes,
        rawHeaders: row.entry.rawHeaders,
        rawCells: row.entry.rawCells,
        endpointId: row.entry.endpointId,
        entity: { id: row.entity.id, name: row.entity.canonicalName },
        endpoint: row.endpoint
          ? {
              id: row.endpoint.id,
              url: row.endpoint.url,
              status: row.endpoint.status,
              validationStatus: row.endpoint.validationStatus,
              feedVerificationStatus: row.endpoint.feedVerificationStatus,
              feedLastCheckedAt: row.endpoint.feedLastCheckedAt,
              feedLastSuccessfulAt: row.endpoint.feedLastSuccessfulAt,
              feedLastError: row.endpoint.feedLastError,
              feedParserResult: row.endpoint.feedParserResult,
              feedVerificationMethod: row.endpoint.feedVerificationMethod,
              language: row.endpoint.language,
              geographicCoverage: row.endpoint.geographicCoverage,
              termsReviewed: row.endpoint.termsReviewed,
              deactivatedAt: row.endpoint.deactivatedAt,
            }
          : null,
        policy: policy
          ? {
              approvalStatus: policy.approvalStatus,
              authorizationStatus: policy.authorizationStatus,
              collectionMethod: policy.collectionMethod,
              termsUrl: policy.termsUrl,
              reviewedAt: policy.reviewedAt,
              restrictions: policy.restrictions,
              approvedScope: policy.approvedScope,
              approvedMetadataFields: policy.approvedMetadataFields,
              retentionRestriction: policy.retentionRestriction,
              attributionRequirement: policy.attributionRequirement,
              excerptRestriction: policy.excerptRestriction,
              commercialUseRestriction: policy.commercialUseRestriction,
              reviewDueAt: policy.reviewDueAt,
              expiresAt: policy.expiresAt,
            }
          : null,
        roles: roles.map((role) =>
          redactReviewerIdentities(
            {
              id: role.id,
              role: role.role,
              reviewStatus: role.reviewStatus,
              rationale: role.rationale,
              evidenceReferences: role.evidenceReferences,
              reviewedAt: role.reviewedAt,
            },
            canViewReviewerIdentities,
          ),
        ),
        verificationHistory: attempts.map((attempt) =>
          redactReviewerIdentities(
            {
              id: attempt.id,
              status: attempt.status,
              robotsStatus: attempt.robotsStatus,
              httpStatus: attempt.httpStatus,
              parserResult: attempt.parserResult,
              error: attempt.error,
              method: attempt.method,
              checkedAt: attempt.checkedAt,
              initiatedByUserId: attempt.initiatedByUserId,
            },
            canViewReviewerIdentities,
          ),
        ),
        roleReviewHistory: roleReviewHistory.map((row) => ({
          role: row.role,
          history: redactReviewerIdentities(
            {
              id: row.history.id,
              reviewerUserId: row.history.reviewerUserId,
              previousStatus: row.history.previousStatus,
              nextStatus: row.history.nextStatus,
              rationale: row.history.rationale,
              evidenceReferences: row.history.evidenceReferences,
              createdAt: row.history.createdAt,
            },
            canViewReviewerIdentities,
            "null",
          ),
        })),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
