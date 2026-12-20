import { z } from "zod";
import {
  ConfigurationNamespaceError,
  ConfigurationValidationError,
  readNamespaceConfiguration,
  updateNamespaceConfiguration,
} from "@/modules/auth/control-center-settings";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const NAMESPACE = "analysis";
const DESCRIPTION =
  "Active methodology versions and coverage sufficiency policy.";

const updateSchema = z
  .object({
    values: z.record(z.string().trim().min(1).max(120), z.unknown()),
    rationale: z.string().trim().min(20).max(1000),
  })
  .strict();

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const configuration = await readNamespaceConfiguration(
      NAMESPACE,
      DESCRIPTION,
    );
    return Response.json({
      data: configuration,
      // Core's resolveEffectiveConfiguration is unavailable in this workspace.
      resolutionSource: "local_configuration_registry",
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
    const result = await updateNamespaceConfiguration({
      namespace: NAMESPACE,
      values: body.values,
      rationale: body.rationale,
      actorUserId: authorization.user.id,
    });
    return Response.json({ data: result });
  } catch (error) {
    if (error instanceof ConfigurationValidationError) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        "Request validation failed",
        error.issues,
      );
    }
    if (error instanceof ConfigurationNamespaceError) {
      return apiError(409, error.code, error.message);
    }
    return handleApiError(error);
  }
}
