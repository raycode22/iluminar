import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  framingAssessmentReviews,
  framingAssessments,
} from "@/server/db/schema";
import {
  storedObservationsSchema,
  type StoredFramingObservations,
} from "@/modules/framing/assessment";

export const framingReviewRationaleMinLength = 20;

export const framingReviewDecisionValues = [
  "accept",
  "dispute",
  "correct",
] as const;

export type FramingReviewDecision =
  (typeof framingReviewDecisionValues)[number];

export const framingReviewEvidenceReferenceSchema = z.object({
  url: z.string().url().max(2000),
  note: z.string().trim().min(1).max(500).optional(),
});

export type FramingReviewEvidenceReference = z.infer<
  typeof framingReviewEvidenceReferenceSchema
>;

export type FramingReviewInput = {
  assessmentId: string;
  decision: FramingReviewDecision;
  rationale: string;
  reviewerLabel: string;
  reviewerUserId?: string | null;
  evidenceReferences?: FramingReviewEvidenceReference[];
  /** Raw JSON is accepted and validated against the stored observations schema. */
  correctedObservations?: unknown;
};

export type FramingReviewSummary = {
  id: string;
  assessmentId: string;
  decision: FramingReviewDecision;
  rationale: string;
  reviewerLabel: string;
  reviewerUserId: string | null;
  evidenceReferences: FramingReviewEvidenceReference[];
  correctedObservations: StoredFramingObservations | null;
  createdAt: Date;
};

const reviewInputSchema = z
  .object({
    assessmentId: z.string().uuid(),
    decision: z.enum(framingReviewDecisionValues),
    rationale: z
      .string()
      .trim()
      .min(
        framingReviewRationaleMinLength,
        `Rationale must be at least ${framingReviewRationaleMinLength} characters`,
      )
      .max(4000),
    reviewerLabel: z.string().trim().min(2).max(200),
    reviewerUserId: z.string().uuid().nullish(),
    evidenceReferences: z
      .array(framingReviewEvidenceReferenceSchema)
      .max(20)
      .default([]),
    correctedObservations: storedObservationsSchema.nullish(),
  })
  .superRefine((value, context) => {
    if (
      (value.decision === "accept" || value.decision === "correct") &&
      value.evidenceReferences.length === 0
    ) {
      context.addIssue({
        code: "custom",
        path: ["evidenceReferences"],
        message:
          "At least one evidence reference is required for an accept or correct review",
      });
    }
    if (value.decision === "correct" && !value.correctedObservations) {
      context.addIssue({
        code: "custom",
        path: ["correctedObservations"],
        message: "Corrected observations are required for a correction",
      });
    }
    if (value.decision !== "correct" && value.correctedObservations) {
      context.addIssue({
        code: "custom",
        path: ["correctedObservations"],
        message: "Corrected observations are only allowed for a correction",
      });
    }
  });

/**
 * Records a human review of a framing assessment. This is append-only: the
 * assessment row and its evidence basis are read but never updated or deleted.
 * A correction keeps the reviewer's proposed observations in the review row.
 */
export async function reviewFramingAssessment(
  input: FramingReviewInput,
): Promise<FramingReviewSummary> {
  const parsed = reviewInputSchema.parse(input);
  const [assessment] = await db
    .select({ id: framingAssessments.id })
    .from(framingAssessments)
    .where(eq(framingAssessments.id, parsed.assessmentId))
    .limit(1);
  if (!assessment) throw new Error("Framing assessment was not found");

  return db.transaction(async (transaction) => {
    const [review] = await transaction
      .insert(framingAssessmentReviews)
      .values({
        assessmentId: parsed.assessmentId,
        decision: parsed.decision,
        rationale: parsed.rationale,
        reviewerLabel: parsed.reviewerLabel,
        reviewerUserId: parsed.reviewerUserId ?? null,
        evidenceReferences: parsed.evidenceReferences,
        correctedObservations: parsed.correctedObservations ?? null,
      })
      .returning();
    if (!review) throw new Error("Framing review could not be stored");
    await transaction.insert(auditEvents).values({
      actorUserId: parsed.reviewerUserId ?? null,
      action: "framing.assessment.reviewed",
      targetType: "framing_assessment",
      targetId: parsed.assessmentId,
      metadata: {
        reviewId: review.id,
        decision: parsed.decision,
        reviewerLabel: parsed.reviewerLabel,
        evidenceReferenceCount: parsed.evidenceReferences.length,
        corrected: Boolean(parsed.correctedObservations),
      },
    });
    return {
      id: review.id,
      assessmentId: parsed.assessmentId,
      decision: parsed.decision,
      rationale: parsed.rationale,
      reviewerLabel: parsed.reviewerLabel,
      reviewerUserId: parsed.reviewerUserId ?? null,
      evidenceReferences: parsed.evidenceReferences,
      correctedObservations: parsed.correctedObservations ?? null,
      createdAt: review.createdAt,
    };
  });
}
