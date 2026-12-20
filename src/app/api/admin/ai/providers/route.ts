import { z } from "zod";
import {
  SecretUnavailableError,
  listProviderCredentials,
  storeProviderCredential,
  type ProviderCredentialSummary,
} from "@/modules/configuration/secrets";
import { getConfigurationValue } from "@/modules/configuration/settings";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";
import {
  aiProviderRegistry,
  findAiProvider,
} from "@/modules/auth/ai-provider-registry";
import { recordCredentialAuditEvent } from "@/modules/auth/credential-audit";

const createProviderSchema = z
  .object({
    providerKey: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(200),
    apiKey: z.string().trim().min(8).max(4000),
  })
  .strict();

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const [credentials, routing] = await Promise.all([
      listProviderCredentials(),
      getConfigurationValue("ai.routing"),
    ]);
    return Response.json({
      data: {
        // Masked summaries only: no ciphertext, nonce, auth tag, or plaintext.
        credentials: credentials
          .filter((credential) => credential.providerType === "ai_model")
          .map((credential) => ({
            id: credential.id,
            providerKey: credential.providerKey,
            label: credential.label,
            maskedHint: credential.maskedHint,
            status: credential.status,
            keyVersion: credential.keyVersion,
            createdAt: credential.createdAt,
            rotatedAt: credential.rotatedAt,
            disabledAt: credential.disabledAt,
          })),
        providers: aiProviderRegistry,
        routing,
      },
    });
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
    const body = createProviderSchema.parse(await request.json());
    const provider = findAiProvider(body.providerKey);
    if (!provider) {
      return apiError(
        400,
        "UNSUPPORTED_PROVIDER",
        "The provider key is not listed in the AI provider registry",
      );
    }

    let summary: ProviderCredentialSummary;
    try {
      summary = await storeProviderCredential({
        providerType: "ai_model",
        providerKey: provider.providerKey,
        label: body.label,
        secret: body.apiKey,
        createdByUserId: authorization.user.id,
      });
    } catch (error) {
      if (error instanceof SecretUnavailableError) {
        return apiError(
          503,
          "SECRET_STORAGE_UNAVAILABLE",
          "Credential storage is not configured on this server",
        );
      }
      throw error;
    }

    await recordCredentialAuditEvent(request, {
      actorUserId: authorization.user.id,
      action: "secrets.created",
      providerKey: summary.providerKey,
      label: summary.label,
      maskedHint: summary.maskedHint,
      targetId: summary.id,
      metadata: { adapterImplemented: provider.adapterImplemented },
    });

    return Response.json(
      {
        data: {
          id: summary.id,
          providerKey: summary.providerKey,
          label: summary.label,
          maskedHint: summary.maskedHint,
          status: summary.status,
          adapterImplemented: provider.adapterImplemented,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
