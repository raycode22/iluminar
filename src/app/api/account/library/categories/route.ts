import { db } from "@/server/db";
import {
  followLibraryCategory,
  libraryCategoryBodySchema,
  unfollowLibraryCategory,
} from "@/modules/auth/personal-library";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import { getSession } from "@/modules/auth/session";
import { apiError, readJsonBody, validateMutationOrigin } from "@/server/api";
import { handleLibraryApiError } from "../_errors";

/** Follows one bounded category label for the authenticated caller. */
export async function POST(request: Request) {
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
      "library-categories",
    );
    if (limited) return limited;

    const { category } = libraryCategoryBodySchema.parse(
      await readJsonBody(request),
    );
    const result = await followLibraryCategory(user.id, category);
    return Response.json({
      data: { category, followed: true, created: result.created },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}

/** Unfollows one category label for the authenticated caller (idempotent). */
export async function DELETE(request: Request) {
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
      "library-categories",
    );
    if (limited) return limited;

    const { category } = libraryCategoryBodySchema.parse(
      await readJsonBody(request),
    );
    const result = await unfollowLibraryCategory(user.id, category);
    return Response.json({
      data: { category, followed: false, removed: result.removed },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}
