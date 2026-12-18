import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { sourceEndpoints, sourceReviewHistory } from "@/server/db/schema";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const sourceUpdateSchema = z.object({
  active: z.boolean().optional(),
  validationStatus: z
    .enum(["unvalidated", "under_review", "validated", "rejected", "suspended"])
    .optional(),
  pollIntervalSeconds: z.number().int().min(300).max(86400).optional(),
  rationale: z.string().trim().min(10).max(3000).optional(),
  evidenceReferences: z
    .array(z.record(z.string(), z.unknown()))
    .max(20)
    .default([]),
  methodVersion: z.string().trim().min(1).max(80).default("source-review-v1"),
});

export async function PATCH(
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
    const body = sourceUpdateSchema.parse(await request.json());
    const [existing] = await db
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, endpointId))
      .limit(1);
    if (!existing) {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "Source endpoint not found" } },
        { status: 404 },
      );
    }
    if (body.validationStatus && !body.rationale) {
      return Response.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "A rationale is required for validation-status changes",
          },
        },
        { status: 400 },
      );
    }
    const [row] = await db
      .update(sourceEndpoints)
      .set({
        status:
          body.active === undefined
            ? existing.status
            : body.active
              ? "active"
              : "inactive",
        deactivatedAt:
          body.active === false
            ? new Date()
            : body.active === true
              ? null
              : existing.deactivatedAt,
        validationStatus: body.validationStatus ?? existing.validationStatus,
        pollIntervalSeconds:
          body.pollIntervalSeconds ?? existing.pollIntervalSeconds,
      })
      .where(eq(sourceEndpoints.id, endpointId))
      .returning();

    if (body.validationStatus) {
      await db.insert(sourceReviewHistory).values({
        sourceEndpointId: endpointId,
        reviewerUserId: authorization.user.id,
        previousStatus: existing.validationStatus,
        nextStatus: body.validationStatus,
        rationale: body.rationale!,
        evidenceReferences: body.evidenceReferences,
        methodVersion: body.methodVersion,
      });
    }
    await recordAuditEvent(
      request,
      authorization.user.id,
      "source.update",
      "source_endpoint",
      endpointId,
      {
        active: body.active,
        validationStatus: body.validationStatus,
        pollIntervalSeconds: body.pollIntervalSeconds,
      },
    );
    return Response.json({ data: row });
  } catch (error) {
    return handleApiError(error);
  }
}
