import { z } from "zod";
import {
  editorialPracticeDimensions,
  isEditorialPracticeRating,
} from "@/domain/editorial-practice";
import {
  PracticeAssessmentError,
  listPracticeAssessments as listCorePracticeAssessments,
  practiceEvidenceReferenceSchema,
  practiceReviewStatuses,
  recordPracticeAssessment as recordCorePracticeAssessment,
  reviewPracticeAssessment as reviewCorePracticeAssessment,
  type ListPracticeAssessmentsInput,
  type PracticeAssessmentSummary,
  type ReviewPracticeAssessmentInput,
} from "@/modules/practice/assessment";

/**
 * Thin route adapter over Core's editorial-practice service
 * (`src/modules/practice/assessment.ts`).
 *
 * It only mirrors Core's request contract for the admin routes and maps Core's
 * typed failures to HTTP statuses. Queries, supersession, evidence provenance,
 * and audit history stay in Core; this module never touches the database.
 */

export { PracticeAssessmentError, practiceEvidenceReferenceSchema };
export type { PracticeAssessmentSummary };

/**
 * One dimension per assessment. The rating is checked against the controlled
 * vocabulary for that dimension; Core validates the same pair again.
 */
export const practiceAssessmentSchema = z
  .object({
    subjectEntityId: z.string().uuid(),
    dimension: z.enum(editorialPracticeDimensions),
    rating: z.string().trim().min(1).max(120),
    scope: z.string().trim().min(3).max(200),
    periodStart: z.coerce.date().nullish(),
    periodEnd: z.coerce.date().nullish(),
    confidence: z.number().int().min(0).max(100).nullish(),
    evidenceReferences: z.array(practiceEvidenceReferenceSchema).min(1).max(30),
    rationale: z.string().trim().min(20).max(4000),
    reviewStatus: z.enum(practiceReviewStatuses).default("draft"),
  })
  .strict()
  .superRefine((value, context) => {
    if (!isEditorialPracticeRating(value.dimension, value.rating)) {
      context.addIssue({
        code: "custom",
        path: ["rating"],
        message: `Rating is not defined for the ${value.dimension} dimension`,
      });
    }
  });

export type PracticeAssessmentBody = z.infer<typeof practiceAssessmentSchema>;

/** A review always carries its own evidence; Core derives the next status. */
export const practiceReviewSchema = z
  .object({
    decision: z.enum(["verify", "dispute"]),
    rationale: z.string().trim().min(20).max(4000),
    evidenceReferences: z.array(practiceEvidenceReferenceSchema).min(1).max(30),
  })
  .strict();

export type PracticeReviewBody = z.infer<typeof practiceReviewSchema>;

export async function listPracticeAssessments(
  input: ListPracticeAssessmentsInput = {},
): Promise<PracticeAssessmentSummary[]> {
  return listCorePracticeAssessments(input);
}

export async function recordPracticeAssessment(
  input: PracticeAssessmentBody & {
    reviewerUserId: string;
    reviewerLabel: string;
  },
): Promise<PracticeAssessmentSummary> {
  return recordCorePracticeAssessment(input);
}

export async function reviewPracticeAssessment(
  input: ReviewPracticeAssessmentInput,
): Promise<PracticeAssessmentSummary> {
  return reviewCorePracticeAssessment(input);
}

/**
 * HTTP contract for Core's typed practice failures. 400 is malformed or
 * unsupported input, 404 is a missing subject/assessment, and 409 is a stored
 * row whose state cannot be reviewed.
 */
const practiceErrorContract = {
  unknown_entity: { status: 404, code: "SUBJECT_NOT_FOUND" },
  unknown_assessment: { status: 404, code: "ASSESSMENT_NOT_FOUND" },
  invalid_dimension: { status: 409, code: "INVALID_DIMENSION" },
  invalid_period: { status: 400, code: "INVALID_PERIOD" },
  future_period: { status: 400, code: "FUTURE_PERIOD" },
  insufficient_evidence: { status: 400, code: "INSUFFICIENT_EVIDENCE" },
} as const satisfies Record<
  PracticeAssessmentError["code"],
  { status: number; code: string }
>;

/** Returns the HTTP contract for a Core practice failure, or null otherwise. */
export function mapPracticeError(error: unknown): {
  status: number;
  code: string;
  message: string;
} | null {
  if (!(error instanceof PracticeAssessmentError)) return null;
  return { ...practiceErrorContract[error.code], message: error.message };
}
