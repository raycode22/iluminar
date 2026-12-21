import { z } from "zod";
import { editorialPracticeDimensions } from "@/domain/editorial-practice";
import {
  listPracticeAssessments,
  mapPracticeError,
  practiceAssessmentSchema,
  recordPracticeAssessment,
} from "@/modules/auth/practice-administration";
import { reviewStatusEnum } from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  requireAdministratorOrEditorApi,
  validateMutationOrigin,
} from "@/server/api";

const listQuerySchema = z.object({
  subjectEntityId: z.string().uuid().optional(),
  dimension: z.enum(editorialPracticeDimensions).optional(),
  reviewStatus: z.enum(reviewStatusEnum.enumValues).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function GET(request: Request) {
  const authorization = await requireAdministratorOrEditorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = listQuerySchema.parse({
      subjectEntityId: url.searchParams.get("subjectEntityId") ?? undefined,
      dimension: url.searchParams.get("dimension") ?? undefined,
      reviewStatus: url.searchParams.get("reviewStatus") ?? undefined,
      limit: url.searchParams.get("limit") ?? 50,
    });
    return Response.json({ data: await listPracticeAssessments(query) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorOrEditorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const body = practiceAssessmentSchema.parse(await request.json());
    const assessment = await recordPracticeAssessment({
      ...body,
      // Identity always comes from the session, never the request body.
      reviewerUserId: authorization.user.id,
      reviewerLabel: authorization.user.displayName,
    });
    return Response.json({ data: assessment }, { status: 201 });
  } catch (error) {
    const mapped = mapPracticeError(error);
    if (mapped) return apiError(mapped.status, mapped.code, mapped.message);
    return handleApiError(error);
  }
}
