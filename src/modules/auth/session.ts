import { createHash, randomBytes } from "node:crypto";
import { eq, gt, and, isNull, ne } from "drizzle-orm";
import { db } from "@/server/db";
import { sessions, users } from "@/server/db/schema";
import type { IluminarRole } from "@/modules/auth/roles";

export const SESSION_COOKIE = "iluminar_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 8;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashRequestContext(value: string | null): string | undefined {
  if (!value) return undefined;
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Best-effort client address. The right-most `X-Forwarded-For` entry is the
 * address appended by the nearest proxy; earlier entries are client-supplied
 * and would let a caller rotate its throttle bucket by changing a prefix.
 * Without a trusted proxy the whole header is still caller-controlled, so the
 * value is only used for throttling and hashed audit context - never for
 * authorization.
 */
export function requestClientAddress(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const nearest = entries.at(-1);
    if (nearest) return nearest;
  }
  return request.headers.get("x-real-ip")?.trim() || null;
}

export function clientAddressHash(request: Request): string | undefined {
  return hashRequestContext(requestClientAddress(request));
}

export function createSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Single source of session-cookie attributes so login and logout cannot drift.
 * `Secure` is only valid when the app is actually served over HTTPS.
 */
export function sessionCookie(token: string, maxAgeSeconds: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

function isValidSessionToken(
  token: string | null | undefined,
): token is string {
  return Boolean(token && /^[A-Za-z0-9_-]{43}$/.test(token));
}

function getSessionToken(request: Request): string | null {
  const cookie = request.headers.get("cookie");
  const match = cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!match) return null;

  try {
    const token = decodeURIComponent(match.slice(match.indexOf("=") + 1));
    return isValidSessionToken(token) ? token : null;
  } catch {
    return null;
  }
}

export async function createSession(
  userId: string,
  request: Request,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt,
    ipHash: clientAddressHash(request),
    userAgentHash: hashRequestContext(request.headers.get("user-agent")),
  });
  return { token, expiresAt };
}

export type AuthenticatedUser = {
  id: string;
  email: string;
  displayName: string;
  role: IluminarRole;
};

export async function getSession(
  request: Request,
): Promise<AuthenticatedUser | null> {
  return getSessionByToken(getSessionToken(request));
}

/**
 * Shared session lookup for callers that already hold a cookie value
 * (for example server components reading `next/headers`). Hashing and
 * expiry/revocation checks live only here.
 */
export async function getSessionByToken(
  token: string | null | undefined,
): Promise<AuthenticatedUser | null> {
  if (!isValidSessionToken(token)) return null;

  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      status: users.status,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        gt(sessions.expiresAt, new Date()),
        isNull(sessions.revokedAt),
      ),
    )
    .limit(1);

  if (!row || row.status !== "active") return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
  };
}

export async function revokeSession(request: Request): Promise<void> {
  const token = getSessionToken(request);
  if (!token) return;
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.tokenHash, hashToken(token)));
}

export type RevokeUserSessionsOptions = {
  now?: Date;
  /** Reuse a caller's transaction so credential changes and revocation commit together. */
  database?: Pick<typeof db, "update">;
};

export type RevokeUserSessionsResult = {
  revoked: number;
};

/**
 * Invalidates every not-yet-revoked session for one user. Rows are retained
 * with `revokedAt` set so `getSession` rejects their cookies and the history
 * stays auditable. Idempotent: a second call revokes nothing.
 */
export async function revokeUserSessions(
  userId: string,
  options: RevokeUserSessionsOptions = {},
): Promise<RevokeUserSessionsResult> {
  const revoked = await (options.database ?? db)
    .update(sessions)
    .set({ revokedAt: options.now ?? new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return { revoked: revoked.length };
}

/**
 * Revokes every active session for a user except the one that made the
 * request, so a password change keeps the current device signed in while
 * invalidating other devices.
 */
export async function revokeOtherUserSessions(
  request: Request,
  userId: string,
  options: RevokeUserSessionsOptions = {},
): Promise<RevokeUserSessionsResult> {
  const token = getSessionToken(request);
  const currentTokenHash = token ? hashToken(token) : null;
  const revoked = await (options.database ?? db)
    .update(sessions)
    .set({ revokedAt: options.now ?? new Date() })
    .where(
      and(
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        currentTokenHash ? ne(sessions.tokenHash, currentTokenHash) : undefined,
      ),
    )
    .returning({ id: sessions.id });
  return { revoked: revoked.length };
}
