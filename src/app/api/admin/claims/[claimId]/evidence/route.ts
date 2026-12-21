import { z } from "zod";
import {
  claimEvidenceRelations,
  linkClaimEvidence,
} from "@/modules/claims/record";
import {
  requireAdministratorOrEditorApi,
  validateMutationOrigin,
} from "@/server/api";
import { mapClaimServiceError } from "../../_errors";

const paramsSchema = z.object({ claimId: z.string().uuid() });

const linkEvidenceBodySchema = z
  .object({
    evidenceItemId: z.string().uuid(),
    relation: z.enum(claimEvidenceRelations),
    rationale: z.string().trim().min(10).max(4000),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ claimId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorOrEditorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { claimId } = paramsSchema.parse(await context.params);
    const body = linkEvidenceBodySchema.parse(await request.json());
    const evidenceLink = await linkClaimEvidence({
      claimId,
      evidenceItemId: body.evidenceItemId,
      relation: body.relation,
      rationale: body.rationale,
      initiatedByUserId: authorization.user.id,
    });
    return Response.json({ data: evidenceLink }, { status: 201 });
  } catch (error) {
    return mapClaimServiceError(error);
  }
}
