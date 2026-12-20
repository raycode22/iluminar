import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  entities,
  evidenceItems,
  methodologyVersions,
  orientationAssessmentEvidence,
  orientationAssessments,
  reviewStatusEnum,
} from "@/server/db/schema";
import {
  editorialOrientationCategorySchema,
  editorialOrientationLabels,
  orientationStateSchema,
  type EditorialOrientationCategory,
  type OrientationState,
} from "@/domain/media-intelligence";

export const orientationMethodologyName = "publisher-orientation";
export const orientationMethodologyVersion = "ph-orientation-v1";

export const orientationSeparationStatement =
  "Orientation is a descriptive, time-bound umbrella label. It is separate from editorial practice, ownership relationships, article framing, claim assessment, and credibility, and it is never a single combined score.";

/** Review states a caller may record. The table also stores corrected/superseded. */
export const orientationReviewStatuses = [
  "draft",
  "under_review",
  "reviewed",
  "disputed",
] as const;

export type OrientationReviewStatus =
  (typeof orientationReviewStatuses)[number];

export type StoredOrientationReviewStatus =
  (typeof reviewStatusEnum.enumValues)[number];

export const orientationEvidenceReferenceSchema = z.object({
  sourceUrl: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .superRefine(credentialFreeHttpUrl),
  note: z.string().trim().min(3).max(500),
  publishedAt: z.coerce.date().nullish(),
});

export type OrientationEvidenceReference = z.infer<
  typeof orientationEvidenceReferenceSchema
>;

const recordInputSchema = z
  .object({
    subjectEntityId: z.string().uuid(),
    category: editorialOrientationCategorySchema.nullish(),
    state: orientationStateSchema,
    scope: z.string().trim().min(3).max(200),
    issueContext: z.string().trim().min(3).max(300).nullish(),
    periodStart: z.coerce.date().nullish(),
    periodEnd: z.coerce.date().nullish(),
    confidence: z.number().int().min(0).max(100).nullish(),
    evidenceReferences: z
      .array(orientationEvidenceReferenceSchema)
      .min(1)
      .max(30),
    rationale: z.string().trim().min(20).max(4000),
    reviewStatus: z.enum(orientationReviewStatuses).default("draft"),
    reviewerLabel: z.string().trim().min(2).max(200),
    reviewerUserId: z.string().uuid().nullish(),
  })
  .superRefine((input, context) => {
    if (input.state === "category_assigned" && input.category == null) {
      context.addIssue({
        code: "custom",
        message: "A category is required when state is category_assigned",
        path: ["category"],
      });
    }
    if (input.state !== "category_assigned" && input.category != null) {
      context.addIssue({
        code: "custom",
        message: "A category is only allowed when state is category_assigned",
        path: ["category"],
      });
    }
  });

export type RecordOrientationAssessmentInput = z.input<
  typeof recordInputSchema
>;

export type OrientationAssessmentSummary = {
  id: string;
  subjectEntityId: string;
  subjectEntityName: string;
  category: EditorialOrientationCategory | null;
  categoryLabel: string | null;
  state: OrientationState;
  scope: string;
  issueContext: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  confidence: number | null;
  reviewStatus: StoredOrientationReviewStatus;
  reviewedByUserId: string | null;
  supersedesAssessmentId: string | null;
  methodologyVersionId: string;
  methodologyVersion: string;
  rationale: string;
  assessedAt: Date;
  createdAt: Date;
  evidenceCount: number;
};

export type ListOrientationAssessmentsInput = {
  subjectEntityId?: string;
  reviewStatus?: StoredOrientationReviewStatus;
  limit?: number;
};

export type PublisherOrientationView = {
  state: "reviewed" | "under_review" | "none";
  reviewed: OrientationAssessmentSummary[];
  underReview: OrientationAssessmentSummary[];
};

export type ReviewOrientationAssessmentInput = {
  assessmentId: string;
  decision: "verify" | "dispute";
  rationale: string;
  evidenceReferences: OrientationEvidenceReference[];
  reviewerLabel: string;
  reviewerUserId?: string | null;
};

export class OrientationAssessmentError extends Error {
  constructor(
    message: string,
    readonly code:
      | "unknown_entity"
      | "invalid_period"
      | "future_period"
      | "insufficient_evidence"
      | "unknown_assessment",
  ) {
    super(message);
    this.name = "OrientationAssessmentError";
  }
}

const reviewInputSchema = z.object({
  assessmentId: z.string().uuid(),
  decision: z.enum(["verify", "dispute"]),
  rationale: z.string().trim().min(20).max(4000),
  evidenceReferences: z
    .array(orientationEvidenceReferenceSchema)
    .min(1)
    .max(30),
  reviewerLabel: z.string().trim().min(2).max(200),
  reviewerUserId: z.string().uuid().nullish(),
});

const evidenceType = "orientation_assessment_material";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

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

function assertPeriodBounds(
  periodStart: Date | null,
  periodEnd: Date | null,
  now: Date,
) {
  if (
    (periodStart && periodStart.getTime() > now.getTime()) ||
    (periodEnd && periodEnd.getTime() > now.getTime())
  ) {
    throw new OrientationAssessmentError(
      "Assessment period cannot be in the future",
      "future_period",
    );
  }
  if (
    periodStart &&
    periodEnd &&
    periodEnd.getTime() <= periodStart.getTime()
  ) {
    throw new OrientationAssessmentError(
      "Assessment period end must be later than its start",
      "invalid_period",
    );
  }
}

function auditActionFor(reviewStatus: OrientationReviewStatus) {
  switch (reviewStatus) {
    case "reviewed":
      return "orientation.assessment.verified";
    case "disputed":
      return "orientation.assessment.disputed";
    case "under_review":
      return "orientation.assessment.under_review";
    default:
      return "orientation.assessment.recorded";
  }
}

function summarize(input: {
  row: typeof orientationAssessments.$inferSelect;
  subjectEntityName: string;
  methodologyVersion: string;
  evidenceCount: number;
}): OrientationAssessmentSummary {
  return {
    id: input.row.id,
    subjectEntityId: input.row.subjectEntityId,
    subjectEntityName: input.subjectEntityName,
    category: input.row.category,
    categoryLabel: input.row.category
      ? editorialOrientationLabels[input.row.category]
      : null,
    state: input.row.state,
    scope: input.row.scope,
    issueContext: input.row.issueContext,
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

async function ensureOrientationMethodology(transaction: Transaction) {
  const [existing] = await transaction
    .select()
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
    .returning();
  if (created) return created;
  const [row] = await transaction
    .select()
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

type ParsedRecordInput = z.infer<typeof recordInputSchema>;

type AppendOptions = {
  now: Date;
  /** Supersede the newest existing assessment for the subject. */
  supersedePrior?: boolean;
  /** Supersede one explicit assessment, used by the review flow. */
  supersedesAssessmentId?: string | null;
};

async function appendAssessment(
  transaction: Transaction,
  parsed: ParsedRecordInput,
  options: AppendOptions,
): Promise<OrientationAssessmentSummary> {
  assertPeriodBounds(
    parsed.periodStart ?? null,
    parsed.periodEnd ?? null,
    options.now,
  );
  if (
    parsed.reviewStatus === "reviewed" &&
    parsed.evidenceReferences.length < 2
  ) {
    throw new OrientationAssessmentError(
      "A reviewed orientation assessment requires at least two evidence references",
      "insufficient_evidence",
    );
  }
  const [subject] = await transaction
    .select({
      id: entities.id,
      name: entities.canonicalName,
    })
    .from(entities)
    .where(eq(entities.id, parsed.subjectEntityId))
    .limit(1)
    .for("update");
  if (!subject) {
    throw new OrientationAssessmentError(
      "Publisher entity was not found",
      "unknown_entity",
    );
  }
  const methodology = await ensureOrientationMethodology(transaction);
  let supersedesAssessmentId = options.supersedesAssessmentId ?? null;
  if (options.supersedePrior) {
    const [previous] = await transaction
      .select({ id: orientationAssessments.id })
      .from(orientationAssessments)
      .where(eq(orientationAssessments.subjectEntityId, subject.id))
      .orderBy(
        desc(orientationAssessments.assessedAt),
        desc(orientationAssessments.createdAt),
        desc(orientationAssessments.id),
      )
      .limit(1);
    supersedesAssessmentId = previous?.id ?? null;
  }
  const [assessment] = await transaction
    .insert(orientationAssessments)
    .values({
      subjectEntityId: subject.id,
      category:
        parsed.state === "category_assigned" ? (parsed.category ?? null) : null,
      state: parsed.state,
      scope: parsed.scope,
      issueContext: parsed.issueContext ?? null,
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
    throw new Error("Orientation assessment could not be stored");
  }
  for (const reference of parsed.evidenceReferences) {
    const [evidence] = await transaction
      .insert(evidenceItems)
      .values({
        sourceUrl: reference.sourceUrl,
        sourceEntityId: subject.id,
        evidenceType,
        publicationDate: reference.publishedAt ?? null,
        provenance: {
          assessmentId: assessment.id,
          sourceUrl: reference.sourceUrl,
          note: reference.note,
          methodologyName: orientationMethodologyName,
          methodologyVersion: orientationMethodologyVersion,
          methodologyVersionId: methodology.id,
          collector: "orientation-assessment",
          collectedAt: options.now.toISOString(),
        },
        independence: "primary_source",
        directness: "direct",
        reviewStatus: parsed.reviewStatus,
      })
      .returning({ id: evidenceItems.id });
    if (!evidence) {
      throw new Error("Orientation evidence could not be stored");
    }
    await transaction.insert(orientationAssessmentEvidence).values({
      assessmentId: assessment.id,
      evidenceItemId: evidence.id,
      role: "supports",
      rationale: reference.note,
    });
  }
  await transaction.insert(auditEvents).values({
    actorUserId: parsed.reviewerUserId ?? null,
    action: auditActionFor(parsed.reviewStatus),
    targetType: "orientation_assessment",
    targetId: assessment.id,
    metadata: {
      subjectEntityId: subject.id,
      category: assessment.category,
      state: assessment.state,
      reviewStatus: assessment.reviewStatus,
      reviewerLabel: parsed.reviewerLabel,
      evidenceReferenceCount: parsed.evidenceReferences.length,
      supersedesAssessmentId: assessment.supersedesAssessmentId,
      methodologyVersion: orientationMethodologyVersion,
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
 * Appends a human-supplied orientation assessment to its authoritative table.
 * The category is never inferred from a publisher name, article text, or model
 * output, and an existing assessment is never updated or deleted.
 */
export async function recordOrientationAssessment(
  input: RecordOrientationAssessmentInput,
  now = new Date(),
): Promise<OrientationAssessmentSummary> {
  const parsed = recordInputSchema.parse(input);
  return db.transaction((transaction) =>
    appendAssessment(transaction, parsed, {
      now,
      supersedePrior: true,
    }),
  );
}

/** Appends a new superseding assessment; the reviewed row is never changed. */
export async function reviewOrientationAssessment(
  input: ReviewOrientationAssessmentInput,
  now = new Date(),
): Promise<OrientationAssessmentSummary> {
  const parsed = reviewInputSchema.parse(input);
  return db.transaction(async (transaction) => {
    const [target] = await transaction
      .select()
      .from(orientationAssessments)
      .where(eq(orientationAssessments.id, parsed.assessmentId))
      .limit(1)
      .for("update");
    if (!target) {
      throw new OrientationAssessmentError(
        "Orientation assessment was not found",
        "unknown_assessment",
      );
    }
    const next = recordInputSchema.parse({
      subjectEntityId: target.subjectEntityId,
      category: target.category,
      state: target.state,
      scope: target.scope,
      issueContext: target.issueContext,
      periodStart: target.periodStart,
      periodEnd: target.periodEnd,
      confidence: target.confidence,
      evidenceReferences: parsed.evidenceReferences,
      rationale: parsed.rationale,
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

/** Bounded, explicit orientation assessment listing. */
export async function listOrientationAssessments(
  input: ListOrientationAssessmentsInput = {},
): Promise<OrientationAssessmentSummary[]> {
  const subjectEntityId = input.subjectEntityId
    ? z.string().uuid().parse(input.subjectEntityId)
    : null;
  const reviewStatus = input.reviewStatus
    ? z.enum(reviewStatusEnum.enumValues).parse(input.reviewStatus)
    : null;
  const limit = Math.max(1, Math.min(200, Math.trunc(input.limit ?? 50)));
  const conditions = [];
  if (subjectEntityId) {
    conditions.push(
      eq(orientationAssessments.subjectEntityId, subjectEntityId),
    );
  }
  if (reviewStatus) {
    conditions.push(eq(orientationAssessments.reviewStatus, reviewStatus));
  }
  const rows = await db
    .select({
      assessment: orientationAssessments,
      entityName: entities.canonicalName,
      methodologyVersion: methodologyVersions.version,
      evidenceCount: db.$count(
        orientationAssessmentEvidence,
        eq(
          orientationAssessmentEvidence.assessmentId,
          orientationAssessments.id,
        ),
      ),
    })
    .from(orientationAssessments)
    .leftJoin(entities, eq(orientationAssessments.subjectEntityId, entities.id))
    .innerJoin(
      methodologyVersions,
      eq(orientationAssessments.methodologyVersionId, methodologyVersions.id),
    )
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      desc(orientationAssessments.assessedAt),
      desc(orientationAssessments.createdAt),
      desc(orientationAssessments.id),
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
 * Reader-facing view of the current assessment head for one publisher.
 * Reviewed findings and pending/disputed rows stay separate.
 */
export async function getPublisherOrientationView(
  entityId: string,
  limit = 200,
): Promise<PublisherOrientationView> {
  const id = z.string().uuid().parse(entityId);
  const [entity] = await db
    .select({ id: entities.id })
    .from(entities)
    .where(eq(entities.id, id))
    .limit(1);
  if (!entity) {
    throw new OrientationAssessmentError(
      "Publisher entity was not found",
      "unknown_entity",
    );
  }
  const assessments = await listOrientationAssessments({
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
  const reviewed = heads.filter(
    (assessment) => assessment.reviewStatus === "reviewed",
  );
  const underReview = heads.filter(
    (assessment) => assessment.reviewStatus !== "reviewed",
  );
  return {
    state:
      reviewed.length > 0
        ? "reviewed"
        : heads.length > 0
          ? "under_review"
          : "none",
    reviewed,
    underReview,
  };
}
