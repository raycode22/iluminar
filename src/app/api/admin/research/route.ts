import {
  ResearchFindingError,
  listResearchFindings,
  recordResearchFinding,
} from "@/modules/research/evidence-research";
import {
  mapResearchFindingError,
  researchListQuerySchema,
  researchRecordBodySchema,
} from "@/modules/auth/research-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

function researchError(error: ResearchFindingError) {
  const mapped = mapResearchFindingError(error);
  return apiError(mapped.status, mapped.code, mapped.message, mapped.details);
}

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = researchListQuerySchema.parse({
      subjectEntityId: url.searchParams.get("subjectEntityId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      findingType: url.searchParams.get("findingType") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
    });
    const findings = await listResearchFindings(query);
    return Response.json({ data: findings, limit: query.limit });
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
    const body = researchRecordBodySchema.parse(await request.json());
    const result = await recordResearchFinding({
      ...body,
      // Identity always comes from the session, never the request body.
      researcherLabel: body.researcherLabel ?? authorization.user.displayName,
      researcherUserId: authorization.user.id,
    });
    return Response.json({ data: result }, { status: 201 });
  } catch (error) {
    if (error instanceof ResearchFindingError) return researchError(error);
    return handleApiError(error);
  }
}
