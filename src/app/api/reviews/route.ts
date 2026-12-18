import { z } from "zod";
import { db } from "@/server/db";
import { reviewDecisions } from "@/server/db/schema";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const reviewSchema = z.object({
  targetType: z.enum([
    "entity",
    "source",
    "relationship",
    "article",
    "story",
    "framing",
    "claim",
    "coverage",
  ]),
  targetId: z.string().uuid(),
  decision: z.enum(["approved", "rejected", "needs_revision", "corrected"]),
  rationale: z.string().trim().min(10).max(3000),
  evidenceReferences: z
    .array(z.record(z.string(), z.unknown()))
    .max(20)
    .default([]),
  methodVersion: z.string().trim().min(1).max(80),
});

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;
  try {
    const body = reviewSchema.parse(await request.json());
    const [row] = await db
      .insert(reviewDecisions)
      .values({
        targetType: body.targetType,
        targetId: body.targetId,
        reviewerUserId: authorization.user.id,
        decision: body.decision,
        rationale: body.rationale,
        evidenceReferences: body.evidenceReferences,
        methodVersion: body.methodVersion,
      })
      .returning();
    await recordAuditEvent(
      request,
      authorization.user.id,
      "review.decision",
      body.targetType,
      body.targetId,
      { decision: body.decision, methodVersion: body.methodVersion },
    );
    return Response.json({ data: row }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
