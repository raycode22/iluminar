import { z } from "zod";
import { proposeClaimReassessment } from "@/modules/claims/independence";
import {
  requireAdministratorOrEditorApi,
  validateMutationOrigin,
} from "@/server/api";
import { mapClaimServiceError } from "../../_errors";

const paramsSchema = z.object({ claimId: z.string().uuid() });

const reassessBodySchema = z
  .object({
    reason: z.string().trim().min(10).max(2000),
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
    const body = reassessBodySchema.parse(await request.json());
    // This appends a proposal audit event only; it never writes an assessment.
    const proposal = await proposeClaimReassessment({
      claimId,
      reason: body.reason,
      actorLabel: authorization.user.displayName,
      actorUserId: authorization.user.id,
    });
    return Response.json({ data: proposal });
  } catch (error) {
    return mapClaimServiceError(error);
  }
}
