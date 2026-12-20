import { z } from "zod";
import {
  getConfigurationSetting,
  setConfigurationValue,
} from "@/modules/configuration/settings";
import { registrationPolicySchema } from "@/modules/configuration/registry";
import {
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const updateSchema = z
  .object({
    policy: registrationPolicySchema,
    changeReason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const setting = await getConfigurationSetting("registration.policy");
    return Response.json({
      data: {
        policy: setting.value,
        source: setting.source,
        updatedAt: setting.entry?.updatedAt ?? null,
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
    const body = updateSchema.parse(await request.json());
    const result = await setConfigurationValue({
      path: "registration.policy",
      value: body.policy,
      changeReason:
        body.changeReason ??
        `Registration policy set to ${body.policy} from the Control Center`,
      actorUserId: authorization.user.id,
    });
    return Response.json({
      data: {
        policy: result.entry.value,
        changed: result.changed,
        historyId: result.history.id,
        updatedAt: result.entry.updatedAt,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
