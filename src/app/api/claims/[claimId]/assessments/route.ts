import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { claimAssessmentProposalSchema } from "@/domain/claim-assessment";
import { db } from "@/server/db";
import {
  claimAssessmentEvidence,
  claimAssessments,
  claims,
  evidenceItems,
  methodologyVersions,
} from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ claimId: z.string().uuid() });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ claimId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;

  try {
    const { claimId } = paramsSchema.parse(await params);
    const proposal = claimAssessmentProposalSchema.parse(await request.json());
    const [claim] = await db
      .select({ id: claims.id })
      .from(claims)
      .where(eq(claims.id, claimId))
      .limit(1);
    if (!claim) {
      return apiError(404, "CLAIM_NOT_FOUND", "The claim does not exist");
    }

    const [methodology] = await db
      .select({ id: methodologyVersions.id })
      .from(methodologyVersions)
      .where(eq(methodologyVersions.id, proposal.methodologyVersionId))
      .limit(1);
    if (!methodology) {
      return apiError(
        422,
        "METHODOLOGY_NOT_FOUND",
        "The methodology version does not exist",
      );
    }

    const evidenceIds = proposal.evidence.map((item) => item.evidenceItemId);
    const existingEvidence = await db
      .select({ id: evidenceItems.id })
      .from(evidenceItems)
      .where(inArray(evidenceItems.id, evidenceIds));
    if (existingEvidence.length !== evidenceIds.length) {
      return apiError(
        422,
        "EVIDENCE_NOT_FOUND",
        "One or more evidence records do not exist",
      );
    }

    const [assessment] = await db.transaction(async (transaction) => {
      const [createdAssessment] = await transaction
        .insert(claimAssessments)
        .values({
          claimId,
          outcome: proposal.outcome,
          rationale: proposal.rationale,
          methodologyVersionId: proposal.methodologyVersionId,
          confidence: proposal.confidence ?? null,
          reviewStatus: "under_review",
        })
        .returning();

      await transaction.insert(claimAssessmentEvidence).values(
        proposal.evidence.map((item) => ({
          assessmentId: createdAssessment.id,
          evidenceItemId: item.evidenceItemId,
          relation: item.relation,
          rationale: item.rationale,
          confidence: item.confidence ?? null,
        })),
      );
      return [createdAssessment];
    });

    await recordAuditEvent(
      request,
      authorization.user.id,
      "claim.assessment.proposed",
      "claim",
      claimId,
      {
        assessmentId: assessment.id,
        outcome: proposal.outcome,
        methodologyVersionId: proposal.methodologyVersionId,
        evidenceCount: proposal.evidence.length,
      },
    );

    return Response.json({ data: assessment }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
