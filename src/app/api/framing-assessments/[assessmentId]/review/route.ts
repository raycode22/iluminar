import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  framingAssessmentReviews,
  framingAssessments,
} from "@/server/db/schema";
import { roleHasPermission } from "@/modules/auth/roles";
import {
  framingReviewDecisionValues,
  framingReviewEvidenceReferenceSchema,
  framingReviewRationaleMinLength,
  reviewFramingAssessment,
} from "@/modules/framing/review";
import {
  apiError,
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ assessmentId: z.string().uuid() });

const reviewListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

const evidenceReferenceSchema = framingReviewEvidenceReferenceSchema.refine(
  (reference) => {
    const url = new URL(reference.url);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  },
  "Evidence must be a credential-free HTTP or HTTPS URL",
);

const reviewBodySchema = z
  .object({
    decision: z.enum(framingReviewDecisionValues),
    rationale: z.string().trim().min(framingReviewRationaleMinLength).max(4000),
    reviewerLabel: z.string().trim().min(2).max(200),
    evidenceReferences: z.array(evidenceReferenceSchema).max(20).default([]),
    correctedObservations: z.unknown().optional(),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;

  try {
    const { assessmentId } = paramsSchema.parse(await context.params);
    const body = reviewBodySchema.parse(await request.json());

    const [assessment] = await db
      .select({ id: framingAssessments.id })
      .from(framingAssessments)
      .where(eq(framingAssessments.id, assessmentId))
      .limit(1);
    if (!assessment) {
      return apiError(404, "NOT_FOUND", "Framing assessment was not found");
    }

    const review = await reviewFramingAssessment({
      assessmentId,
      decision: body.decision,
      rationale: body.rationale,
      reviewerLabel: body.reviewerLabel,
      evidenceReferences: body.evidenceReferences,
      correctedObservations: body.correctedObservations,
      // The actor always comes from the authenticated session, never the body.
      reviewerUserId: authorization.user.id,
    });

    return Response.json(
      {
        data: {
          id: review.id,
          assessmentId: review.assessmentId,
          decision: review.decision,
          rationale: review.rationale,
          reviewerLabel: review.reviewerLabel,
          reviewerUserId: review.reviewerUserId,
          evidenceReferences: review.evidenceReferences,
          correctedObservations: review.correctedObservations,
          createdAt: review.createdAt,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "Framing assessment was not found") {
        return apiError(404, "NOT_FOUND", "Framing assessment was not found");
      }
      if (error.message === "Framing review could not be stored") {
        return apiError(
          409,
          "REVIEW_CONFLICT",
          "The framing review could not be stored; reload and retry",
        );
      }
    }
    return handleApiError(error);
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;

  try {
    const { assessmentId } = paramsSchema.parse(await context.params);
    const url = new URL(request.url);
    const query = reviewListQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? 25,
    });

    const [assessment] = await db
      .select({ id: framingAssessments.id })
      .from(framingAssessments)
      .where(eq(framingAssessments.id, assessmentId))
      .limit(1);
    if (!assessment) {
      return apiError(404, "NOT_FOUND", "Framing assessment was not found");
    }

    const canViewReviewerIdentity = roleHasPermission(
      authorization.user.role,
      "users.manage",
    );
    const rows = await db
      .select({
        id: framingAssessmentReviews.id,
        assessmentId: framingAssessmentReviews.assessmentId,
        decision: framingAssessmentReviews.decision,
        rationale: framingAssessmentReviews.rationale,
        reviewerLabel: framingAssessmentReviews.reviewerLabel,
        reviewerUserId: framingAssessmentReviews.reviewerUserId,
        evidenceReferences: framingAssessmentReviews.evidenceReferences,
        correctedObservations: framingAssessmentReviews.correctedObservations,
        createdAt: framingAssessmentReviews.createdAt,
      })
      .from(framingAssessmentReviews)
      .where(eq(framingAssessmentReviews.assessmentId, assessmentId))
      .orderBy(desc(framingAssessmentReviews.createdAt))
      .limit(query.limit);

    return Response.json({
      data: rows.map((row) => ({
        ...row,
        reviewerUserId: canViewReviewerIdentity ? row.reviewerUserId : null,
      })),
      limit: query.limit,
      disclosed: {
        reviewerIdentity: canViewReviewerIdentity
          ? "returned_to_users_manage_holder"
          : "redacted",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
