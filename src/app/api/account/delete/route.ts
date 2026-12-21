import { db } from "@/server/db";
import { deleteAccount, deleteAccountSchema } from "@/modules/auth/account";
import { checkCurrentPassword } from "@/modules/auth/account-credentials";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import {
  clientAddressHash,
  getSession,
  sessionCookie,
} from "@/modules/auth/session";
import {
  apiError,
  handleApiError,
  readJsonBody,
  validateMutationOrigin,
} from "@/server/api";

/**
 * Anonymizes the signed-in account after CSRF, password, and typed
 * confirmation checks. Audit events, disputes, and editorial assessments are
 * retained per governance; only personal-library rows are deleted.
 */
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
      "delete",
    );
    if (limited) return limited;

    const body = deleteAccountSchema.parse(await readJsonBody(request));
    const current = await checkCurrentPassword(user.id, body.currentPassword);
    if (current === "missing") {
      return apiError(401, "UNAUTHENTICATED", "Authentication is required");
    }
    if (current === "invalid") {
      return apiError(
        400,
        "INVALID_CURRENT_PASSWORD",
        "Current password is invalid",
      );
    }

    const result = await deleteAccount(user.id, {
      ipHash: clientAddressHash(request),
    });
    if (result.kind === "missing") {
      return apiError(401, "UNAUTHENTICATED", "Authentication is required");
    }
    if (result.kind === "last_administrator") {
      return apiError(
        409,
        "LAST_ADMINISTRATOR",
        "The last active administrator cannot delete their account",
      );
    }

    const response = Response.json({
      data: {
        deleted: true,
        revokedSessions: result.revokedSessions,
        deletedLibraryEntries: result.deletedLibraryEntries,
        retained: {
          records: ["audit_events", "disputes", "editorial_assessments"],
          reason:
            "Governance requires preserving audit history, submitted disputes, and editorial assessments after account anonymization.",
        },
      },
    });
    // Every session, including this one, is revoked in the database.
    response.headers.set("set-cookie", sessionCookie("", 0));
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
