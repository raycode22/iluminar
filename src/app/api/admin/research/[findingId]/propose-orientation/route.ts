import { z } from "zod";
import {
  ResearchFindingError,
  proposePublisherOrientationFromFinding,
} from "@/modules/research/evidence-research";
import {
  mapResearchFindingError,
  researchProposeOrientationBodySchema,
} from "@/modules/auth/research-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ findingId: z.string().uuid() });

export async function POST(
  request: Request,
  context: { params: Promise<{ findingId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { findingId } = paramsSchema.parse(await context.params);
    const body = researchProposeOrientationBodySchema.parse(
      await request.json(),
    );
    const result = await proposePublisherOrientationFromFinding({
      findingId,
      ...body,
      reviewerLabel: body.reviewerLabel ?? authorization.user.displayName,
      reviewerUserId: authorization.user.id,
    });
    if (!result.ok) {
      // Only a draft orientation assessment is created, and only when the
      // evidence is sufficient. Otherwise the typed reason is returned.
      return apiError(409, "INSUFFICIENT_EVIDENCE", result.message, {
        reason: result.reason,
        findingId: result.findingId,
        status: result.status,
        referenceCount: result.referenceCount,
        independentReferenceCount: result.independentReferenceCount,
      });
    }
    return Response.json(
      { data: { findingId: result.findingId, assessment: result.assessment } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ResearchFindingError) {
      const mapped = mapResearchFindingError(error);
      return apiError(
        mapped.status,
        mapped.code,
        mapped.message,
        mapped.details,
      );
    }
    return handleApiError(error);
  }
}
