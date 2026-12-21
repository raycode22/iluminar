import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, like, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { GET as getAuditEvents } from "@/app/api/admin/audit/route";
import { POST as provisionUser } from "@/app/api/admin/users/route";
import { GET as getOverview } from "@/app/api/admin/overview/route";
import { PATCH as changeRole } from "@/app/api/admin/users/[userId]/role/route";
import { PATCH as changeStatus } from "@/app/api/admin/users/[userId]/status/route";
import { POST as revokeSessions } from "@/app/api/admin/users/[userId]/revoke-sessions/route";
import {
  GET as listAgentTasks,
  POST as submitAgentTask,
} from "@/app/api/agents/tasks/route";
import {
  GET as getProfile,
  PATCH as updateProfile,
} from "@/app/api/account/profile/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as register } from "@/app/api/auth/register/route";
import { hashPassword } from "@/modules/auth/password";
import type { IluminarRole } from "@/modules/auth/roles";
import {
  createSessionToken,
  getSession,
  hashToken,
  SESSION_COOKIE,
} from "@/modules/auth/session";
import {
  getConfigurationValue,
  setConfigurationValue,
} from "@/modules/configuration/settings";
import {
  auditEvents,
  ingestionRateLimitWindows,
  loginAttempts,
  sessions,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const ALL_ROLES: readonly IluminarRole[] = [
  "administrator",
  "editor",
  "reviewer",
  "analyst",
  "read_only",
];
const NON_ADMIN_ROLES = ALL_ROLES.filter((role) => role !== "administrator");

type SyntheticAccount = {
  id: string;
  email: string;
  password: string;
  role: IluminarRole;
  token: string;
};

async function requireTestDb() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  return testDb;
}

async function createAccount(
  role: IluminarRole,
  options: { status?: string; session?: boolean } = {},
): Promise<SyntheticAccount> {
  const database = await requireTestDb();
  const password = "long-secure-password";
  const credentials = await hashPassword(password);
  const email = `rbac-${role}-${randomUUID()}@example.test`;
  const [user] = await database
    .insert(users)
    .values({
      email,
      displayName: `Synthetic ${role} account`,
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role,
      status: options.status ?? "active",
    })
    .returning({ id: users.id });
  let token = "";
  if (options.session !== false) {
    token = createSessionToken();
    await database.insert(sessions).values({
      tokenHash: hashToken(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
  }
  return { id: user.id, email, password, role, token };
}

async function cleanupAccounts(accounts: SyntheticAccount[]) {
  const database = await requireTestDb();
  const ids = accounts.map((account) => account.id);
  if (ids.length === 0) return;
  await database
    .delete(auditEvents)
    .where(
      or(
        inArray(auditEvents.actorUserId, ids),
        inArray(auditEvents.targetId, ids),
      ),
    );
  await database.delete(loginAttempts).where(
    inArray(
      loginAttempts.email,
      accounts.map((a) => a.email),
    ),
  );
  await database
    .delete(ingestionRateLimitWindows)
    .where(
      or(
        ...ids.map((id) =>
          like(ingestionRateLimitWindows.bucketKey, `%${id}%`),
        ),
      ),
    );
  await database.delete(users).where(inArray(users.id, ids));
}

function headers(token?: string): Record<string, string> {
  return token
    ? { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` }
    : {};
}

function request(
  pathname: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Request {
  return new Request(`http://localhost${pathname}`, {
    method: options.method ?? "GET",
    headers: {
      ...headers(options.token),
      ...(options.body === undefined
        ? {}
        : { "content-type": "application/json" }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

const userParams = (userId: string) => ({
  params: Promise.resolve({ userId }),
});

integrationDescribe("RBAC and account boundaries", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("denies the Control Center to unauthenticated and non-administrator callers", async () => {
    const accounts = await Promise.all(
      NON_ADMIN_ROLES.map((role) => createAccount(role)),
    );
    const target = accounts[0];
    try {
      expect((await getAuditEvents(request("/api/admin/audit"))).status).toBe(
        401,
      );
      for (const account of accounts) {
        const token = account.token;
        expect(
          (await getAuditEvents(request("/api/admin/audit", { token }))).status,
          `${account.role} may not read the audit log`,
        ).toBe(403);
        expect(
          (
            await provisionUser(
              request("/api/admin/users", {
                method: "POST",
                token,
                body: {},
              }),
            )
          ).status,
          `${account.role} may not provision users`,
        ).toBe(403);
        expect(
          (
            await changeRole(
              request(`/api/admin/users/${target.id}/role`, {
                method: "PATCH",
                token,
                body: {
                  role: "administrator",
                  rationale: "Privilege escalation attempt",
                },
              }),
              userParams(target.id),
            )
          ).status,
          `${account.role} may not change roles`,
        ).toBe(403);
        expect(
          (
            await changeStatus(
              request(`/api/admin/users/${target.id}/status`, {
                method: "PATCH",
                token,
                body: {
                  status: "inactive",
                  rationale: "Cross-account deactivation attempt",
                },
              }),
              userParams(target.id),
            )
          ).status,
          `${account.role} may not change account status`,
        ).toBe(403);
        expect(
          (
            await revokeSessions(
              request(`/api/admin/users/${target.id}/revoke-sessions`, {
                method: "POST",
                token,
                body: { rationale: "Cross-account session revocation" },
              }),
              userParams(target.id),
            )
          ).status,
          `${account.role} may not revoke another account's sessions`,
        ).toBe(403);
      }

      // The targeted account was never changed by the rejected attempts.
      const [unchanged] = await (
        await requireTestDb()
      )
        .select({ role: users.role, status: users.status })
        .from(users)
        .where(eq(users.id, target.id));
      expect(unchanged).toEqual({ role: target.role, status: "active" });
      expect(
        await getSession(request("/api/auth/me", { token: target.token })),
      ).not.toBeNull();
    } finally {
      await cleanupAccounts(accounts);
    }
  });

  it("rejects a client-supplied role at registration and login", async () => {
    const database = await requireTestDb();
    const originalPolicy = await getConfigurationValue("registration.policy");
    const email = `rbac-register-${randomUUID()}@example.test`;
    const account = await createAccount("read_only");
    try {
      await setConfigurationValue({
        path: "registration.policy",
        value: "open",
        changeReason: `RBAC boundary test ${randomUUID()}`,
      });
      const registration = await register(
        request("/api/auth/register", {
          method: "POST",
          body: {
            email,
            displayName: "Escalation Attempt",
            password: "reader-password-123",
            role: "administrator",
          },
        }),
      );
      expect(registration.status).toBe(400);
      expect(await registration.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });
      expect(
        await database.select().from(users).where(eq(users.email, email)),
      ).toHaveLength(0);

      const signIn = await login(
        request("/api/auth/login", {
          method: "POST",
          body: {
            email: account.email,
            password: account.password,
            role: "administrator",
          },
        }),
      );
      expect(signIn.status).toBe(200);
      expect(await signIn.json()).toMatchObject({
        data: { id: account.id, role: "read_only" },
      });
      const [stored] = await database
        .select({ role: users.role })
        .from(users)
        .where(eq(users.id, account.id));
      expect(stored?.role).toBe("read_only");
    } finally {
      await database
        .delete(loginAttempts)
        .where(eq(loginAttempts.email, email));
      await cleanupAccounts([account]);
      await setConfigurationValue({
        path: "registration.policy",
        value: originalPolicy,
        changeReason: `Restore registration policy ${randomUUID()}`,
      });
    }
  });

  it("scopes account profile reads and writes to the authenticated user", async () => {
    const database = await requireTestDb();
    const [owner, other] = await Promise.all([
      createAccount("read_only"),
      createAccount("read_only"),
    ]);
    try {
      const read = await getProfile(
        request("/api/account/profile", { token: owner.token }),
      );
      expect(read.status).toBe(200);
      const profile = (await read.json()) as { data: { id: string } };
      expect(profile.data.id).toBe(owner.id);

      // A userId in the body is an unknown field, not an ownership override.
      const hijack = await updateProfile(
        request("/api/account/profile", {
          method: "PATCH",
          token: owner.token,
          body: { displayName: "Hijacked", userId: other.id },
        }),
      );
      expect(hijack.status).toBe(400);
      const [untouched] = await database
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, other.id));
      expect(untouched?.displayName).toBe(`Synthetic read_only account`);

      expect(
        (
          await getProfile(
            request("/api/account/profile", { token: other.token }),
          )
        ).status,
      ).toBe(200);
    } finally {
      await cleanupAccounts([owner, other]);
    }
  });

  it("applies role and status changes to an existing administrator session immediately", async () => {
    const database = await requireTestDb();
    const administrator = await createAccount("administrator");
    try {
      expect(
        (
          await getOverview(
            request("/api/admin/overview", { token: administrator.token }),
          )
        ).status,
      ).toBe(200);

      await database
        .update(users)
        .set({ role: "read_only" })
        .where(eq(users.id, administrator.id));
      expect(
        (
          await getOverview(
            request("/api/admin/overview", { token: administrator.token }),
          )
        ).status,
      ).toBe(403);

      await database
        .update(users)
        .set({ status: "inactive" })
        .where(eq(users.id, administrator.id));
      expect(
        (
          await getOverview(
            request("/api/admin/overview", { token: administrator.token }),
          )
        ).status,
      ).toBe(401);
    } finally {
      await cleanupAccounts([administrator]);
    }
  });

  it("requires a human session for agent tasks and ignores agent identity headers", async () => {
    const agentHeaders = {
      "x-agent-key": "research-agent",
      "x-agent-id": randomUUID(),
    };
    const submit = (token?: string) =>
      new Request("http://localhost/api/agents/tasks", {
        method: "POST",
        headers: {
          ...agentHeaders,
          ...headers(token),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          taskType: "research",
          agentKey: "research-agent",
          input: {},
          correlationId: randomUUID(),
        }),
      });
    expect((await submitAgentTask(submit())).status).toBe(401);
    expect(
      (
        await listAgentTasks(
          new Request("http://localhost/api/agents/tasks", {
            headers: agentHeaders,
          }),
        )
      ).status,
    ).toBe(401);

    const reader = await createAccount("read_only");
    try {
      // A reader session is authenticated but lacks editorial.mutate.
      expect((await submitAgentTask(submit(reader.token))).status).toBe(403);
      expect(
        (
          await listAgentTasks(
            new Request("http://localhost/api/agents/tasks", {
              headers: headers(reader.token),
            }),
          )
        ).status,
      ).toBe(403);
    } finally {
      await cleanupAccounts([reader]);
    }
  });

  it("revokes sessions only for administrators and only the targeted account", async () => {
    const administrator = await createAccount("administrator");
    const editor = await createAccount("editor");
    const target = await createAccount("reviewer");
    try {
      const denied = await revokeSessions(
        request(`/api/admin/users/${target.id}/revoke-sessions`, {
          method: "POST",
          token: editor.token,
          body: { rationale: "Editor attempts cross-account revocation" },
        }),
        userParams(target.id),
      );
      expect(denied.status).toBe(403);
      expect(
        await getSession(request("/api/auth/me", { token: target.token })),
      ).not.toBeNull();

      const allowed = await revokeSessions(
        request(`/api/admin/users/${target.id}/revoke-sessions`, {
          method: "POST",
          token: administrator.token,
          body: { rationale: "Administrator revokes compromised sessions" },
        }),
        userParams(target.id),
      );
      expect(allowed.status).toBe(200);
      expect(
        await getSession(request("/api/auth/me", { token: target.token })),
      ).toBeNull();
      // Other accounts keep their sessions.
      expect(
        await getSession(request("/api/auth/me", { token: editor.token })),
      ).not.toBeNull();
    } finally {
      await cleanupAccounts([administrator, editor, target]);
    }
  });
});
