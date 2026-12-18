import { createHash, randomBytes } from "node:crypto";
import { eq, gt, and, isNull } from "drizzle-orm";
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

export function createSessionToken(): string {
  return randomBytes(32).toString("base64url");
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
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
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
    ipHash: hashRequestContext(request.headers.get("x-forwarded-for")),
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
  const token = getSessionToken(request);
  if (!token) return null;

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
