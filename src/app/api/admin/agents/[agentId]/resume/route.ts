import { z } from "zod";
import {
  agentParamsSchema,
  applyAgentDefinitionChange,
  rationaleSchema,
} from "@/modules/auth/agent-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const resumeSchema = z.object({ rationale: rationaleSchema }).strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ agentId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { agentId } = agentParamsSchema.parse(await context.params);
    const body = resumeSchema.parse(await request.json());
    const result = await applyAgentDefinitionChange({
      agentId,
      nextActive: true,
      rationale: body.rationale,
      actorUserId: authorization.user.id,
      action: "agent.resumed",
    });
    if (result.kind === "not_found") {
      return apiError(404, "NOT_FOUND", "Agent definition was not found");
    }
    if (result.kind === "no_change") {
      return apiError(
        409,
        "AGENT_ALREADY_ACTIVE",
        "The agent is already active",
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
