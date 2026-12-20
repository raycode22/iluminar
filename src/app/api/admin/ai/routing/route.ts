import { z } from "zod";
import {
  aiRoutingSchema,
  getConfigurationDefinitionByPath,
} from "@/modules/configuration/registry";
import {
  getConfigurationSetting,
  getConfigurationValue,
  setConfigurationValue,
} from "@/modules/configuration/settings";
import { taskTypeRegistry } from "@/modules/agents/task-types";
import { aiProviderRegistry } from "@/modules/auth/ai-provider-registry";
import { validateAiRoutingAssignments } from "@/modules/auth/ai-routing-validation";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const routingUpdateSchema = z
  .object({
    defaultProvider: z.string().trim().min(1).max(80).optional(),
    defaultModel: z.string().trim().min(1).max(200).optional(),
    tasks: z
      .record(
        z.string().trim().min(1).max(120),
        z.object({
          provider: z.string().trim().min(1).max(80),
          model: z.string().trim().min(1).max(200),
        }),
      )
      .optional(),
    changeReason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const setting = await getConfigurationSetting("ai.routing");
    return Response.json({
      data: {
        routing: setting.value,
        source: setting.source,
        updatedAt: setting.entry?.updatedAt ?? null,
        taskCategories: Object.entries(taskTypeRegistry).map(([key, task]) => ({
          key,
          description: task.description,
        })),
        providers: aiProviderRegistry,
        schemaVersion:
          getConfigurationDefinitionByPath("ai.routing").schemaVersion,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const body = routingUpdateSchema.parse(await request.json());
    const { changeReason, tasks, ...assignments } = body;
    if (!tasks && Object.keys(assignments).length === 0) {
      return apiError(
        400,
        "NO_ASSIGNMENTS",
        "At least one routing assignment is required",
      );
    }

    const current = await getConfigurationValue("ai.routing");
    const routingError = validateAiRoutingAssignments({
      current,
      next: { ...assignments, tasks },
    });
    if (routingError) {
      return apiError(400, routingError.code, routingError.message);
    }
    const next = aiRoutingSchema.parse({
      ...current,
      ...assignments,
      tasks: tasks ? { ...current.tasks, ...tasks } : current.tasks,
    });

    const result = await setConfigurationValue({
      path: "ai.routing",
      value: next,
      changeReason:
        changeReason ?? "AI routing updated from the Control Center",
      actorUserId: authorization.user.id,
    });

    return Response.json({
      data: {
        routing: result.entry.value,
        changed: result.changed,
        historyId: result.history.id,
        updatedAt: result.entry.updatedAt,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
