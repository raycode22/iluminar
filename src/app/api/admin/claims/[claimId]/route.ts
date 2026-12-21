import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { claimEvidence, claims, evidenceItems } from "@/server/db/schema";
import { listAssessmentsForClaim } from "@/modules/claims/assess";
import {
  listClaimCorrections,
  summarizeClaimUncertainty,
} from "@/modules/claims/independence";
import { apiError, requireAdministratorOrEditorApi } from "@/server/api";
import { mapClaimServiceError } from "../_errors";

const paramsSchema = z.object({ claimId: z.string().uuid() });

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(25),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ claimId: string }> },
) {
  const authorization = await requireAdministratorOrEditorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { claimId } = paramsSchema.parse(await context.params);
    const url = new URL(request.url);
    const query = querySchema.parse({
      limit: url.searchParams.get("limit") ?? 25,
    });

    const [claim] = await db
      .select({
        id: claims.id,
        normalizedClaim: claims.normalizedClaim,
        sourceContentItemId: claims.sourceContentItemId,
        claimSpan: claims.claimSpan,
        scope: claims.scope,
        methodVersion: claims.methodVersion,
        reviewStatus: claims.reviewStatus,
        createdAt: claims.createdAt,
      })
      .from(claims)
      .where(eq(claims.id, claimId))
      .limit(1);
    if (!claim) {
      return apiError(404, "CLAIM_NOT_FOUND", "The claim does not exist");
    }

    const [evidenceLinks, state, latestAssessments, corrections] =
      await Promise.all([
        db
          .select({
            evidenceItemId: evidenceItems.id,
            sourceUrl: evidenceItems.sourceUrl,
            evidenceType: evidenceItems.evidenceType,
            publicationDate: evidenceItems.publicationDate,
            independence: evidenceItems.independence,
            directness: evidenceItems.directness,
            evidenceReviewStatus: evidenceItems.reviewStatus,
            relation: claimEvidence.relation,
            rationale: claimEvidence.rationale,
            confidence: claimEvidence.confidence,
            linkReviewStatus: claimEvidence.reviewStatus,
          })
          .from(claimEvidence)
          .innerJoin(
            evidenceItems,
            eq(claimEvidence.evidenceItemId, evidenceItems.id),
          )
          .where(eq(claimEvidence.claimId, claimId))
          .orderBy(desc(evidenceItems.createdAt), desc(evidenceItems.id)),
        summarizeClaimUncertainty({ claimId }),
        listAssessmentsForClaim(claimId, 1),
        listClaimCorrections({ claimId, limit: query.limit }),
      ]);

    return Response.json({
      data: {
        claim,
        evidenceLinks,
        independence: {
          evidenceCount: state.evidenceCount,
          independentOriginCount: state.independentOriginCount,
          unknownOriginCount: state.unknownOriginCount,
          originCounts: state.originCounts,
          limitations: state.limitations,
        },
        uncertainty: {
          level: state.uncertaintyLevel,
          reasons: state.uncertaintyReasons,
          lifecycleState: state.lifecycleState,
          supportingCount: state.supportingCount,
          contradictingCount: state.contradictingCount,
          qualifyingCount: state.qualifyingCount,
          inconclusiveCount: state.inconclusiveCount,
        },
        latestAssessment: latestAssessments[0] ?? null,
        corrections,
      },
    });
  } catch (error) {
    return mapClaimServiceError(error);
  }
}
