import { z } from "zod";
import { db } from "@/server/db";
import {
  removeLibraryArticle,
  saveLibraryArticle,
} from "@/modules/auth/personal-library";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import { getSession } from "@/modules/auth/session";
import { apiError, validateMutationOrigin } from "@/server/api";
import { handleLibraryApiError } from "../../_errors";

const paramsSchema = z.object({ contentItemId: z.string().uuid() });

type RouteContext = { params: Promise<{ contentItemId: string }> };

/**
 * Saves one article for the authenticated caller. Idempotent: a duplicate save
 * reports `created: false` and never touches another account's row.
 */
export async function POST(request: Request, context: RouteContext) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const user = await getSession(request);
  if (!user) {
    return apiError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  try {
    const limited = await enforceAccountMutationLimit(
      db,
      `user:${user.id}`,
      "library-articles",
    );
    if (limited) return limited;

    const { contentItemId } = paramsSchema.parse(await context.params);
    const result = await saveLibraryArticle(user.id, contentItemId);
    return Response.json({
      data: { contentItemId, saved: true, created: result.created },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}

/**
 * Removes one article from the authenticated caller's library. Idempotent and
 * scoped by session user: an id owned by another account reports
 * `removed: false` without revealing whether it exists.
 */
export async function DELETE(request: Request, context: RouteContext) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const user = await getSession(request);
  if (!user) {
    return apiError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  try {
    const limited = await enforceAccountMutationLimit(
      db,
      `user:${user.id}`,
      "library-articles",
    );
    if (limited) return limited;

    const { contentItemId } = paramsSchema.parse(await context.params);
    const result = await removeLibraryArticle(user.id, contentItemId);
    return Response.json({
      data: { contentItemId, saved: false, removed: result.removed },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}
