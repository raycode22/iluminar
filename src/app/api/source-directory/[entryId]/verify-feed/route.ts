import { eq } from "drizzle-orm";
import { z } from "zod";
import { verifySourceFeed } from "@/modules/source-directory/verify-feed";
import { hashRequestContext } from "@/modules/auth/session";
import {
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { db } from "@/server/db";
import { sourceDirectoryEntries } from "@/server/db/schema";

export async function POST(
  request: Request,
  context: { params: Promise<{ entryId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "ingestion.run");
  if (!authorization.ok) return authorization.response;

  try {
    const { entryId } = z
      .object({ entryId: z.string().uuid() })
      .parse(await context.params);
    const [entry] = await db
      .select({
        id: sourceDirectoryEntries.id,
        endpointId: sourceDirectoryEntries.endpointId,
      })
      .from(sourceDirectoryEntries)
      .where(eq(sourceDirectoryEntries.id, entryId))
      .limit(1);
    if (!entry) {
      return Response.json(
        {
          error: {
            code: "NOT_FOUND",
            message: "Source directory entry not found",
          },
        },
        { status: 404 },
      );
    }
    if (!entry.endpointId) {
      return Response.json(
        {
          error: {
            code: "FEED_NOT_REGISTERED",
            message: "This source has no registered candidate feed",
          },
        },
        { status: 409 },
      );
    }
    const result = await verifySourceFeed(entry.endpointId, {
      userId: authorization.user.id,
      ipHash:
        hashRequestContext(request.headers.get("x-forwarded-for")) ?? null,
    });
    if (result.kind === "not_found") {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "Source endpoint not found" } },
        { status: 404 },
      );
    }
    if (result.kind === "not_a_feed") {
      return Response.json(
        { error: { code: "NOT_A_FEED", message: "Endpoint is not a feed" } },
        { status: 409 },
      );
    }
    if (result.kind === "rate_limited") {
      return Response.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "The source feed verification limit has been reached",
          },
        },
        { status: 429 },
      );
    }
    return Response.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
