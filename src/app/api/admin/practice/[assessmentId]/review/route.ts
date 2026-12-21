import { z } from "zod";
import {
  mapPracticeError,
  practiceReviewSchema,
  reviewPracticeAssessment,
} from "@/modules/auth/practice-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorOrEditorApi,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ assessmentId: z.string().uuid() });

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorOrEditorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { assessmentId } = paramsSchema.parse(await context.params);
    const body = practiceReviewSchema.parse(await request.json());
    const assessment = await reviewPracticeAssessment({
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
    const mapped = mapPracticeError(error);
    if (mapped) return apiError(mapped.status, mapped.code, mapped.message);
    return handleApiError(error);
  }
}
