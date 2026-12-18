import { z } from "zod";
import { eq, gte, count, and } from "drizzle-orm";
import { db } from "@/server/db";
import { loginAttempts, users } from "@/server/db/schema";
import { verifyPassword } from "@/modules/auth/password";
import {
  createSession,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
} from "@/modules/auth/session";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  validateMutationOrigin,
} from "@/server/api";
import { hashRequestContext } from "@/modules/auth/session";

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
    const windowStart = new Date(Date.now() - 15 * 60 * 1000);
    const [{ value: recentFailures }] = await db
      .select({ value: count() })
      .from(loginAttempts)
      .where(
        and(
          eq(loginAttempts.email, body.email),
          gte(loginAttempts.attemptedAt, windowStart),
          eq(loginAttempts.succeeded, false),
        ),
      );
    if (recentFailures >= 10) {
      return apiError(
        429,
        "LOGIN_RATE_LIMITED",
        "Too many failed login attempts",
      );
    }
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (
      !user ||
      user.status !== "active" ||
      !(await verifyPassword(
        body.password,
        user.passwordSalt,
        user.passwordHash,
      ))
    ) {
      await db.insert(loginAttempts).values({
        email: body.email,
        ipHash: hashRequestContext(request.headers.get("x-forwarded-for")),
        succeeded: false,
      });
      return apiError(
        401,
        "INVALID_CREDENTIALS",
        "Email or password is invalid",
      );
    }
    await db.insert(loginAttempts).values({
      email: body.email,
      ipHash: hashRequestContext(request.headers.get("x-forwarded-for")),
      succeeded: true,
    });
    const session = await createSession(user.id, request);
    await recordAuditEvent(request, user.id, "auth.login", "user", user.id, {});
    const response = Response.json({
      data: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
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
