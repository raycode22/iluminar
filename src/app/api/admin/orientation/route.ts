import { z } from "zod";
import {
  OrientationServiceError,
  listOrientationAssessments,
  orientationProposalSchema,
  proposeOrientationAssessment,
} from "@/modules/auth/orientation-administration";
import { reviewStatusEnum } from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const listQuerySchema = z.object({
  reviewStatus: z.enum(reviewStatusEnum.enumValues).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

function serviceError(error: OrientationServiceError) {
  return apiError(error.status, error.code, error.message, error.details);
}

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = listQuerySchema.parse({
      reviewStatus: url.searchParams.get("reviewStatus") ?? undefined,
      limit: url.searchParams.get("limit") ?? 25,
    });
    return Response.json(await listOrientationAssessments(query));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const body = orientationProposalSchema.parse(await request.json());
    const assessment = await proposeOrientationAssessment({
      ...body,
      // Identity always comes from the session, never the request body.
      reviewerUserId: authorization.user.id,
      reviewerLabel: authorization.user.displayName,
    });
    return Response.json({ data: assessment }, { status: 201 });
  } catch (error) {
    if (error instanceof OrientationServiceError) return serviceError(error);
    return handleApiError(error);
  }
}
