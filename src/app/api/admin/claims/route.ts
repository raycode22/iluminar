import { z } from "zod";
import { desc } from "drizzle-orm";
import { db } from "@/server/db";
import { claims } from "@/server/db/schema";
import {
  claimEvidenceRelations,
  linkClaimEvidence,
  recordClaim,
} from "@/modules/claims/record";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const createClaimSchema = z
  .object({
    normalizedClaim: z.string().trim().min(10).max(4000),
    sourceContentItemId: z.string().uuid().optional(),
    methodVersion: z.string().trim().min(1).max(80),
    evidenceItemId: z.string().uuid().optional(),
    relation: z.enum(claimEvidenceRelations).optional(),
    linkRationale: z.string().trim().min(10).max(4000).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.evidenceItemId && (!value.relation || !value.linkRationale)) {
      context.addIssue({
        code: "custom",
        path: ["evidenceItemId"],
        message: "Linking evidence requires both relation and linkRationale",
      });
    }
    if (!value.evidenceItemId && (value.relation || value.linkRationale)) {
      context.addIssue({
        code: "custom",
        path: ["evidenceItemId"],
        message: "relation and linkRationale require an evidenceItemId",
      });
    }
  });

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = listQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? 25,
    });
    // Core's listClaimsWithDetails is not available in this workspace; this
    // projection returns claim fields only, without provenance or links.
    const rows = await db
      .select({
        id: claims.id,
        normalizedClaim: claims.normalizedClaim,
        sourceContentItemId: claims.sourceContentItemId,
        claimSpan: claims.claimSpan,
        scope: claims.scope,
        methodVersion: claims.methodVersion,
        reviewStatus: claims.reviewStatus,
        createdAt: claims.createdAt,
      })
      .from(claims)
      .orderBy(desc(claims.createdAt), desc(claims.id))
      .limit(query.limit);
    return Response.json({
      data: rows,
      limit: query.limit,
      listSource: "local_claims_projection",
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
    const body = createClaimSchema.parse(await request.json());
    const claimResult = await recordClaim({
      normalizedClaim: body.normalizedClaim,
      sourceContentItemId: body.sourceContentItemId,
      methodVersion: body.methodVersion,
      initiatedByUserId: authorization.user.id,
    });
    if (!body.evidenceItemId) {
      return Response.json(
        { data: { claim: claimResult.claim, evidenceLink: null } },
        { status: claimResult.created ? 201 : 200 },
      );
    }
    const { relation, linkRationale } = body;
    if (!relation || !linkRationale) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        "Linking evidence requires relation and linkRationale",
      );
    }
    const evidenceLink = await linkClaimEvidence({
      claimId: claimResult.claim.id,
      evidenceItemId: body.evidenceItemId,
      relation,
      rationale: linkRationale,
      initiatedByUserId: authorization.user.id,
    });
    return Response.json(
      { data: { claim: claimResult.claim, evidenceLink } },
      { status: 201 },
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "Source content item was not found" ||
        error.message === "Evidence item was not found")
    ) {
      return apiError(422, "REFERENCE_NOT_FOUND", error.message);
    }
    if (
      error instanceof Error &&
      error.message === "This evidence item is already linked to the claim"
    ) {
      return apiError(409, "EVIDENCE_ALREADY_LINKED", error.message);
    }
    return handleApiError(error);
  }
}
