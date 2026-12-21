import { z } from "zod";
import {
  escalateResearchFindingInputSchema,
  proposePublisherOrientationInputSchema,
  recordResearchFindingInputSchema,
  researchFindingStatuses,
  researchFindingTypes,
  reviewResearchFindingInputSchema,
  type ResearchFindingError,
  type ResearchFindingErrorCode,
} from "@/modules/research/evidence-research";

/**
 * Request contracts for the administrator evidence-research API.
 *
 * The body schemas are derived from the research module's own input schemas so
 * field rules stay owned by `src/modules/research/evidence-research.ts`. Only
 * identity fields are removed: the client never supplies a researcher or
 * reviewer user id, and a reviewer label defaults to the session display name.
 */
const optionalResearcherLabel = z.string().trim().min(2).max(200).optional();

const optionalReviewerLabel = z.string().trim().min(2).max(200).optional();

export const researchListQuerySchema = z.object({
  subjectEntityId: z.string().uuid().optional(),
  status: z.enum(researchFindingStatuses).optional(),
  findingType: z.enum(researchFindingTypes).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const researchRecordBodySchema = recordResearchFindingInputSchema
  .omit({ researcherUserId: true, researcherLabel: true })
  .extend({ researcherLabel: optionalResearcherLabel })
  .strict();

export const researchReviewBodySchema = reviewResearchFindingInputSchema
  .omit({ findingId: true, reviewerUserId: true, reviewerLabel: true })
  .extend({ reviewerLabel: optionalReviewerLabel })
  .strict();

export const researchEscalateBodySchema = escalateResearchFindingInputSchema
  .omit({ findingId: true, reviewerLabel: true })
  .extend({ reviewerLabel: optionalReviewerLabel })
  .strict();

export const researchProposeOrientationBodySchema =
  proposePublisherOrientationInputSchema
    .omit({ findingId: true, reviewerUserId: true, reviewerLabel: true })
    .extend({ reviewerLabel: optionalReviewerLabel })
    .strict();

/**
 * HTTP status per typed research error. Not-found codes are 404; malformed
 * input is 400; state conflicts and insufficient corroboration are 409.
 */
export const researchFindingErrorStatuses = {
  unknown_subject_entity: 404,
  unknown_related_entity: 404,
  unknown_dependency_finding: 404,
  unknown_finding: 404,
  incomplete_proposal: 400,
  duplicate_reference_url: 400,
  future_publication_date: 400,
  proposal_requires_two_references: 409,
  insufficient_independent_corroboration: 409,
  finding_not_escalatable: 409,
  finding_not_reviewable: 409,
  finding_chain_too_long: 409,
} satisfies Record<ResearchFindingErrorCode, number>;

/**
 * Detail keys that are safe to echo. Research details never contain
 * credentials, but the allowlist keeps future additions from leaking
 * provenance or reviewer identity into an error response.
 */
const safeDetailKeys = [
  "subjectEntityId",
  "proposedRelatedEntityId",
  "missingFindingIds",
  "sourceUrl",
  "findingId",
  "status",
] as const;

export type ResearchErrorResponse = {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
};

export function mapResearchFindingError(
  error: ResearchFindingError,
): ResearchErrorResponse {
  const details = Object.fromEntries(
    safeDetailKeys.flatMap((key) =>
      error.details[key] === undefined ? [] : [[key, error.details[key]]],
    ),
  );
  return {
    status: researchFindingErrorStatuses[error.code],
    code: error.code.toUpperCase(),
    message: error.message,
    ...(Object.keys(details).length > 0 ? { details } : {}),
  };
}
