import { z } from "zod";
import { db } from "@/server/db";
import { disputes } from "@/server/db/schema";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const disputeSchema = z.object({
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
  description: z.string().trim().min(10).max(3000),
  evidenceReferences: z
    .array(z.record(z.string(), z.unknown()))
    .max(20)
    .default([]),
});

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.propose");
  if (!authorization.ok) return authorization.response;
  try {
    const body = disputeSchema.parse(await request.json());
    const [row] = await db
      .insert(disputes)
      .values({
        targetType: body.targetType,
        targetId: body.targetId,
        submitterUserId: authorization.user.id,
        description: body.description,
        evidenceReferences: body.evidenceReferences,
      })
      .returning();
    await recordAuditEvent(
      request,
      authorization.user.id,
      "dispute.submit",
      body.targetType,
      body.targetId,
      { disputeId: row.id },
    );
    return Response.json({ data: row }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
