import { z } from "zod";
import {
  ConfigurationNamespaceError,
  ConfigurationValidationError,
  isRegisteredConfigurationPath,
  readNamespaceConfiguration,
  updateNamespaceConfiguration,
} from "@/modules/auth/control-center-settings";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const NAMESPACE = "system";
const PATH = "system.operations";
const DESCRIPTION = "Maintenance mode and Control Center feature flags.";

/**
 * Requires `system.operations` in the configuration registry
 * (src/modules/configuration/registry.ts) with a schema such as
 * `{ maintenanceMode: boolean; featureFlags: Record<string, boolean> }`.
 * Until that entry exists this route reports NAMESPACE_NOT_REGISTERED rather
 * than inventing values or writing outside the registry.
 */
function namespaceAvailability() {
  return isRegisteredConfigurationPath(PATH)
    ? null
    : apiError(
        503,
        "NAMESPACE_NOT_REGISTERED",
        `${PATH} is not registered in the configuration registry`,
      );
}

const updateSchema = z
  .object({
    values: z.record(z.string().trim().min(1).max(120), z.unknown()),
    rationale: z.string().trim().min(20).max(1000),
  })
  .strict();

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;
  const unavailable = namespaceAvailability();
  if (unavailable) return unavailable;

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
  const unavailable = namespaceAvailability();
  if (unavailable) return unavailable;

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
