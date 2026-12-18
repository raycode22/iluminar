import {
  handleApiError,
  recordAuditEvent,
  validateMutationOrigin,
} from "@/server/api";
import {
  getSession,
  revokeSession,
  SESSION_COOKIE,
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
    response.headers.set(
      "set-cookie",
      `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
    );
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
