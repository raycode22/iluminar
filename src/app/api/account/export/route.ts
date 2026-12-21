import { db } from "@/server/db";
import { exportAccountData } from "@/modules/auth/account";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import { getSession } from "@/modules/auth/session";
import { apiError, handleApiError } from "@/server/api";

/**
 * Downloads the caller's own account data as a JSON attachment. Only the
 * session user id scopes every query; no request field can select another
 * account. Credentials and token hashes are never projected.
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
      "export",
    );
    if (limited) return limited;

    const exported = await exportAccountData(user.id);
    if (!exported) {
      return apiError(401, "UNAUTHENTICATED", "Authentication is required");
    }
    const filename = `iluminar-account-export-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    return new Response(JSON.stringify(exported), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
