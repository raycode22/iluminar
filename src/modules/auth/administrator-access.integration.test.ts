import { randomBytes, randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it, vi } from "vitest";
import { GET as getOverview } from "@/app/api/admin/overview/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as getCurrentUser } from "@/app/api/auth/me/route";
import {
  decideAdministratorPageAccess,
  requireAdministratorPage,
} from "@/modules/auth/page-access";
import { hashPassword } from "@/modules/auth/password";
import type { IluminarRole } from "@/modules/auth/roles";
import { getSession, hashToken, SESSION_COOKIE } from "@/modules/auth/session";
import {
  auditEvents,
  loginAttempts,
  sessions,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

// `requireAdministratorPage` reads the cookie store and calls `redirect()`;
// both Next.js request APIs are replaced so the real session lookup still runs.
const pageCookie = vi.hoisted(() => ({
  value: undefined as string | undefined,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (pageCookie.value ? { value: pageCookie.value } : undefined),
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (destination: string) => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  },
}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

function requireTestDb() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  return testDb;
}

type SyntheticAccount = {
  id: string;
  email: string;
  password: string;
  role: IluminarRole;
};

/**
 * Mirrors the administrator bootstrap path: a runtime-generated password is
 * hashed with the application's scrypt helper and inserted into `users`.
 * Credentials never appear in source.
 */
async function provisionAccount(role: IluminarRole): Promise<SyntheticAccount> {
  const database = requireTestDb();
  const password = randomBytes(24).toString("base64url");
  const credentials = await hashPassword(password);
  const email = `administrator-access-${randomUUID()}@example.test`;
  const [user] = await database
    .insert(users)
    .values({
      email,
      displayName: `Synthetic ${role} account`,
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role,
    })
    .returning({ id: users.id });
  return { id: user.id, email, password, role };
}

type SignInResult = {
  response: Response;
  cookie: string;
  token: string;
  setCookie: string;
};

async function signIn(account: SyntheticAccount): Promise<SignInResult> {
  const response = await login(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: account.email,
        password: account.password,
      }),
    }),
  );
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) throw new Error("Login did not return a session cookie");
  const cookie = setCookie.split(";")[0] ?? "";
  const token = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1));
  return { response, cookie, token, setCookie };
}

function requestWithCookie(pathname: string, cookie?: string): Request {
  return new Request(`http://localhost${pathname}`, {
    headers: cookie ? { cookie } : {},
  });
}

function mutationRequest(pathname: string, cookie?: string): Request {
  return new Request(`http://localhost${pathname}`, {
    method: "POST",
    headers: cookie ? { cookie } : {},
  });
}

async function cleanupAccounts(userIds: string[], emails: string[]) {
  const database = requireTestDb();
  if (userIds.length === 0) return;
  // Audit rows reference the user without cascade; remove them first.
  await database
    .delete(auditEvents)
    .where(
      or(
        inArray(auditEvents.actorUserId, userIds),
        inArray(auditEvents.targetId, userIds),
      ),
    );
  await database
    .delete(loginAttempts)
    .where(inArray(loginAttempts.email, emails));
  await database.delete(users).where(inArray(users.id, userIds));
}

integrationDescribe("administrator access (Priority 1)", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("signs in a provisioned administrator and authenticates the session cookie", async () => {
    const administrator = await provisionAccount("administrator");
    try {
      const signInResult = await signIn(administrator);
      expect(signInResult.response.status).toBe(200);
      expect(await signInResult.response.json()).toMatchObject({
        data: {
          id: administrator.id,
          email: administrator.email,
          role: "administrator",
        },
      });
      expect(signInResult.setCookie).toContain("HttpOnly");
      expect(signInResult.setCookie).toContain("SameSite=Strict");
      expect(signInResult.setCookie).toContain("Path=/");

      expect(
        await getSession(
          requestWithCookie("/api/auth/me", signInResult.cookie),
        ),
      ).toMatchObject({ id: administrator.id, role: "administrator" });

      const me = await getCurrentUser(
        requestWithCookie("/api/auth/me", signInResult.cookie),
      );
      expect(me.status).toBe(200);
      expect(await me.json()).toMatchObject({
        data: { id: administrator.id },
      });

      // The raw token is never stored; only its SHA-256 hash is.
      const database = requireTestDb();
      const [stored] = await database
        .select({ tokenHash: sessions.tokenHash })
        .from(sessions)
        .where(eq(sessions.userId, administrator.id));
      expect(stored?.tokenHash).toBe(hashToken(signInResult.token));
      expect(stored?.tokenHash).not.toBe(signInResult.token);

      const rejected = await login(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: administrator.email,
            password: `${administrator.password}-wrong`,
          }),
        }),
      );
      expect(rejected.status).toBe(401);
      expect(await rejected.json()).toMatchObject({
        error: { code: "INVALID_CREDENTIALS" },
      });
    } finally {
      await cleanupAccounts([administrator.id], [administrator.email]);
    }
  });

  it("allows administrator page access and denies read_only users", async () => {
    const administrator = await provisionAccount("administrator");
    const readOnly = await provisionAccount("read_only");
    try {
      const administratorSignIn = await signIn(administrator);
      const readOnlySignIn = await signIn(readOnly);
      const administratorUser = await getSession(
        requestWithCookie("/admin", administratorSignIn.cookie),
      );
      const readOnlyUser = await getSession(
        requestWithCookie("/admin", readOnlySignIn.cookie),
      );
      if (!administratorUser || !readOnlyUser) {
        throw new Error("Expected both synthetic sessions to resolve");
      }

      expect(
        decideAdministratorPageAccess(administratorUser, "/admin/audit"),
      ).toEqual({ kind: "allow", user: administratorUser });
      expect(
        decideAdministratorPageAccess(readOnlyUser, "/admin/audit"),
      ).toEqual({ kind: "redirect", destination: "/" });
      expect(decideAdministratorPageAccess(null, "/admin/audit")).toEqual({
        kind: "redirect",
        destination: `/login?next=${encodeURIComponent("/admin/audit")}`,
      });

      pageCookie.value = administratorSignIn.token;
      await expect(
        requireAdministratorPage({ nextPath: "/admin/audit" }),
      ).resolves.toMatchObject({
        id: administrator.id,
        role: "administrator",
      });

      pageCookie.value = readOnlySignIn.token;
      await expect(
        requireAdministratorPage({ nextPath: "/admin/audit" }),
      ).rejects.toThrow("NEXT_REDIRECT:/");

      pageCookie.value = undefined;
      await expect(
        requireAdministratorPage({ nextPath: "/admin/audit" }),
      ).rejects.toThrow(
        `NEXT_REDIRECT:/login?next=${encodeURIComponent("/admin/audit")}`,
      );
    } finally {
      await cleanupAccounts(
        [administrator.id, readOnly.id],
        [administrator.email, readOnly.email],
      );
    }
  });

  it("serves the administrator overview API to administrators and 403 to read_only", async () => {
    const administrator = await provisionAccount("administrator");
    const readOnly = await provisionAccount("read_only");
    try {
      const administratorSignIn = await signIn(administrator);
      const readOnlySignIn = await signIn(readOnly);

      const unauthenticated = await getOverview(
        requestWithCookie("/api/admin/overview"),
      );
      expect(unauthenticated.status).toBe(401);

      const allowed = await getOverview(
        requestWithCookie("/api/admin/overview", administratorSignIn.cookie),
      );
      expect(allowed.status).toBe(200);
      const body = (await allowed.json()) as {
        data: {
          users: { total: number; byRole: Record<string, number> };
          sessions: { active: number };
        };
      };
      expect(body.data.users.total).toBeGreaterThanOrEqual(1);
      expect(body.data.users.byRole.administrator).toBeGreaterThanOrEqual(1);
      expect(body.data.sessions.active).toBeGreaterThanOrEqual(1);

      const forbidden = await getOverview(
        requestWithCookie("/api/admin/overview", readOnlySignIn.cookie),
      );
      expect(forbidden.status).toBe(403);
      expect(await forbidden.json()).toMatchObject({
        error: { code: "FORBIDDEN" },
      });
    } finally {
      await cleanupAccounts(
        [administrator.id, readOnly.id],
        [administrator.email, readOnly.email],
      );
    }
  });

  it("logs out only the presented session and audits the logout", async () => {
    const administrator = await provisionAccount("administrator");
    const readOnly = await provisionAccount("read_only");
    try {
      const firstSession = await signIn(administrator);
      const secondSession = await signIn(administrator);
      const otherUserSession = await signIn(readOnly);
      expect(firstSession.token).not.toBe(secondSession.token);

      const response = await logout(
        mutationRequest("/api/auth/logout", firstSession.cookie),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { loggedOut: true } });
      expect(response.headers.get("set-cookie")).toContain(
        `${SESSION_COOKIE}=;`,
      );
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");

      expect(
        await getSession(
          requestWithCookie("/api/auth/me", firstSession.cookie),
        ),
      ).toBeNull();
      expect(
        await getSession(
          requestWithCookie("/api/auth/me", secondSession.cookie),
        ),
      ).toMatchObject({ id: administrator.id });
      expect(
        await getSession(
          requestWithCookie("/api/auth/me", otherUserSession.cookie),
        ),
      ).toMatchObject({ id: readOnly.id });

      // Revocation is a timestamp, not a delete, so history stays auditable.
      const database = requireTestDb();
      const [revoked] = await database
        .select({ revokedAt: sessions.revokedAt })
        .from(sessions)
        .where(eq(sessions.tokenHash, hashToken(firstSession.token)));
      expect(revoked?.revokedAt).toBeInstanceOf(Date);

      const logoutEvents = await database
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.actorUserId, administrator.id));
      expect(
        logoutEvents.filter((event) => event.action === "auth.logout"),
      ).toHaveLength(1);
    } finally {
      await cleanupAccounts(
        [administrator.id, readOnly.id],
        [administrator.email, readOnly.email],
      );
    }
  });
});
