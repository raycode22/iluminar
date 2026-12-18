import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  entitySourceRoleReviewHistory,
  entitySourceRoles,
  sourceDirectoryEntries,
} from "@/server/db/schema";
import {
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const reviewSchema = z.object({
  reviewStatus: z.enum(["reviewed", "rejected"]),
  rationale: z.string().trim().min(10).max(3000),
  evidenceReferences: z
    .array(
      z.object({
        sourceUrl: z
          .string()
          .url()
          .max(2048)
          .refine((value) => {
            const url = new URL(value);
            return (
              (url.protocol === "https:" || url.protocol === "http:") &&
              !url.username &&
              !url.password
            );
          }, "Evidence references must use credential-free HTTP or HTTPS URLs"),
        note: z.string().trim().min(1).max(500),
      }),
    )
    .min(1)
    .max(10),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ entryId: string; roleId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;

  try {
    const params = z
      .object({
        entryId: z.string().uuid(),
        roleId: z.string().uuid(),
      })
      .parse(await context.params);
    const body = reviewSchema.parse(await request.json());

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ assignment: entitySourceRoles })
        .from(entitySourceRoles)
        .innerJoin(
          sourceDirectoryEntries,
          eq(entitySourceRoles.entityId, sourceDirectoryEntries.entityId),
        )
        .where(
          and(
            eq(entitySourceRoles.id, params.roleId),
            eq(sourceDirectoryEntries.id, params.entryId),
          ),
        )
        .limit(1);
      if (!existing) return { kind: "not_found" as const };

      const reviewedAt = new Date();
      const [assignment] = await tx
        .update(entitySourceRoles)
        .set({
          reviewStatus: body.reviewStatus,
          rationale: body.rationale,
          evidenceReferences: body.evidenceReferences,
          reviewedByUserId: authorization.user.id,
          reviewedAt,
          updatedAt: reviewedAt,
        })
        .where(eq(entitySourceRoles.id, params.roleId))
        .returning();
      await tx.insert(entitySourceRoleReviewHistory).values({
        entitySourceRoleId: params.roleId,
        reviewerUserId: authorization.user.id,
        previousStatus: existing.assignment.reviewStatus,
        nextStatus: body.reviewStatus,
        rationale: body.rationale,
        evidenceReferences: body.evidenceReferences,
      });
      await tx.insert(auditEvents).values({
        actorUserId: authorization.user.id,
        action: "source_role.review",
        targetType: "entity_source_role",
        targetId: params.roleId,
        metadata: {
          entryId: params.entryId,
          reviewStatus: body.reviewStatus,
        },
      });
      return { kind: "updated" as const, assignment };
    });

    if (result.kind === "not_found") {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "Source role was not found" } },
        { status: 404 },
      );
    }
    return Response.json({ data: result.assignment });
  } catch (error) {
    return handleApiError(error);
  }
}
