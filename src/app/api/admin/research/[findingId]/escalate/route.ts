import { z } from "zod";
import {
  ResearchFindingError,
  escalateResearchFinding,
} from "@/modules/research/evidence-research";
import {
  mapResearchFindingError,
  researchEscalateBodySchema,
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
    const body = researchEscalateBodySchema.parse(await request.json());
    const finding = await escalateResearchFinding({
      findingId,
      ...body,
      reviewerLabel: body.reviewerLabel ?? authorization.user.displayName,
    });
    return Response.json({ data: finding });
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
