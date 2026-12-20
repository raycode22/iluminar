import { z } from "zod";
import {
  SecretUnavailableError,
  disableProviderCredential,
  listProviderCredentials,
  type ProviderCredentialStatus,
  type ProviderCredentialSummary,
} from "@/modules/configuration/secrets";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";
import { recordCredentialAuditEvent } from "@/modules/auth/credential-audit";

const paramsSchema = z.object({ credentialId: z.string().uuid() });

const statusSchema = z
  .object({
    status: z.enum(["active", "disabled", "revoked"]),
    changeReason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

/**
 * Explicit transition policy. Credentials are write-only: the secrets module
 * has no re-enable operation, so revoked or disabled credentials must be
 * replaced with a new stored credential rather than reactivated.
 */
const allowedTransitions: Record<
  ProviderCredentialStatus,
  readonly ProviderCredentialStatus[]
> = {
  active: ["disabled", "revoked"],
  disabled: ["revoked"],
  revoked: [],
};

export async function PATCH(
  request: Request,
  context: { params: Promise<{ credentialId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { credentialId } = paramsSchema.parse(await context.params);
    const body = statusSchema.parse(await request.json());

    const credential = (await listProviderCredentials()).find(
      (row) => row.id === credentialId,
    );
    if (!credential) {
      return apiError(404, "NOT_FOUND", "Provider credential was not found");
    }
    const previousStatus = credential.status;
    if (body.status === previousStatus) {
      return apiError(
        409,
        "NO_STATUS_CHANGE",
        "The requested status matches the current status",
      );
    }
    if (body.status === "active") {
      return apiError(
        409,
        "REACTIVATION_UNSUPPORTED",
        "Credentials cannot be re-enabled; store a new credential instead",
      );
    }
    if (!allowedTransitions[previousStatus].includes(body.status)) {
      return apiError(
        409,
        "INVALID_STATUS_TRANSITION",
        `Cannot change status from ${previousStatus} to ${body.status}`,
      );
    }

    let summary: ProviderCredentialSummary;
    try {
      summary = await disableProviderCredential({
        credentialId,
        status: body.status,
        actorUserId: authorization.user.id,
      });
    } catch (error) {
      if (error instanceof SecretUnavailableError) {
        return apiError(404, "NOT_FOUND", "Provider credential was not found");
      }
      throw error;
    }

    await recordCredentialAuditEvent(request, {
      actorUserId: authorization.user.id,
      action: "secrets.status_changed",
      providerKey: summary.providerKey,
      label: summary.label,
      maskedHint: summary.maskedHint,
      targetId: summary.id,
      metadata: {
        previousStatus,
        nextStatus: summary.status,
        changeReason: body.changeReason ?? null,
      },
    });

    return Response.json({
      data: {
        id: summary.id,
        providerKey: summary.providerKey,
        label: summary.label,
        maskedHint: summary.maskedHint,
        status: summary.status,
        previousStatus,
        disabledAt: summary.disabledAt,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
