import {
  handleApiError,
  recordAuditEvent,
  validateMutationOrigin,
} from "@/server/api";
import {
  getSession,
  revokeSession,
  sessionCookie,
} from "@/modules/auth/session";

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  try {
    const user = await getSession(request);
    await revokeSession(request);
    if (user) {
      await recordAuditEvent(
        request,
        user.id,
        "auth.logout",
        "user",
        user.id,
        {},
      );
    }
    const response = Response.json({ data: { loggedOut: true } });
    response.headers.set("set-cookie", sessionCookie("", 0));
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
