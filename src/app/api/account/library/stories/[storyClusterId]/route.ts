import { z } from "zod";
import { db } from "@/server/db";
import {
  removeLibraryStory,
  saveLibraryStory,
} from "@/modules/auth/personal-library";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import { getSession } from "@/modules/auth/session";
import { apiError, validateMutationOrigin } from "@/server/api";
import { handleLibraryApiError } from "../../_errors";

const paramsSchema = z.object({ storyClusterId: z.string().uuid() });

type RouteContext = { params: Promise<{ storyClusterId: string }> };

/** Saves one story cluster for the authenticated caller (idempotent). */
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
      "library-stories",
    );
    if (limited) return limited;

    const { storyClusterId } = paramsSchema.parse(await context.params);
    const result = await saveLibraryStory(user.id, storyClusterId);
    return Response.json({
      data: { storyClusterId, saved: true, created: result.created },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}

/**
 * Removes one story from the authenticated caller's library. Scoped by session
 * user, so another account's saved story is reported as `removed: false`.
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
      "library-stories",
    );
    if (limited) return limited;

    const { storyClusterId } = paramsSchema.parse(await context.params);
    const result = await removeLibraryStory(user.id, storyClusterId);
    return Response.json({
      data: { storyClusterId, saved: false, removed: result.removed },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}
