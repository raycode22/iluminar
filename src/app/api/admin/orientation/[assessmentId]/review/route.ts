import { z } from "zod";
import {
  OrientationServiceError,
  orientationReviewSchema,
  reviewOrientationAssessment,
} from "@/modules/auth/orientation-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ assessmentId: z.string().uuid() });

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { assessmentId } = paramsSchema.parse(await context.params);
    const body = orientationReviewSchema.parse(await request.json());
    const assessment = await reviewOrientationAssessment({
      assessmentId,
      decision: body.decision,
      rationale: body.rationale,
      evidenceReferences: body.evidenceReferences,
      // Identity always comes from the session, never the request body.
      reviewerUserId: authorization.user.id,
      reviewerLabel: authorization.user.displayName,
    });
    return Response.json({ data: assessment });
  } catch (error) {
    if (error instanceof OrientationServiceError) {
      return apiError(error.status, error.code, error.message, error.details);
    }
    return handleApiError(error);
  }
}
