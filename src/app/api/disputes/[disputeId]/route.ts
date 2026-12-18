import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { disputes } from "@/server/db/schema";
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
    const [row] = await db
      .update(disputes)
      .set({
        status: body.status,
        resolution: body.resolution,
        resolvedByUserId: authorization.user.id,
        resolvedAt: new Date(),
      })
      .where(eq(disputes.id, disputeId))
      .returning();
    if (!row) {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "Dispute not found" } },
        { status: 404 },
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
