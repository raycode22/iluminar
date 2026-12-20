import { z } from "zod";
import { listProviderCredentials } from "@/modules/configuration/secrets";
import {
  providerAdapters,
  providerCredential,
} from "@/modules/providers/registry";
import { providerKeys } from "@/modules/providers/types";
import {
  handleApiError,
  recordAuditEvent,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ providerKey: z.enum(providerKeys) });

/**
 * Presence and shape only. This never calls the news provider, never reads a
 * quota endpoint, and never consumes provider quota.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ providerKey: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { providerKey } = paramsSchema.parse(await context.params);
    const adapter = providerAdapters[providerKey];
    const credential = providerCredential(providerKey);
    const credentialConfigured = Boolean(credential);
    // The value is inspected in-process and only booleans are returned.
    const formatValid = credential
      ? credential.length >= 8 &&
        credential.length <= 4000 &&
        !/\s/.test(credential)
      : false;
    const storedActiveCredentials = (await listProviderCredentials()).filter(
      (row) =>
        row.providerType === "news_api" &&
        row.providerKey === providerKey &&
        row.status === "active",
    ).length;

    await recordAuditEvent(
      request,
      authorization.user.id,
      "provider.credential.checked",
      "ingestion_provider",
      providerKey,
      {
        credentialConfigured,
        formatValid,
        storedActiveCredentials,
        networkCalled: false,
        quotaConsumed: false,
      },
    );

    return Response.json({
      data: {
        providerKey,
        displayName: adapter.displayName,
        credentialConfigured,
        formatValid,
        storedActiveCredentials,
        networkCalled: false,
        quotaConsumed: false,
        note: "Presence and format check only. The provider was not called and no quota was consumed.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
