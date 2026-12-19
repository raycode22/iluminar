import { z } from "zod";
import { db } from "@/server/db";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { applyStoryCorrection } from "@/modules/stories/formation";

const correctionSchema = z
  .object({
    action: z.enum(["include", "exclude", "merge", "split", "retitle"]),
    rationale: z.string().trim().min(10).max(3000),
    contentItemId: z.string().uuid().optional(),
    targetStoryId: z.string().uuid().optional(),
    newTitle: z.string().trim().min(1).max(300).optional(),
    evidenceReferences: z
      .array(z.record(z.string(), z.unknown()))
      .max(20)
      .default([]),
    matchConfidence: z.number().int().min(0).max(100).optional(),
    methodVersion: z.string().trim().min(1).max(80).default("manual-review-v1"),
  })
  .superRefine((value, context) => {
    if (
      ["include", "exclude", "split"].includes(value.action) &&
      !value.contentItemId
    ) {
      context.addIssue({
        code: "custom",
        path: ["contentItemId"],
        message: `${value.action} requires contentItemId`,
      });
    }
    if (value.action === "merge" && !value.targetStoryId) {
      context.addIssue({
        code: "custom",
        path: ["targetStoryId"],
        message: "merge requires targetStoryId",
      });
    }
    if (value.action === "retitle" && !value.newTitle) {
      context.addIssue({
        code: "custom",
        path: ["newTitle"],
        message: "retitle requires newTitle",
      });
    }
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
    const result = await db.transaction((transaction) =>
      applyStoryCorrection(transaction, {
        storyId,
        action: body.action,
        contentItemId: body.contentItemId,
        targetStoryId: body.targetStoryId,
        newTitle: body.newTitle,
        rationale: body.rationale,
        evidenceReferences: body.evidenceReferences,
        methodVersion: body.methodVersion,
        matchConfidence: body.matchConfidence,
        actorUserId: authorization.user.id,
        actorLabel: `user:${authorization.user.id}`,
      }),
    );
    if (result.kind === "not_found") {
      return apiError(404, "NOT_FOUND", result.message);
    }
    if (result.kind === "invalid") {
      return apiError(400, "INVALID_CORRECTION", result.message);
    }
    await recordAuditEvent(
      request,
      authorization.user.id,
      "story.correction",
      "story_cluster",
      storyId,
      {
        action: body.action,
        methodVersion: body.methodVersion,
        correctionId: result.correctionId,
      },
    );
    return Response.json({ data: result }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
