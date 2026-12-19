import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  auditEvents,
  entityRelationshipReviews,
  entityRelationships,
} from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const reviewSchema = z.object({
  decision: z.enum(["verify", "reject", "dispute"]),
  rationale: z.string().trim().min(10).max(3000),
  evidenceReferences: z
    .array(
      z.object({
        sourceUrl: z
          .string()
          .url()
          .max(2048)
          .refine(
            (value) =>
              ["http:", "https:"].includes(new URL(value).protocol) &&
              !new URL(value).username &&
              !new URL(value).password,
          ),
        note: z.string().trim().min(1).max(500),
      }),
    )
    .min(1)
    .max(10),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ relationshipId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const { relationshipId } = z
      .object({ relationshipId: z.string().uuid() })
      .parse(await context.params);
    const body = reviewSchema.parse(await request.json());
    const result = await db.transaction(async (transaction) => {
      const [relationship] = await transaction
        .select()
        .from(entityRelationships)
        .where(eq(entityRelationships.id, relationshipId))
        .for("update")
        .limit(1);
      if (!relationship) return { kind: "not_found" as const };
      const nextStatus =
        body.decision === "verify"
          ? ("verified" as const)
          : body.decision === "dispute"
            ? ("disputed" as const)
            : ("unknown" as const);
      await transaction
        .update(entityRelationships)
        .set({
          status: nextStatus,
          evidenceReferences: [
            ...relationship.evidenceReferences,
            ...body.evidenceReferences,
          ],
          rationale: body.rationale,
          reviewStatus:
            body.decision === "verify"
              ? "reviewed"
              : body.decision === "dispute"
                ? "disputed"
                : "draft",
        })
        .where(eq(entityRelationships.id, relationshipId));
      const [review] = await transaction
        .insert(entityRelationshipReviews)
        .values({
          relationshipId,
          previousStatus: relationship.status,
          nextStatus,
          decision: body.decision,
          rationale: body.rationale,
          evidenceReferences: body.evidenceReferences,
          reviewerUserId: authorization.user.id,
          reviewerLabel: `user:${authorization.user.id}`,
        })
        .returning();
      await transaction.insert(auditEvents).values({
        actorUserId: authorization.user.id,
        action: "entity_relationship.review",
        targetType: "entity_relationship",
        targetId: relationshipId,
        metadata: {
          reviewId: review.id,
          decision: body.decision,
          previousStatus: relationship.status,
          nextStatus,
        },
      });
      return { kind: "reviewed" as const, review };
    });
    if (result.kind === "not_found") {
      return apiError(404, "NOT_FOUND", "Relationship was not found");
    }
    return Response.json({ data: result.review }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
