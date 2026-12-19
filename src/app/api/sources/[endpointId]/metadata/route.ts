import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  auditEvents,
  entities,
  sourceDirectoryEntries,
  sourceEndpoints,
  sourceMetadataVerifications,
} from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

export const metadataVerificationFields = [
  "publisher_identity",
  "canonical_domain",
  "official_website",
  "feed_endpoint",
  "geographic_coverage",
  "language",
  "platform",
  "source_type",
  "parent_organization",
  "ownership_evidence",
  "public_documentation_url",
] as const;

const verificationSchema = z.object({
  field: z.enum(metadataVerificationFields),
  decision: z.enum(["verified", "corrected", "disputed", "unknown"]),
  value: z
    .union([z.string().max(2000), z.array(z.string().max(200))])
    .nullable()
    .optional(),
  provenance: z.enum([
    "publisher_provided",
    "public_documentation",
    "human_verified",
    "system_derived",
  ]),
  rationale: z.string().trim().min(10).max(3000),
  evidenceReferences: z
    .array(
      z.object({
        sourceUrl: z
          .string()
          .url()
          .max(2048)
          .refine(
            (value) =>
              ["http:", "https:"].includes(new URL(value).protocol) &&
              !new URL(value).username &&
              !new URL(value).password,
            "Evidence must be a credential-free HTTP or HTTPS URL",
          ),
        note: z.string().trim().min(1).max(500),
      }),
    )
    .min(1)
    .max(10),
});

function currentValues(input: {
  entity: typeof entities.$inferSelect;
  endpoint: typeof sourceEndpoints.$inferSelect;
  directory: typeof sourceDirectoryEntries.$inferSelect | null;
}): Record<(typeof metadataVerificationFields)[number], unknown> {
  return {
    publisher_identity: input.entity.canonicalName,
    canonical_domain: input.entity.canonicalDomain,
    official_website: input.directory?.websiteUrl ?? null,
    feed_endpoint: input.endpoint.url,
    geographic_coverage: input.endpoint.geographicCoverage,
    language: input.endpoint.language,
    platform: input.endpoint.platform,
    source_type: input.directory?.sourceType ?? null,
    parent_organization: null,
    ownership_evidence: null,
    public_documentation_url: input.entity.publicDocumentationUrl,
  };
}

async function loadEntry(endpointId: string) {
  const [row] = await db
    .select({
      entity: entities,
      endpoint: sourceEndpoints,
      directory: sourceDirectoryEntries,
    })
    .from(sourceEndpoints)
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .leftJoin(
      sourceDirectoryEntries,
      eq(sourceDirectoryEntries.endpointId, sourceEndpoints.id),
    )
    .where(eq(sourceEndpoints.id, endpointId))
    .limit(1);
  return row ?? null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ endpointId: string }> },
) {
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const { endpointId } = z
      .object({ endpointId: z.string().uuid() })
      .parse(await context.params);
    const row = await loadEntry(endpointId);
    if (!row) return apiError(404, "NOT_FOUND", "Source endpoint not found");
    const history = await db
      .select()
      .from(sourceMetadataVerifications)
      .where(eq(sourceMetadataVerifications.sourceEndpointId, endpointId))
      .orderBy(desc(sourceMetadataVerifications.verifiedAt))
      .limit(200);
    return Response.json({
      data: {
        entityId: row.entity.id,
        endpointId: row.endpoint.id,
        current: currentValues(row),
        history,
        provenance: {
          source_type: "publisher_directory_import",
          geographic_coverage: Object.keys(
            row.endpoint.geographicCoverageProvenance,
          ).length
            ? "recorded per value"
            : "unknown",
          language: row.endpoint.languageProvenance ?? "unknown",
          canonical_domain: "unknown_unless_verified",
        },
        availableFields: metadataVerificationFields,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ endpointId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const { endpointId } = z
      .object({ endpointId: z.string().uuid() })
      .parse(await context.params);
    const body = verificationSchema.parse(await request.json());
    const row = await loadEntry(endpointId);
    if (!row) return apiError(404, "NOT_FOUND", "Source endpoint not found");
    const current = currentValues(row);
    const previousValue = current[body.field];
    const nextValue =
      body.decision === "unknown" ? null : (body.value ?? previousValue);

    const result = await db.transaction(async (transaction) => {
      const [verification] = await transaction
        .insert(sourceMetadataVerifications)
        .values({
          entityId: row.entity.id,
          sourceEndpointId: row.endpoint.id,
          field: body.field,
          previousValue,
          nextValue,
          decision: body.decision,
          valueStatus:
            body.decision === "verified"
              ? "verified"
              : body.decision === "corrected"
                ? "verified"
                : body.decision === "disputed"
                  ? "disputed"
                  : "unknown",
          provenance: body.provenance,
          rationale: body.rationale,
          evidenceReferences: body.evidenceReferences,
          reviewerUserId: authorization.user.id,
          reviewerLabel: `user:${authorization.user.id}`,
        })
        .returning();

      if (body.decision === "corrected" && body.value !== undefined) {
        if (body.field === "canonical_domain") {
          await transaction
            .update(entities)
            .set({ canonicalDomain: String(body.value) })
            .where(eq(entities.id, row.entity.id));
        } else if (body.field === "public_documentation_url") {
          await transaction
            .update(entities)
            .set({ publicDocumentationUrl: String(body.value) })
            .where(eq(entities.id, row.entity.id));
        } else if (body.field === "language") {
          await transaction
            .update(sourceEndpoints)
            .set({
              language: String(body.value),
              languageProvenance: body.provenance,
            })
            .where(eq(sourceEndpoints.id, row.endpoint.id));
        } else if (body.field === "geographic_coverage") {
          const values = Array.isArray(body.value)
            ? body.value.map(String)
            : [String(body.value)];
          await transaction
            .update(sourceEndpoints)
            .set({
              geographicCoverage: values,
              geographicCoverageProvenance: Object.fromEntries(
                values.map((value) => [
                  value,
                  { provenance: body.provenance, confidence: null },
                ]),
              ),
            })
            .where(eq(sourceEndpoints.id, row.endpoint.id));
        } else if (body.field === "official_website" && row.directory) {
          await transaction
            .update(sourceDirectoryEntries)
            .set({ websiteUrl: String(body.value) })
            .where(eq(sourceDirectoryEntries.id, row.directory.id));
        } else if (body.field === "source_type" && row.directory) {
          await transaction
            .update(sourceDirectoryEntries)
            .set({ sourceType: String(body.value) })
            .where(eq(sourceDirectoryEntries.id, row.directory.id));
        }
      }

      await transaction.insert(auditEvents).values({
        actorUserId: authorization.user.id,
        action: "source.metadata.verify",
        targetType: "source_endpoint",
        targetId: row.endpoint.id,
        metadata: {
          verificationId: verification.id,
          field: body.field,
          decision: body.decision,
          provenance: body.provenance,
        },
      });
      return verification;
    });

    return Response.json({ data: result }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
