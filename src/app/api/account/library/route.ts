import { db } from "@/server/db";
import { getPersonalLibrary } from "@/modules/auth/personal-library";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import { getSession } from "@/modules/auth/session";
import { apiError } from "@/server/api";
import { handleLibraryApiError } from "./_errors";

/**
 * Returns only the authenticated caller's saved articles, saved stories,
 * followed categories, followed publishers, and counts.
 */
export async function GET(request: Request) {
  const user = await getSession(request);
  if (!user) {
    return apiError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  try {
    const limited = await enforceAccountMutationLimit(
      db,
      `user:${user.id}`,
      "library-read",
    );
    if (limited) return limited;

    const library = await getPersonalLibrary(user.id);
    return Response.json(library);
  } catch (error) {
    return handleLibraryApiError(error);
  }
}
