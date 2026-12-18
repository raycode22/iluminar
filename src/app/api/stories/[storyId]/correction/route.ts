import { z } from "zod";
import { db } from "@/server/db";
import { storyClusterCorrections } from "@/server/db/schema";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const correctionSchema = z.object({
  action: z.enum(["include", "exclude", "merge", "split", "retitle"]),
  rationale: z.string().trim().min(10).max(3000),
  contentItemId: z.string().uuid().optional(),
  evidenceReferences: z
    .array(z.record(z.string(), z.unknown()))
    .max(20)
    .default([]),
  matchConfidence: z.number().int().min(0).max(100).optional(),
  methodVersion: z.string().trim().min(1).max(80).default("manual-review-v1"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ storyId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;
  try {
    const { storyId } = z
      .object({ storyId: z.string().uuid() })
      .parse(await context.params);
    const body = correctionSchema.parse(await request.json());
    const [row] = await db
      .insert(storyClusterCorrections)
      .values({
        storyClusterId: storyId,
        contentItemId: body.contentItemId,
        action: body.action,
        rationale: body.rationale,
        evidenceReferences: body.evidenceReferences,
        methodVersion: body.methodVersion,
        matchConfidence: body.matchConfidence,
      })
      .returning();
    await recordAuditEvent(
      request,
      authorization.user.id,
      "story.correction",
      "story_cluster",
      storyId,
      { action: body.action, methodVersion: body.methodVersion },
    );
    return Response.json({ data: row }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
