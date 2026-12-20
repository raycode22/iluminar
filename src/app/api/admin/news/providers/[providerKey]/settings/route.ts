import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { ingestionProviders } from "@/server/db/schema";
import { providerAdapters } from "@/modules/providers/registry";
import { providerKeys } from "@/modules/providers/types";
import {
  handleApiError,
  recordAuditEvent,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ providerKey: z.enum(providerKeys) });

const settingsSchema = z
  .object({
    enabled: z.boolean(),
    eligibility: z.enum(["development_only", "production_eligible"]),
  })
  .strict();

/**
 * Updates the single operational configuration row (ingestion_providers).
 * Core's applyNewsProviderSettings is not available in this workspace, so the
 * existing table is updated directly with an audit event.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ providerKey: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { providerKey } = paramsSchema.parse(await context.params);
    const body = settingsSchema.parse(await request.json());
    const adapter = providerAdapters[providerKey];
    // NewsAPI.org's Developer plan remains development-only.
    const eligibility =
      providerKey === "newsapi_org" ? "development_only" : body.eligibility;

    const [existing] = await db
      .select({
        enabled: ingestionProviders.enabled,
        eligibility: ingestionProviders.eligibility,
      })
      .from(ingestionProviders)
      .where(eq(ingestionProviders.providerKey, providerKey))
      .limit(1);

    const [row] = await db
      .insert(ingestionProviders)
      .values({
        providerKey,
        displayName: adapter.displayName,
        enabled: body.enabled,
        eligibility,
        docsUrl: adapter.docsUrl,
      })
      .onConflictDoUpdate({
        target: ingestionProviders.providerKey,
        set: {
          enabled: body.enabled,
          eligibility,
          displayName: adapter.displayName,
          docsUrl: adapter.docsUrl,
          lastConfiguredAt: new Date(),
        },
      })
      .returning();

    await recordAuditEvent(
      request,
      authorization.user.id,
      "provider.settings.updated",
      "ingestion_provider",
      providerKey,
      {
        enabled: row.enabled,
        eligibility: row.eligibility,
        requestedEligibility: body.eligibility,
        previousEnabled: existing?.enabled ?? null,
        previousEligibility: existing?.eligibility ?? null,
      },
    );

    return Response.json({
      data: {
        providerKey: row.providerKey,
        enabled: row.enabled,
        eligibility: row.eligibility,
        requestedEligibility: body.eligibility,
        lastConfiguredAt: row.lastConfiguredAt,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
