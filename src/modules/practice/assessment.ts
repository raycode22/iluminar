import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  editorialPracticeAssessmentEvidence,
  editorialPracticeAssessments,
  entities,
  evidenceItems,
  methodologyVersions,
  reviewStatusEnum,
} from "@/server/db/schema";
import {
  editorialPracticeDimensionLabels,
  editorialPracticeDimensions,
  editorialPracticeRatingLabel,
  editorialPracticeSeparationStatement,
  isEditorialPracticeRating,
  type EditorialPracticeDimension,
} from "@/domain/editorial-practice";

export const practiceMethodologyName = "publisher-editorial-practice";
export const practiceMethodologyVersion = "ph-editorial-practice-v1";

/** Review states a caller may record. The table also stores corrected/superseded. */
export const practiceReviewStatuses = [
  "draft",
  "under_review",
  "reviewed",
  "disputed",
] as const;

export type PracticeReviewStatus = (typeof practiceReviewStatuses)[number];

export type StoredPracticeReviewStatus =
  (typeof reviewStatusEnum.enumValues)[number];

const practiceEvidenceType = "editorial_practice_assessment_material";

export const practiceEvidenceReferenceSchema = z.object({
  sourceUrl: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .superRefine(credentialFreeHttpUrl),
  note: z.string().trim().min(3).max(500),
  publishedAt: z.coerce.date().nullish(),
});

export type PracticeEvidenceReference = z.infer<
  typeof practiceEvidenceReferenceSchema
>;

const recordInputSchema = z
  .object({
    subjectEntityId: z.string().uuid(),
    dimension: z.enum(editorialPracticeDimensions),
    rating: z.string().trim().min(1).max(120),
    scope: z.string().trim().min(3).max(200),
    periodStart: z.coerce.date().nullish(),
    periodEnd: z.coerce.date().nullish(),
    rationale: z.string().trim().min(20).max(4000),
    confidence: z.number().int().min(0).max(100).nullish(),
    evidenceReferences: z.array(practiceEvidenceReferenceSchema).min(1).max(30),
    reviewerLabel: z.string().trim().min(2).max(200),
    reviewerUserId: z.string().uuid().nullish(),
    reviewStatus: z.enum(practiceReviewStatuses).default("draft"),
  })
  .superRefine((input, context) => {
    if (!isEditorialPracticeRating(input.dimension, input.rating)) {
      context.addIssue({
        code: "custom",
        message: `Rating is not defined for the ${input.dimension} dimension`,
        path: ["rating"],
      });
    }
  });

export type RecordPracticeAssessmentInput = z.input<typeof recordInputSchema>;

export type PracticeAssessmentSummary = {
  id: string;
  subjectEntityId: string;
  subjectEntityName: string;
  dimension: EditorialPracticeDimension | null;
  dimensionLabel: string | null;
  rating: string | null;
  ratingLabel: string | null;
  scope: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  confidence: number | null;
  reviewStatus: StoredPracticeReviewStatus;
  reviewedByUserId: string | null;
  supersedesAssessmentId: string | null;
  methodologyVersionId: string;
  methodologyVersion: string;
  rationale: string;
  assessedAt: Date;
  createdAt: Date;
  evidenceCount: number;
};

export type PracticeDimensionViewState = "reviewed" | "under_review" | "none";

export type PracticeDimensionView = {
  dimension: EditorialPracticeDimension;
  label: string;
  state: PracticeDimensionViewState;
  reviewed: PracticeAssessmentSummary[];
  underReview: PracticeAssessmentSummary[];
};

export type PublisherPracticeView = {
  subjectEntityId: string;
  subjectEntityName: string;
  state: PracticeDimensionViewState;
  dimensions: PracticeDimensionView[];
  /** Rows that do not identify exactly one dimension are never shown as findings. */
  unattributed: PracticeAssessmentSummary[];
  separation: string;
};

export type ListPracticeAssessmentsInput = {
  subjectEntityId?: string;
  dimension?: EditorialPracticeDimension;
  reviewStatus?: StoredPracticeReviewStatus;
  limit?: number;
};

export type ReviewPracticeAssessmentInput = {
  assessmentId: string;
  decision: "verify" | "dispute";
  rationale: string;
  evidenceReferences: PracticeEvidenceReference[];
  reviewerLabel: string;
  reviewerUserId?: string | null;
};

export class PracticeAssessmentError extends Error {
  constructor(
    message: string,
    readonly code:
      | "unknown_entity"
      | "invalid_period"
      | "future_period"
      | "insufficient_evidence"
      | "unknown_assessment"
      | "invalid_dimension",
  ) {
    super(message);
    this.name = "PracticeAssessmentError";
  }
}

const reviewInputSchema = z.object({
  assessmentId: z.string().uuid(),
  decision: z.enum(["verify", "dispute"]),
  rationale: z.string().trim().min(20).max(4000),
  evidenceReferences: z.array(practiceEvidenceReferenceSchema).min(1).max(30),
  reviewerLabel: z.string().trim().min(2).max(200),
  reviewerUserId: z.string().uuid().nullish(),
});

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type PracticeAssessmentRow = typeof editorialPracticeAssessments.$inferSelect;

type DimensionField =
  | "verificationTransparency"
  | "reportingOpinionSeparation"
  | "advocacyPartisanship";

function credentialFreeHttpUrl(value: string, context: z.RefinementCtx) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: "custom", message: "Evidence URL is not valid" });
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    context.addIssue({
      code: "custom",
      message: "Evidence URL must use HTTP or HTTPS",
    });
  }
  if (url.username || url.password) {
    context.addIssue({
      code: "custom",
      message: "Evidence URL must not contain credentials",
    });
  }
}

function dimensionField(dimension: EditorialPracticeDimension): DimensionField {
  switch (dimension) {
    case "verification_transparency":
      return "verificationTransparency";
    case "reporting_opinion_separation":
      return "reportingOpinionSeparation";
    case "advocacy_partisanship":
      return "advocacyPartisanship";
  }
}

function dimensionColumn(dimension: EditorialPracticeDimension) {
  switch (dimension) {
    case "verification_transparency":
      return editorialPracticeAssessments.verificationTransparency;
    case "reporting_opinion_separation":
      return editorialPracticeAssessments.reportingOpinionSeparation;
    case "advocacy_partisanship":
      return editorialPracticeAssessments.advocacyPartisanship;
  }
}

function dimensionRatingValues(
  dimension: EditorialPracticeDimension,
  rating: string,
) {
  return {
    verificationTransparency:
      dimension === "verification_transparency" ? rating : null,
    reportingOpinionSeparation:
      dimension === "reporting_opinion_separation" ? rating : null,
    advocacyPartisanship: dimension === "advocacy_partisanship" ? rating : null,
  };
}

function rowDimension(
  row: PracticeAssessmentRow,
): EditorialPracticeDimension | null {
  const present = editorialPracticeDimensions.filter(
    (dimension) => row[dimensionField(dimension)] !== null,
  );
  return present.length === 1 ? present[0] : null;
}

function rowRating(
  row: PracticeAssessmentRow,
  dimension: EditorialPracticeDimension,
): string | null {
  return row[dimensionField(dimension)];
}

function assertPeriodBounds(
  periodStart: Date | null,
  periodEnd: Date | null,
  now: Date,
) {
  if (
    (periodStart && periodStart.getTime() > now.getTime()) ||
    (periodEnd && periodEnd.getTime() > now.getTime())
  ) {
    throw new PracticeAssessmentError(
      "Assessment period cannot be in the future",
      "future_period",
    );
  }
  if (
    periodStart &&
    periodEnd &&
    periodEnd.getTime() <= periodStart.getTime()
  ) {
    throw new PracticeAssessmentError(
      "Assessment period end must be later than its start",
      "invalid_period",
    );
  }
}

function auditActionFor(reviewStatus: PracticeReviewStatus) {
  switch (reviewStatus) {
    case "reviewed":
      return "practice.assessment.verified";
    case "disputed":
      return "practice.assessment.disputed";
    case "under_review":
      return "practice.assessment.under_review";
    default:
      return "practice.assessment.recorded";
  }
}

function summarize(input: {
  row: PracticeAssessmentRow;
  subjectEntityName: string;
  methodologyVersion: string;
  evidenceCount: number;
}): PracticeAssessmentSummary {
  const dimension = rowDimension(input.row);
  const rating = dimension ? rowRating(input.row, dimension) : null;
  return {
    id: input.row.id,
    subjectEntityId: input.row.subjectEntityId,
    subjectEntityName: input.subjectEntityName,
    dimension,
    dimensionLabel: dimension
      ? editorialPracticeDimensionLabels[dimension]
      : null,
    rating,
    ratingLabel:
      dimension && rating
        ? editorialPracticeRatingLabel(dimension, rating)
        : null,
    scope: input.row.scope,
    periodStart: input.row.periodStart,
    periodEnd: input.row.periodEnd,
    confidence: input.row.confidence,
    reviewStatus: input.row.reviewStatus,
    reviewedByUserId: input.row.reviewedByUserId,
    supersedesAssessmentId: input.row.supersedesAssessmentId,
    methodologyVersionId: input.row.methodologyVersionId,
    methodologyVersion: input.methodologyVersion,
    rationale: input.row.rationale,
    assessedAt: input.row.assessedAt,
    createdAt: input.row.createdAt,
    evidenceCount: input.evidenceCount,
  };
}

async function ensurePracticeMethodology(transaction: Transaction) {
  const [existing] = await transaction
    .select()
    .from(methodologyVersions)
    .where(
      and(
        eq(methodologyVersions.name, practiceMethodologyName),
        eq(methodologyVersions.version, practiceMethodologyVersion),
      ),
    )
    .limit(1);
  if (existing) return existing;
  const [created] = await transaction
    .insert(methodologyVersions)
    .values({
      name: practiceMethodologyName,
      version: practiceMethodologyVersion,
      effectiveAt: new Date(),
      changeRationale:
        "Initial human-reviewed editorial-practice assessment. Three independent dimensions; never a combined credibility or bias score.",
      publicationState: "draft",
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [row] = await transaction
    .select()
    .from(methodologyVersions)
    .where(
      and(
        eq(methodologyVersions.name, practiceMethodologyName),
        eq(methodologyVersions.version, practiceMethodologyVersion),
      ),
    )
    .limit(1);
  if (!row) {
    throw new Error("Editorial-practice methodology could not be resolved");
  }
  return row;
}

type ParsedRecordInput = z.infer<typeof recordInputSchema>;

type AppendOptions = {
  now: Date;
  /** Supersede the newest existing assessment for the same dimension. */
  supersedePrior?: boolean;
  /** Supersede one explicit assessment, used by the review flow. */
  supersedesAssessmentId?: string | null;
};

async function appendAssessment(
  transaction: Transaction,
  parsed: ParsedRecordInput,
  options: AppendOptions,
): Promise<PracticeAssessmentSummary> {
  assertPeriodBounds(
    parsed.periodStart ?? null,
    parsed.periodEnd ?? null,
    options.now,
  );
  if (
    parsed.reviewStatus === "reviewed" &&
    parsed.evidenceReferences.length < 2
  ) {
    throw new PracticeAssessmentError(
      "A reviewed editorial-practice assessment requires at least two evidence references",
      "insufficient_evidence",
    );
  }
  const [subject] = await transaction
    .select({ id: entities.id, name: entities.canonicalName })
    .from(entities)
    .where(eq(entities.id, parsed.subjectEntityId))
    .limit(1)
    .for("update");
  if (!subject) {
    throw new PracticeAssessmentError(
      "Publisher entity was not found",
      "unknown_entity",
    );
  }
  const methodology = await ensurePracticeMethodology(transaction);
  let supersedesAssessmentId = options.supersedesAssessmentId ?? null;
  if (options.supersedePrior) {
    const [previous] = await transaction
      .select({ id: editorialPracticeAssessments.id })
      .from(editorialPracticeAssessments)
      .where(
        and(
          eq(editorialPracticeAssessments.subjectEntityId, subject.id),
          isNotNull(dimensionColumn(parsed.dimension)),
        ),
      )
      .orderBy(
        desc(editorialPracticeAssessments.assessedAt),
        desc(editorialPracticeAssessments.createdAt),
        desc(editorialPracticeAssessments.id),
      )
      .limit(1);
    supersedesAssessmentId = previous?.id ?? null;
  }
  const [assessment] = await transaction
    .insert(editorialPracticeAssessments)
    .values({
      subjectEntityId: subject.id,
      scope: parsed.scope,
      ...dimensionRatingValues(parsed.dimension, parsed.rating),
      periodStart: parsed.periodStart ?? null,
      periodEnd: parsed.periodEnd ?? null,
      methodologyVersionId: methodology.id,
      rationale: parsed.rationale,
      confidence: parsed.confidence ?? null,
      reviewStatus: parsed.reviewStatus,
      reviewedByUserId: parsed.reviewerUserId ?? null,
      supersedesAssessmentId,
      assessedAt: options.now,
    })
    .returning();
  if (!assessment) {
    throw new Error("Editorial-practice assessment could not be stored");
  }
  for (const reference of parsed.evidenceReferences) {
    const [evidence] = await transaction
      .insert(evidenceItems)
      .values({
        sourceUrl: reference.sourceUrl,
        sourceEntityId: subject.id,
        evidenceType: practiceEvidenceType,
        publicationDate: reference.publishedAt ?? null,
        provenance: {
          assessmentId: assessment.id,
          dimension: parsed.dimension,
          sourceUrl: reference.sourceUrl,
          note: reference.note,
          methodologyName: practiceMethodologyName,
          methodologyVersion: practiceMethodologyVersion,
          methodologyVersionId: methodology.id,
          collector: "editorial-practice-assessment",
          collectedAt: options.now.toISOString(),
        },
        reviewStatus: parsed.reviewStatus,
      })
      .returning({ id: evidenceItems.id });
    if (!evidence) {
      throw new Error("Editorial-practice evidence could not be stored");
    }
    await transaction.insert(editorialPracticeAssessmentEvidence).values({
      assessmentId: assessment.id,
      evidenceItemId: evidence.id,
      role: "supports",
      rationale: reference.note,
    });
  }
  await transaction.insert(auditEvents).values({
    actorUserId: parsed.reviewerUserId ?? null,
    action: auditActionFor(parsed.reviewStatus),
    targetType: "editorial_practice_assessment",
    targetId: assessment.id,
    metadata: {
      subjectEntityId: subject.id,
      dimension: parsed.dimension,
      rating: parsed.rating,
      reviewStatus: assessment.reviewStatus,
      reviewerLabel: parsed.reviewerLabel,
      evidenceReferenceCount: parsed.evidenceReferences.length,
      supersedesAssessmentId: assessment.supersedesAssessmentId,
      methodologyVersion: practiceMethodologyVersion,
      methodologyVersionId: methodology.id,
    },
  });
  return summarize({
    row: assessment,
    subjectEntityName: subject.name,
    methodologyVersion: methodology.version,
    evidenceCount: parsed.evidenceReferences.length,
  });
}

/**
 * Appends one human-supplied assessment for exactly one practice dimension.
 * Ratings are never inferred from a publisher name, orientation, article text,
 * or model output, and an existing assessment is never updated or deleted.
 */
export async function recordPracticeAssessment(
  input: RecordPracticeAssessmentInput,
  now = new Date(),
): Promise<PracticeAssessmentSummary> {
  const parsed = recordInputSchema.parse(input);
  return db.transaction((transaction) =>
    appendAssessment(transaction, parsed, { now, supersedePrior: true }),
  );
}

/** Appends a superseding row; the reviewed row is never changed. */
export async function reviewPracticeAssessment(
  input: ReviewPracticeAssessmentInput,
  now = new Date(),
): Promise<PracticeAssessmentSummary> {
  const parsed = reviewInputSchema.parse(input);
  return db.transaction(async (transaction) => {
    const [target] = await transaction
      .select()
      .from(editorialPracticeAssessments)
      .where(eq(editorialPracticeAssessments.id, parsed.assessmentId))
      .limit(1)
      .for("update");
    if (!target) {
      throw new PracticeAssessmentError(
        "Editorial-practice assessment was not found",
        "unknown_assessment",
      );
    }
    const dimension = rowDimension(target);
    const rating = dimension ? rowRating(target, dimension) : null;
    if (!dimension || !rating) {
      throw new PracticeAssessmentError(
        "Assessment does not identify exactly one practice dimension",
        "invalid_dimension",
      );
    }
    const next = recordInputSchema.parse({
      subjectEntityId: target.subjectEntityId,
      dimension,
      rating,
      scope: target.scope,
      periodStart: target.periodStart,
      periodEnd: target.periodEnd,
      rationale: parsed.rationale,
      confidence: target.confidence,
      evidenceReferences: parsed.evidenceReferences,
      reviewStatus: parsed.decision === "verify" ? "reviewed" : "disputed",
      reviewerLabel: parsed.reviewerLabel,
      reviewerUserId: parsed.reviewerUserId,
    });
    return appendAssessment(transaction, next, {
      now,
      supersedesAssessmentId: target.id,
    });
  });
}

/** Bounded, explicit practice assessment listing. */
export async function listPracticeAssessments(
  input: ListPracticeAssessmentsInput = {},
): Promise<PracticeAssessmentSummary[]> {
  const subjectEntityId = input.subjectEntityId
    ? z.string().uuid().parse(input.subjectEntityId)
    : null;
  const dimension = input.dimension
    ? z.enum(editorialPracticeDimensions).parse(input.dimension)
    : null;
  const reviewStatus = input.reviewStatus
    ? z.enum(reviewStatusEnum.enumValues).parse(input.reviewStatus)
    : null;
  const limit = Math.max(1, Math.min(200, Math.trunc(input.limit ?? 50)));
  const conditions = [];
  if (subjectEntityId) {
    conditions.push(
      eq(editorialPracticeAssessments.subjectEntityId, subjectEntityId),
    );
  }
  if (dimension) {
    conditions.push(isNotNull(dimensionColumn(dimension)));
  }
  if (reviewStatus) {
    conditions.push(
      eq(editorialPracticeAssessments.reviewStatus, reviewStatus),
    );
  }
  const rows = await db
    .select({
      assessment: editorialPracticeAssessments,
      entityName: entities.canonicalName,
      methodologyVersion: methodologyVersions.version,
      evidenceCount: db.$count(
        editorialPracticeAssessmentEvidence,
        eq(
          editorialPracticeAssessmentEvidence.assessmentId,
          editorialPracticeAssessments.id,
        ),
      ),
    })
    .from(editorialPracticeAssessments)
    .leftJoin(
      entities,
      eq(editorialPracticeAssessments.subjectEntityId, entities.id),
    )
    .innerJoin(
      methodologyVersions,
      eq(
        editorialPracticeAssessments.methodologyVersionId,
        methodologyVersions.id,
      ),
    )
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      desc(editorialPracticeAssessments.assessedAt),
      desc(editorialPracticeAssessments.createdAt),
      desc(editorialPracticeAssessments.id),
    )
    .limit(limit);
  return rows.map((row) =>
    summarize({
      row: row.assessment,
      subjectEntityName: row.entityName ?? row.assessment.subjectEntityId,
      methodologyVersion: row.methodologyVersion,
      evidenceCount: row.evidenceCount,
    }),
  );
}

/**
 * Reader-facing view of the current head per practice dimension. Only
 * reviewed rows are findings; drafts, pending, and disputed rows stay under
 * review, and an explicit none state is returned when nothing is recorded.
 */
export async function getPublisherPracticeView(
  entityId: string,
  limit = 200,
): Promise<PublisherPracticeView> {
  const id = z.string().uuid().parse(entityId);
  const [entity] = await db
    .select({ id: entities.id, name: entities.canonicalName })
    .from(entities)
    .where(eq(entities.id, id))
    .limit(1);
  if (!entity) {
    throw new PracticeAssessmentError(
      "Publisher entity was not found",
      "unknown_entity",
    );
  }
  const assessments = await listPracticeAssessments({
    subjectEntityId: id,
    limit,
  });
  const superseded = new Set(
    assessments
      .map((assessment) => assessment.supersedesAssessmentId)
      .filter((value): value is string => value !== null),
  );
  const heads = assessments.filter(
    (assessment) => !superseded.has(assessment.id),
  );
  const dimensions = editorialPracticeDimensions.map((dimension) => {
    const rows = heads.filter(
      (assessment) => assessment.dimension === dimension,
    );
    const reviewed = rows.filter(
      (assessment) => assessment.reviewStatus === "reviewed",
    );
    const underReview = rows.filter(
      (assessment) => assessment.reviewStatus !== "reviewed",
    );
    return {
      dimension,
      label: editorialPracticeDimensionLabels[dimension],
      state: (reviewed.length > 0
        ? "reviewed"
        : rows.length > 0
          ? "under_review"
          : "none") as PracticeDimensionViewState,
      reviewed,
      underReview,
    };
  });
  const unattributed = heads.filter(
    (assessment) => assessment.dimension === null,
  );
  return {
    subjectEntityId: entity.id,
    subjectEntityName: entity.name,
    state: dimensions.some((entry) => entry.state === "reviewed")
      ? "reviewed"
      : heads.length > 0
        ? "under_review"
        : "none",
    dimensions,
    unattributed,
    separation: editorialPracticeSeparationStatement,
  };
}
