import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { verifyPasswordOrDummy } from "@/modules/auth/password";
import {
  INVALID_CREDENTIALS_MESSAGE,
  readLoginThrottle,
  recordLoginAttempt,
} from "@/modules/auth/login-throttle";
import { cleanupAuthArtifacts } from "@/modules/auth/retention";
import {
  createSession,
  hashRequestContext,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
} from "@/modules/auth/session";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  validateMutationOrigin,
} from "@/server/api";

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(320)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(1024),
});

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  try {
    const body = loginSchema.parse(await request.json());
    // Opportunistic, bounded cleanup: the in-process marker limits this to one
    // small batch per five minutes, and a failure never blocks login.
    await cleanupAuthArtifacts().catch(() => undefined);
    const ipHash =
      hashRequestContext(request.headers.get("x-forwarded-for")) ?? null;

    const throttle = await readLoginThrottle(db, {
      email: body.email,
      ipHash,
    });
    if (throttle.limited) {
      const response = apiError(
        429,
        "LOGIN_RATE_LIMITED",
        "Too many failed login attempts. Try again later.",
      );
      response.headers.set("retry-after", String(throttle.retryAfterSeconds));
      return response;
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    const activeUser = user?.status === "active" ? user : null;
    // Unknown and inactive accounts still pay the scrypt cost.
    const passwordMatches = await verifyPasswordOrDummy(
      body.password,
      activeUser
        ? { salt: activeUser.passwordSalt, hash: activeUser.passwordHash }
        : null,
    );
    if (!activeUser || !passwordMatches) {
      await recordLoginAttempt(db, {
        email: body.email,
        ipHash,
        succeeded: false,
      });
      return apiError(401, "INVALID_CREDENTIALS", INVALID_CREDENTIALS_MESSAGE);
    }
    await recordLoginAttempt(db, {
      email: body.email,
      ipHash,
      succeeded: true,
    });
    // A new login keeps other sessions: each token is random (no fixation
    // risk) and multi-device sessions are expected. Logout and credential
    // changes revoke explicitly.
    const session = await createSession(activeUser.id, request);
    await recordAuditEvent(
      request,
      activeUser.id,
      "auth.login",
      "user",
      activeUser.id,
      {},
    );
    const response = Response.json({
      data: {
        id: activeUser.id,
        email: activeUser.email,
        displayName: activeUser.displayName,
        role: activeUser.role,
      },
    });
    response.headers.set(
      "set-cookie",
      `${SESSION_COOKIE}=${encodeURIComponent(session.token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
    );
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
