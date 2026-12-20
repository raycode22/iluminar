import { z } from "zod";
import {
  SecretDecryptionError,
  SecretUnavailableError,
  decryptProviderCredentialSecret,
  listProviderCredentials,
} from "@/modules/configuration/secrets";
import { getConfigurationValue } from "@/modules/configuration/settings";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";
import {
  connectivityModelIdentifier,
  testProviderConnectivity,
} from "@/modules/auth/ai-connectivity";
import {
  SECRETS_READ_AUDIT_ACTION,
  recordCredentialAuditEvent,
} from "@/modules/auth/credential-audit";

const paramsSchema = z.object({ credentialId: z.string().uuid() });

/**
 * Bounded connectivity check. The secret is decrypted server-side, passed to
 * the injected tester, and never returned, logged, or written to the audit.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ credentialId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { credentialId } = paramsSchema.parse(await context.params);
    const credential = (await listProviderCredentials()).find(
      (row) => row.id === credentialId && row.providerType === "ai_model",
    );
    if (!credential) {
      return apiError(404, "NOT_FOUND", "Provider credential was not found");
    }
    if (credential.status !== "active") {
      return apiError(
        409,
        "CREDENTIAL_NOT_ACTIVE",
        "Only active credentials can be tested",
      );
    }

    let secret: string;
    try {
      secret = (await decryptProviderCredentialSecret(credentialId)).secret;
    } catch (error) {
      if (error instanceof SecretUnavailableError) {
        return Response.json({
          data: {
            status: "not_configured",
            latencyMs: null,
            message: "Credential decryption is not configured",
          },
        });
      }
      if (error instanceof SecretDecryptionError) {
        return Response.json({
          data: {
            status: "unavailable",
            latencyMs: null,
            message: "The stored credential could not be decrypted",
          },
        });
      }
      throw error;
    }

    const routing = await getConfigurationValue("ai.routing");
    const result = await testProviderConnectivity({
      providerKey: credential.providerKey,
      modelIdentifier: connectivityModelIdentifier(
        credential.providerKey,
        routing,
      ),
      apiKey: secret,
    });

    await recordCredentialAuditEvent(request, {
      actorUserId: authorization.user.id,
      action: SECRETS_READ_AUDIT_ACTION,
      providerKey: credential.providerKey,
      label: credential.label,
      maskedHint: credential.maskedHint,
      targetId: credential.id,
      metadata: { resultStatus: result.status },
    });

    return Response.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
