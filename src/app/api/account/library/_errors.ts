import { PersonalLibraryUnavailableError } from "@/modules/auth/personal-library";
import { apiError, handleApiError } from "@/server/api";

/**
 * Shared error mapping for the personal-library routes. Storage that Core's
 * migration has not created yet is reported as unavailable, not as a 500.
 */
export function handleLibraryApiError(error: unknown) {
  if (error instanceof PersonalLibraryUnavailableError) {
    return apiError(503, "LIBRARY_UNAVAILABLE", error.message);
  }
  return handleApiError(error);
}
