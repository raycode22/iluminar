import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  articleRelevanceReviews,
  auditEvents,
  contentItems,
} from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const reviewSchema = z.object({
  decision: z.enum(["confirmed", "not_relevant", "retain"]),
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
            "Evidence must be a credential-free HTTP or HTTPS URL",
          ),
        note: z.string().trim().min(1).max(500),
      }),
    )
    .min(1)
    .max(10),
  methodologyVersion: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .default("manual-relevance-review-v1"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ articleId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;
  try {
    const { articleId } = z
      .object({ articleId: z.string().uuid() })
      .parse(await context.params);
    const body = reviewSchema.parse(await request.json());

    const result = await db.transaction(async (transaction) => {
      const [article] = await transaction
        .select({
          id: contentItems.id,
          relevanceClassification: contentItems.relevanceClassification,
          relevanceEvidence: contentItems.relevanceEvidence,
          relevanceClassifierVersion: contentItems.relevanceClassifierVersion,
        })
        .from(contentItems)
        .where(eq(contentItems.id, articleId))
        .for("update")
        .limit(1);
      if (!article) return { kind: "not_found" as const };
      const nextClassification =
        body.decision === "retain"
          ? article.relevanceClassification
          : body.decision;

      const [review] = await transaction
        .insert(articleRelevanceReviews)
        .values({
          contentItemId: articleId,
          previousClassification: article.relevanceClassification,
          nextClassification: nextClassification ?? "unreviewed",
          rationale: body.rationale,
          evidenceReferences: body.evidenceReferences,
          methodologyVersion: body.methodologyVersion,
          reviewerUserId: authorization.user.id,
          reviewerLabel: `user:${authorization.user.id}`,
        })
        .returning();

      if (body.decision !== "retain") {
        await transaction
          .update(contentItems)
          .set({
            relevanceClassification: nextClassification,
            relevanceClassifierVersion: body.methodologyVersion,
            relevanceEvidence: [
              ...article.relevanceEvidence,
              {
                signal: "human_review",
                decision: body.decision,
                reviewId: review.id,
                rationale: body.rationale,
                evidenceReferences: body.evidenceReferences,
                previousClassifierVersion: article.relevanceClassifierVersion,
              },
            ],
          })
          .where(eq(contentItems.id, articleId));
      }
      await transaction
        .insert(
          // Audit within the same transaction so the decision cannot diverge.
          auditEvents,
        )
        .values({
          actorUserId: authorization.user.id,
          action: "article.relevance.review",
          targetType: "content_item",
          targetId: articleId,
          metadata: {
            reviewId: review.id,
            decision: body.decision,
            previousClassification: article.relevanceClassification,
            nextClassification: nextClassification,
            methodologyVersion: body.methodologyVersion,
          },
        });
      return { kind: "reviewed" as const, review };
    });

    if (result.kind === "not_found") {
      return apiError(404, "NOT_FOUND", "Article was not found");
    }
    await recordAuditEvent(
      request,
      authorization.user.id,
      "article.relevance.review.request",
      "content_item",
      articleId,
      { reviewId: result.review.id, decision: body.decision },
    );
    return Response.json({ data: result.review }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
