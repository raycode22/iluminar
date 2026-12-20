import { z } from "zod";
import { env } from "@/server/env";
import {
  apiError,
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { analyzeArticleFraming } from "@/modules/framing/assessment";
import { agentUsageLimitsFromEnvironment } from "@/modules/agents/usage-limits";
import {
  createAssignedProvider,
  ModelCredentialUnavailableError,
  resolveModelAssignment,
} from "@/modules/agents/model-routing";
import { ModelConfigurationError } from "@/modules/agents/model";

export async function POST(
  request: Request,
  context: { params: Promise<{ articleId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;
  try {
    const { articleId } = z
      .object({ articleId: z.string().uuid() })
      .parse(await context.params);
    const body = z
      .object({ force: z.boolean().optional() })
      .parse(await request.json().catch(() => ({})));
    const assignment = await resolveModelAssignment("article_framing");
    const assigned = await createAssignedProvider(assignment);
    const result = await analyzeArticleFraming({
      contentItemId: articleId,
      ...(assigned.providerKey === "subq"
        ? { decisionProvider: assigned.decisionProvider }
        : { model: assigned.model }),
      assignment,
      limits: agentUsageLimitsFromEnvironment(env),
      timeoutSeconds: env.AGENT_MODEL_TIMEOUT_SECONDS,
      initiatedByUserId: authorization.user.id,
      force: body.force,
    });
    if (result.status === "created") {
      return Response.json({ data: result }, { status: 201 });
    }
    if (result.status === "cached") {
      return Response.json({ data: result });
    }
    if (result.status === "concurrency_limited") {
      return apiError(429, "CONCURRENCY_LIMITED", result.message);
    }
    if (result.status === "not_grouped") {
      return apiError(409, "STORY_REQUIRED", result.message);
    }
    if (result.status === "quota_exhausted") {
      return apiError(429, "MODEL_QUOTA_EXHAUSTED", result.message);
    }
    return apiError(422, "INVALID_MODEL_OUTPUT", result.message);
  } catch (error) {
    if (error instanceof ModelCredentialUnavailableError) {
      return apiError(
        503,
        "MODEL_NOT_CONFIGURED",
        "No credential is configured for the assigned framing model. The article remains readable without analysis.",
      );
    }
    if (error instanceof ModelConfigurationError) {
      return apiError(409, "MODEL_CONFIGURATION_INVALID", error.message);
    }
    return handleApiError(error);
  }
}
