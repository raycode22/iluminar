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
import { handleApiError } from "@/server/api";

export async function GET(
  _request: Request,
  context: { params: Promise<{ entryId: string }> },
) {
  try {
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
        ...row.entry,
        entity: { id: row.entity.id, name: row.entity.canonicalName },
        endpoint: row.endpoint,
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
              supportingEvidence: policy.supportingEvidence,
              contactHistory: policy.contactHistory,
            }
          : null,
        roles,
        verificationHistory: attempts,
        roleReviewHistory,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
