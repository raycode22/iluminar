import { z } from "zod";
import {
  agentParamsSchema,
  applyAgentDefinitionChange,
  autonomyLevelSchema,
  rationaleSchema,
} from "@/modules/auth/agent-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const settingsSchema = z
  .object({
    active: z.boolean(),
    autonomyLevel: autonomyLevelSchema,
    rationale: rationaleSchema,
  })
  .strict();

/** Core's applyAgentDefinitionSettings is unavailable; this is the local transactional equivalent. */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ agentId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { agentId } = agentParamsSchema.parse(await context.params);
    const body = settingsSchema.parse(await request.json());
    const result = await applyAgentDefinitionChange({
      agentId,
      nextActive: body.active,
      nextAutonomyLevel: body.autonomyLevel,
      rationale: body.rationale,
      actorUserId: authorization.user.id,
      action: "agent.definition.updated",
    });
    if (result.kind === "not_found") {
      return apiError(404, "NOT_FOUND", "Agent definition was not found");
    }
    if (result.kind === "no_change") {
      return apiError(
        409,
        "NO_SETTING_CHANGE",
        "The requested settings match the current definition",
      );
    }
    if (result.kind === "no_capabilities") {
      return apiError(
        409,
        "AGENT_HAS_NO_CAPABILITIES",
        "An agent cannot be activated without an allowed capability",
      );
    }
    return Response.json({ data: result.agent });
  } catch (error) {
    return handleApiError(error);
  }
}
