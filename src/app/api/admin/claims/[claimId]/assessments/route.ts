import { eq } from "drizzle-orm";
import { z } from "zod";
import { claimAssessmentProposalSchema } from "@/domain/claim-assessment";
import { db } from "@/server/db";
import { claims } from "@/server/db/schema";
import { recordClaimAssessment } from "@/modules/claims/assess";
import {
  apiError,
  requireAdministratorOrEditorApi,
  validateMutationOrigin,
} from "@/server/api";
import { mapClaimServiceError } from "../../_errors";

const paramsSchema = z.object({ claimId: z.string().uuid() });

// Corrected and superseded claims are closed records: a further assessment
// belongs to the successor claim instead of appending to a terminal lifecycle.
const closedClaimStatuses: readonly string[] = ["corrected", "superseded"];

export async function POST(
  request: Request,
  context: { params: Promise<{ claimId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorOrEditorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { claimId } = paramsSchema.parse(await context.params);
    const proposal = claimAssessmentProposalSchema.parse(await request.json());
    const [claim] = await db
      .select({ reviewStatus: claims.reviewStatus })
      .from(claims)
      .where(eq(claims.id, claimId))
      .limit(1);
    if (!claim) {
      return apiError(404, "CLAIM_NOT_FOUND", "The claim does not exist");
    }
    if (closedClaimStatuses.includes(claim.reviewStatus)) {
      return apiError(
        409,
        "CLAIM_LIFECYCLE_CONFLICT",
        `The claim is ${claim.reviewStatus} and cannot receive a new assessment`,
      );
    }

    const assessment = await recordClaimAssessment({
      claimId,
      outcome: proposal.outcome,
      rationale: proposal.rationale,
      methodologyVersionId: proposal.methodologyVersionId,
      // Reviewer identity always comes from the session, never the body.
      reviewerUserId: authorization.user.id,
      reviewerLabel: authorization.user.displayName,
      initiatedByUserId: authorization.user.id,
      evidenceLinks: proposal.evidence.map((item) => ({
        evidenceItemId: item.evidenceItemId,
        relation: item.relation,
        rationale: item.rationale,
      })),
    });
    return Response.json({ data: assessment }, { status: 201 });
  } catch (error) {
    return mapClaimServiceError(error);
  }
}
