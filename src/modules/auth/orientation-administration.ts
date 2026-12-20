import { z } from "zod";
import { and, count, desc, eq, inArray, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/server/db";
import {
  auditEvents,
  entities,
  evidenceItems,
  methodologyVersions,
  orientationAssessmentEvidence,
  orientationAssessmentStateEnum,
  orientationAssessments,
  reviewStatusEnum,
} from "@/server/db/schema";
import {
  editorialOrientationCategories,
  editorialOrientationLabels,
  editorialOrientationCategorySchema,
  orientationStateSchema,
} from "@/domain/media-intelligence";

/**
 * Local contract over the `orientation_assessments` foundation.
 *
 * Core's orientation service currently records into `analytical_assessments`
 * (see `src/modules/orientation/assessment.ts`), not this foundation, so these
 * functions are the documented fallback until Core's list/propose/review
 * operations are reworked onto `orientation_assessments`. The routes stay
 * thin; the fallback never mutates an existing assessment row. A review always
 * inserts a superseding row that points at the original through
 * `supersedesAssessmentId`.
 *
 * Methodology identity mirrors Core's published orientation methodology.
 */
export const orientationMethodologyName = "publisher-orientation";
export const orientationMethodologyVersion = "ph-orientation-v1";

export const orientationCategoryCatalogue = editorialOrientationCategories.map(
  (value) => ({ value, label: editorialOrientationLabels[value] }),
);

export const orientationStateLabels: Record<
  (typeof orientationAssessmentStateEnum.enumValues)[number],
  string
> = {
  category_assigned: "Category Assigned",
  unclassified: "Unclassified",
  insufficient_evidence: "Insufficient Evidence",
  under_review: "Under Review",
};

export const orientationStateCatalogue =
  orientationAssessmentStateEnum.enumValues.map((value) => ({
    value,
    label: orientationStateLabels[value],
  }));

export class OrientationServiceError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "OrientationServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function isCredentialFreeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export const orientationEvidenceReferenceSchema = z
  .object({
    sourceUrl: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .refine(
        isCredentialFreeHttpUrl,
        "Evidence references must use credential-free HTTP or HTTPS URLs",
      ),
    note: z.string().trim().min(3).max(500),
  })
  .strict();

export type OrientationEvidenceReference = z.infer<
  typeof orientationEvidenceReferenceSchema
>;

export const orientationProposalSchema = z
  .object({
    subjectEntityId: z.string().uuid(),
    category: editorialOrientationCategorySchema.nullable().optional(),
    state: orientationStateSchema,
    scope: z.string().trim().min(1).max(200),
    issueContext: z.string().trim().max(300).optional(),
    periodStart: z.string().datetime().optional(),
    periodEnd: z.string().datetime().optional(),
    confidence: z.number().int().min(0).max(100).optional(),
    evidenceReferences: z.array(orientationEvidenceReferenceSchema).max(20),
    rationale: z.string().trim().min(10).max(5000),
    // New assessments enter the review queue; a review status is never a
    // substitute for the superseding review endpoint.
    reviewStatus: z.enum(["draft", "under_review"]).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.state === "category_assigned") !== Boolean(value.category)) {
      context.addIssue({
        code: "custom",
        path: ["category"],
        message: "Category is required only when state is category_assigned",
      });
    }
    if (
      value.periodStart &&
      value.periodEnd &&
      new Date(value.periodEnd) <= new Date(value.periodStart)
    ) {
      context.addIssue({
        code: "custom",
        path: ["periodEnd"],
        message: "Period end must be later than period start",
      });
    }
  });

export type OrientationProposal = z.input<typeof orientationProposalSchema>;

export const orientationReviewSchema = z
  .object({
    decision: z.enum(["verify", "dispute"]),
    rationale: z.string().trim().min(10).max(3000),
    evidenceReferences: z.array(orientationEvidenceReferenceSchema).max(20),
  })
  .strict();

const assessmentSummaryProjection = {
  id: orientationAssessments.id,
  subjectEntityId: orientationAssessments.subjectEntityId,
  category: orientationAssessments.category,
  state: orientationAssessments.state,
  scope: orientationAssessments.scope,
  issueContext: orientationAssessments.issueContext,
  periodStart: orientationAssessments.periodStart,
  periodEnd: orientationAssessments.periodEnd,
  effectiveFrom: orientationAssessments.effectiveFrom,
  effectiveTo: orientationAssessments.effectiveTo,
  methodologyVersionId: orientationAssessments.methodologyVersionId,
  rationale: orientationAssessments.rationale,
  confidence: orientationAssessments.confidence,
  reviewStatus: orientationAssessments.reviewStatus,
  reviewedByUserId: orientationAssessments.reviewedByUserId,
  supersedesAssessmentId: orientationAssessments.supersedesAssessmentId,
  assessedAt: orientationAssessments.assessedAt,
  createdAt: orientationAssessments.createdAt,
} as const;

const REVIEWABLE_STATUSES = ["draft", "under_review"] as const;

const supersedingAssessment = alias(
  orientationAssessments,
  "superseding_assessment",
);

/** A superseded assessment is no longer reviewable even though its own row is untouched. */
const notYetSuperseded = notExists(
  db
    .select({ id: supersedingAssessment.id })
    .from(supersedingAssessment)
    .where(
      eq(
        supersedingAssessment.supersedesAssessmentId,
        orientationAssessments.id,
      ),
    ),
);

export async function listOrientationAssessments(input: {
  reviewStatus?: (typeof reviewStatusEnum.enumValues)[number];
  limit: number;
}) {
  const [rows, [{ value: reviewableCount }]] = await Promise.all([
    db
      .select({
        ...assessmentSummaryProjection,
        subjectName: entities.canonicalName,
      })
      .from(orientationAssessments)
      .innerJoin(
        entities,
        eq(orientationAssessments.subjectEntityId, entities.id),
      )
      .where(
        input.reviewStatus
          ? eq(orientationAssessments.reviewStatus, input.reviewStatus)
          : undefined,
      )
      .orderBy(
        desc(orientationAssessments.assessedAt),
        desc(orientationAssessments.id),
      )
      .limit(input.limit),
    db
      .select({ value: count() })
      .from(orientationAssessments)
      .where(
        and(
          inArray(orientationAssessments.reviewStatus, [
            ...REVIEWABLE_STATUSES,
          ]),
          notYetSuperseded,
        ),
      ),
  ]);
  return {
    data: rows,
    reviewableCount: Number(reviewableCount),
    categories: orientationCategoryCatalogue,
    states: orientationStateCatalogue,
  };
}

type OrientationTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

async function ensureOrientationMethodology(
  transaction: OrientationTransaction,
) {
  const [existing] = await transaction
    .select({ id: methodologyVersions.id })
    .from(methodologyVersions)
    .where(
      and(
        eq(methodologyVersions.name, orientationMethodologyName),
        eq(methodologyVersions.version, orientationMethodologyVersion),
      ),
    )
    .limit(1);
  if (existing) return existing;
  const [created] = await transaction
    .insert(methodologyVersions)
    .values({
      name: orientationMethodologyName,
      version: orientationMethodologyVersion,
      effectiveAt: new Date(),
      changeRationale:
        "Initial human-reviewed publisher orientation assessment. Descriptive umbrella labels only; separate from editorial practice, ownership, framing, and credibility.",
      publicationState: "draft",
    })
    .onConflictDoNothing()
    .returning({ id: methodologyVersions.id });
  if (created) return created;
  const [row] = await transaction
    .select({ id: methodologyVersions.id })
    .from(methodologyVersions)
    .where(
      and(
        eq(methodologyVersions.name, orientationMethodologyName),
        eq(methodologyVersions.version, orientationMethodologyVersion),
      ),
    )
    .limit(1);
  if (!row) throw new Error("Orientation methodology could not be resolved");
  return row;
}

async function recordEvidenceReferences(
  transaction: OrientationTransaction,
  input: {
    assessmentId: string;
    subjectEntityId: string;
    references: OrientationEvidenceReference[];
    role: (typeof orientationAssessmentEvidence.$inferInsert)["role"];
    reviewStatus: (typeof reviewStatusEnum.enumValues)[number];
    methodologyVersionId: string;
  },
) {
  if (input.references.length === 0) return;
  const collectedAt = new Date().toISOString();
  for (const reference of input.references) {
    const [evidence] = await transaction
      .insert(evidenceItems)
      .values({
        sourceUrl: reference.sourceUrl,
        sourceEntityId: input.subjectEntityId,
        evidenceType: "orientation_assessment_material",
        provenance: {
          assessmentId: input.assessmentId,
          sourceUrl: reference.sourceUrl,
          note: reference.note,
          methodologyVersionId: input.methodologyVersionId,
          collector: "orientation-assessment",
          collectedAt,
        },
        independence: "primary_source",
        directness: "direct",
        reviewStatus: input.reviewStatus,
      })
      .returning({ id: evidenceItems.id });
    await transaction.insert(orientationAssessmentEvidence).values({
      assessmentId: input.assessmentId,
      evidenceItemId: evidence.id,
      role: input.role,
      rationale: reference.note,
    });
  }
}

export async function proposeOrientationAssessment(
  input: OrientationProposal & {
    reviewerUserId: string;
    reviewerLabel: string;
  },
) {
  const { reviewerUserId, reviewerLabel, ...proposal } = input;
  const parsed = orientationProposalSchema.parse(proposal);

  return db.transaction(async (transaction) => {
    const [subject] = await transaction
      .select({ id: entities.id })
      .from(entities)
      .where(eq(entities.id, parsed.subjectEntityId))
      .limit(1)
      .for("update");
    if (!subject) {
      throw new OrientationServiceError(
        404,
        "SUBJECT_NOT_FOUND",
        "The subject entity does not exist",
      );
    }
    const methodology = await ensureOrientationMethodology(transaction);
    const reviewStatus = parsed.reviewStatus ?? "draft";
    const [assessment] = await transaction
      .insert(orientationAssessments)
      .values({
        subjectEntityId: parsed.subjectEntityId,
        category: parsed.category ?? null,
        state: parsed.state,
        scope: parsed.scope,
        issueContext: parsed.issueContext ?? null,
        periodStart: parsed.periodStart ? new Date(parsed.periodStart) : null,
        periodEnd: parsed.periodEnd ? new Date(parsed.periodEnd) : null,
        methodologyVersionId: methodology.id,
        rationale: parsed.rationale,
        confidence: parsed.confidence ?? null,
        reviewStatus,
        reviewedByUserId: reviewerUserId,
      })
      .returning(assessmentSummaryProjection);

    await recordEvidenceReferences(transaction, {
      assessmentId: assessment.id,
      subjectEntityId: parsed.subjectEntityId,
      references: parsed.evidenceReferences,
      role: "supports",
      reviewStatus: "draft",
      methodologyVersionId: methodology.id,
    });

    await transaction.insert(auditEvents).values({
      actorUserId: reviewerUserId,
      action: "orientation.assessment.proposed",
      targetType: "orientation_assessment",
      targetId: assessment.id,
      metadata: {
        state: parsed.state,
        category: parsed.category ?? null,
        reviewStatus,
        methodologyVersionId: methodology.id,
        evidenceReferenceCount: parsed.evidenceReferences.length,
        reviewerLabel,
      },
    });
    return assessment;
  });
}

export async function reviewOrientationAssessment(input: {
  assessmentId: string;
  decision: "verify" | "dispute";
  rationale: string;
  evidenceReferences: OrientationEvidenceReference[];
  reviewerUserId: string;
  reviewerLabel: string;
}) {
  return db.transaction(async (transaction) => {
    const [assessment] = await transaction
      .select()
      .from(orientationAssessments)
      .where(eq(orientationAssessments.id, input.assessmentId))
      .limit(1)
      .for("update");
    if (!assessment) {
      throw new OrientationServiceError(
        404,
        "ASSESSMENT_NOT_FOUND",
        "The orientation assessment does not exist",
      );
    }
    if (
      !(REVIEWABLE_STATUSES as readonly string[]).includes(
        assessment.reviewStatus,
      )
    ) {
      throw new OrientationServiceError(
        409,
        "INVALID_REVIEW_STATE",
        `A ${assessment.reviewStatus} assessment cannot be reviewed`,
      );
    }
    const [superseding] = await transaction
      .select({ id: orientationAssessments.id })
      .from(orientationAssessments)
      .where(
        eq(orientationAssessments.supersedesAssessmentId, input.assessmentId),
      )
      .limit(1);
    if (superseding) {
      throw new OrientationServiceError(
        409,
        "ALREADY_REVIEWED",
        "The orientation assessment already has a superseding review",
      );
    }

    const reviewStatus = input.decision === "verify" ? "reviewed" : "disputed";
    // The original row is never updated: a review is a new superseding row.
    const [created] = await transaction
      .insert(orientationAssessments)
      .values({
        subjectEntityId: assessment.subjectEntityId,
        category: assessment.category,
        state: assessment.state,
        scope: assessment.scope,
        issueContext: assessment.issueContext,
        periodStart: assessment.periodStart,
        periodEnd: assessment.periodEnd,
        effectiveFrom: assessment.effectiveFrom,
        effectiveTo: assessment.effectiveTo,
        methodologyVersionId: assessment.methodologyVersionId,
        rationale: input.rationale,
        confidence: assessment.confidence,
        reviewStatus,
        reviewedByUserId: input.reviewerUserId,
        supersedesAssessmentId: assessment.id,
      })
      .returning(assessmentSummaryProjection);

    await recordEvidenceReferences(transaction, {
      assessmentId: created.id,
      subjectEntityId: assessment.subjectEntityId,
      references: input.evidenceReferences,
      role: input.decision === "verify" ? "supports" : "counterevidence",
      reviewStatus: "reviewed",
      methodologyVersionId: assessment.methodologyVersionId,
    });

    await transaction.insert(auditEvents).values({
      actorUserId: input.reviewerUserId,
      action: "orientation.assessment.reviewed",
      targetType: "orientation_assessment",
      targetId: created.id,
      metadata: {
        decision: input.decision,
        rationale: input.rationale,
        reviewerLabel: input.reviewerLabel,
        evidenceReferenceCount: input.evidenceReferences.length,
        previousAssessmentId: assessment.id,
        previousReviewStatus: assessment.reviewStatus,
        nextReviewStatus: reviewStatus,
      },
    });
    return created;
  });
}
