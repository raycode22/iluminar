import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { disputes } from "@/server/db/schema";
import { checkDisputeResolution } from "@/modules/disputes/resolution";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const resolutionSchema = z.object({
  status: z.enum(["resolved", "rejected", "needs_review"]),
  resolution: z.string().trim().min(10).max(3000),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ disputeId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;
  try {
    const { disputeId } = z
      .object({ disputeId: z.string().uuid() })
      .parse(await context.params);
    const body = resolutionSchema.parse(await request.json());
    const [existing] = await db
      .select({
        status: disputes.status,
        submitterUserId: disputes.submitterUserId,
      })
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);
    if (!existing) {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "Dispute not found" } },
        { status: 404 },
      );
    }
    const resolutionCheck = checkDisputeResolution(
      existing,
      authorization.user.id,
    );
    if (!resolutionCheck.ok) {
      return Response.json(
        {
          error: {
            code: resolutionCheck.code,
            message: resolutionCheck.message,
          },
        },
        { status: resolutionCheck.code === "SELF_RESOLUTION" ? 403 : 409 },
      );
    }
    const [row] = await db
      .update(disputes)
      .set({
        status: body.status,
        resolution: body.resolution,
        resolvedByUserId: authorization.user.id,
        resolvedAt: new Date(),
      })
      .where(
        and(eq(disputes.id, disputeId), eq(disputes.status, existing.status)),
      )
      .returning();
    if (!row) {
      return Response.json(
        {
          error: {
            code: "CONFLICT",
            message: "The dispute changed while it was being resolved",
          },
        },
        { status: 409 },
      );
    }
    await recordAuditEvent(
      request,
      authorization.user.id,
      "dispute.resolve",
      "dispute",
      disputeId,
      { status: body.status },
    );
    return Response.json({ data: row });
  } catch (error) {
    return handleApiError(error);
  }
}
