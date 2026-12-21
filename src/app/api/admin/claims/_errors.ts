import { apiError, handleApiError } from "@/server/api";

/**
 * Maps the domain errors raised by the claims modules to HTTP responses.
 * Anything unrecognized stays a server error so a real failure is not
 * disguised as a client mistake.
 */
export function mapClaimServiceError(error: unknown) {
  if (error instanceof Error) {
    switch (error.message) {
      case "Claim was not found":
        return apiError(404, "CLAIM_NOT_FOUND", "The claim does not exist");
      case "Methodology version was not found":
        return apiError(
          422,
          "METHODOLOGY_NOT_FOUND",
          "The methodology version does not exist",
        );
      case "One or more evidence records do not exist":
      case "Evidence item was not found":
        return apiError(
          422,
          "EVIDENCE_NOT_FOUND",
          "One or more evidence records do not exist",
        );
      case "This evidence item is already linked to the claim":
        return apiError(
          409,
          "EVIDENCE_ALREADY_LINKED",
          "This evidence item is already linked to the claim",
        );
    }
  }
  return handleApiError(error);
}
