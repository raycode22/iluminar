import { z } from "zod";
import { desc } from "drizzle-orm";
import { db } from "@/server/db";
import { evidenceItems } from "@/server/db/schema";
import {
  evidenceRecordInputSchema,
  recordEvidence,
} from "@/modules/evidence/record";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const createEvidenceSchema = z
  .object({
    sourceUrl: evidenceRecordInputSchema.shape.sourceUrl,
    contentItemId: z.string().uuid().optional(),
    evidenceType: z.string().trim().min(1).max(80),
    permittedExcerpt: z.string().trim().max(2000).optional(),
    method: z.string().trim().min(1).max(200),
    collector: z.string().trim().min(1).max(200),
  })
  .strict();

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = listQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? 25,
    });
    // Core's listRecentEvidence is not available in this workspace; this is
    // an explicit safe projection, without provenance JSON or audit internals.
    const rows = await db
      .select({
        id: evidenceItems.id,
        sourceUrl: evidenceItems.sourceUrl,
        contentItemId: evidenceItems.contentItemId,
        sourceEntityId: evidenceItems.sourceEntityId,
        evidenceType: evidenceItems.evidenceType,
        publicationDate: evidenceItems.publicationDate,
        permittedExcerpt: evidenceItems.permittedExcerpt,
        independence: evidenceItems.independence,
        directness: evidenceItems.directness,
        reviewStatus: evidenceItems.reviewStatus,
        createdAt: evidenceItems.createdAt,
      })
      .from(evidenceItems)
      .orderBy(desc(evidenceItems.createdAt), desc(evidenceItems.id))
      .limit(query.limit);
    return Response.json({
      data: rows,
      limit: query.limit,
      listSource: "local_evidence_items_projection",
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
    const body = createEvidenceSchema.parse(await request.json());
    const result = await recordEvidence({
      sourceUrl: body.sourceUrl,
      contentItemId: body.contentItemId,
      evidenceType: body.evidenceType,
      permittedExcerpt: body.permittedExcerpt,
      provenance: {
        method: body.method,
        collector: body.collector,
        collectedAt: new Date(),
      },
      initiatedByUserId: authorization.user.id,
    });
    return Response.json(
      {
        data: {
          id: result.evidence.id,
          sourceUrl: result.evidence.sourceUrl,
          contentItemId: result.evidence.contentItemId,
          sourceEntityId: result.evidence.sourceEntityId,
          evidenceType: result.evidence.evidenceType,
          publicationDate: result.evidence.publicationDate,
          permittedExcerpt: result.evidence.permittedExcerpt,
          independence: result.evidence.independence,
          directness: result.evidence.directness,
          reviewStatus: result.evidence.reviewStatus,
          createdAt: result.evidence.createdAt,
          created: result.created,
        },
      },
      { status: result.created ? 201 : 200 },
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Content item was not found"
    ) {
      return apiError(422, "CONTENT_ITEM_NOT_FOUND", error.message);
    }
    return handleApiError(error);
  }
}
