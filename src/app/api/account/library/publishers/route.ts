import { db } from "@/server/db";
import {
  followLibraryPublisher,
  libraryPublisherBodySchema,
  unfollowLibraryPublisher,
} from "@/modules/auth/personal-library";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import { getSession } from "@/modules/auth/session";
import { apiError, readJsonBody, validateMutationOrigin } from "@/server/api";
import { handleLibraryApiError } from "../_errors";

/** Follows one bounded publisher name for the authenticated caller. */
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
      "library-publishers",
    );
    if (limited) return limited;

    const { publisherName } = libraryPublisherBodySchema.parse(
      await readJsonBody(request),
    );
    const result = await followLibraryPublisher(user.id, publisherName);
    return Response.json({
      data: { publisherName, followed: true, created: result.created },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}

/** Unfollows one publisher name for the authenticated caller (idempotent). */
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
      "library-publishers",
    );
    if (limited) return limited;

    const { publisherName } = libraryPublisherBodySchema.parse(
      await readJsonBody(request),
    );
    const result = await unfollowLibraryPublisher(user.id, publisherName);
    return Response.json({
      data: { publisherName, followed: false, removed: result.removed },
    });
  } catch (error) {
    return handleLibraryApiError(error);
  }
}
