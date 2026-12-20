import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, count, eq, inArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  configurationEntries,
  configurationHistory,
  sessions,
  users,
} from "@/server/db/schema";
import {
  getRegistrationPolicy,
  getUserAdministrationDetail,
  listUsersForAdministration,
  revokeAllSessionsForUser,
  setRegistrationPolicy,
  setUserRole,
  setUserStatus,
} from "@/modules/users/administration";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function createUser(
  options: {
    role?: "administrator" | "editor" | "reviewer" | "analyst" | "read_only";
    status?: string;
  } = {},
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [user] = await testDb
    .insert(users)
    .values({
      email: `user-admin-${suffix}@example.test`,
      displayName: `User Admin Test ${suffix}`,
      passwordHash: `hash-secret-${suffix}`,
      passwordSalt: `salt-secret-${suffix}`,
      role: options.role ?? "read_only",
      status: options.status ?? "active",
    })
    .returning();
  return user;
}

async function createSession(
  userId: string,
  options: { revoked?: boolean } = {},
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [session] = await testDb
    .insert(sessions)
    .values({
      tokenHash:
        randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, ""),
      userId,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      revokedAt: options.revoked ? new Date() : null,
    })
    .returning();
  return session;
}

async function cleanup(userIds: string[]) {
  if (!testDb || userIds.length === 0) return;
  await testDb
    .delete(auditEvents)
    .where(
      or(
        inArray(auditEvents.actorUserId, userIds),
        inArray(auditEvents.targetId, userIds),
      ),
    );
  await testDb.delete(users).where(inArray(users.id, userIds));
}

async function activeAdministratorCount() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [{ value }] = await testDb
    .select({ value: count() })
    .from(users)
    .where(and(eq(users.role, "administrator"), eq(users.status, "active")));
  return Number(value);
}

integrationDescribe("user administration", () => {
  it("lists users with an explicit projection and session summary", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const user = await createUser({ role: "analyst" });
    await createSession(user.id);
    await createSession(user.id, { revoked: true });
    try {
      const list = await listUsersForAdministration({
        search: user.email,
        page: 1,
        pageSize: 10,
      });
      expect(list.total).toBe(1);
      expect(list.rows[0]).toMatchObject({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: "analyst",
        status: "active",
        sessionSummary: { activeSessions: 1 },
      });
      expect(list.rows[0]?.sessionSummary.latestSessionAt).toBeInstanceOf(Date);
      const serialized = JSON.stringify(list);
      expect(serialized).not.toContain("hash-secret");
      expect(serialized).not.toContain("salt-secret");
      expect(serialized).not.toContain("tokenHash");
    } finally {
      await cleanup([user.id]);
    }
  });

  it("returns detail with session count, audit events, and role history", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const actor = await createUser({ role: "administrator" });
    const target = await createUser({ role: "editor" });
    await createSession(target.id);
    try {
      await setUserRole({
        userId: target.id,
        role: "reviewer",
        actorUserId: actor.id,
        rationale: "Promoting a reviewer after editorial calibration.",
      });
      const detail = await getUserAdministrationDetail(target.id);
      expect(detail.profile).toMatchObject({
        id: target.id,
        role: "reviewer",
        status: "active",
      });
      expect(detail.activeSessionCount).toBe(1);
      expect(detail.recentAuditEvents[0]).toMatchObject({
        action: "user.role_changed",
        actorUserId: actor.id,
      });
      expect(detail.roleHistory[0]).toMatchObject({
        previousRole: "editor",
        newRole: "reviewer",
        rationale: "Promoting a reviewer after editorial calibration.",
      });
      const serialized = JSON.stringify(detail);
      expect(serialized).not.toContain("hash-secret");
      expect(serialized).not.toContain("salt-secret");
    } finally {
      await cleanup([actor.id, target.id]);
    }
  });

  it("refuses to demote or deactivate the last active administrator", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    // Other files in the shared test database may leave administrators behind.
    // Park them for the duration of this scenario and restore them after.
    const parked = await testDb
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "administrator"), eq(users.status, "active")));
    if (parked.length > 0) {
      await testDb
        .update(users)
        .set({ status: "deactivated" })
        .where(
          inArray(
            users.id,
            parked.map((row) => row.id),
          ),
        );
    }
    expect(await activeAdministratorCount()).toBe(0);
    const administrator = await createUser({ role: "administrator" });
    const actor = administrator;
    try {
      await expect(
        setUserRole({
          userId: administrator.id,
          role: "editor",
          actorUserId: actor.id,
          rationale: "Attempting to demote the only administrator.",
        }),
      ).rejects.toThrow(/last active administrator/i);
      await expect(
        setUserStatus({
          userId: administrator.id,
          status: "deactivated",
          actorUserId: actor.id,
          rationale: "Attempting to deactivate the only administrator.",
        }),
      ).rejects.toThrow(/last active administrator/i);
      const [stored] = await testDb
        .select()
        .from(users)
        .where(eq(users.id, administrator.id));
      expect(stored).toMatchObject({
        role: "administrator",
        status: "active",
      });
    } finally {
      await cleanup([administrator.id]);
      if (parked.length > 0) {
        await testDb
          .update(users)
          .set({ status: "active" })
          .where(
            inArray(
              users.id,
              parked.map((row) => row.id),
            ),
          );
      }
    }
  });

  it("audits role changes including self-changes with a rationale", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createUser({ role: "administrator" });
    const secondAdministrator = await createUser({ role: "administrator" });
    try {
      const result = await setUserRole({
        userId: administrator.id,
        role: "editor",
        actorUserId: administrator.id,
        rationale: "Stepping down with another administrator on duty.",
      });
      expect(result).toMatchObject({
        previousRole: "administrator",
        role: "editor",
        changed: true,
      });
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, administrator.id),
            eq(auditEvents.action, "user.role_changed"),
          ),
        );
      expect(audit?.metadata).toMatchObject({
        previousRole: "administrator",
        newRole: "editor",
        selfChange: true,
        rationale: "Stepping down with another administrator on duty.",
      });
      await expect(
        setUserRole({
          userId: administrator.id,
          role: "reviewer",
          actorUserId: administrator.id,
          rationale: "short",
        }),
      ).rejects.toThrow();
    } finally {
      await cleanup([administrator.id, secondAdministrator.id]);
    }
  });

  it("deactivation revokes live sessions in the same transaction", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const actor = await createUser({ role: "administrator" });
    const target = await createUser({ role: "editor" });
    const first = await createSession(target.id);
    const second = await createSession(target.id);
    const alreadyRevoked = await createSession(target.id, { revoked: true });
    try {
      const result = await setUserStatus({
        userId: target.id,
        status: "deactivated",
        actorUserId: actor.id,
        rationale: "Deactivating an account after an access review.",
      });
      expect(result).toMatchObject({
        previousStatus: "active",
        status: "deactivated",
        revokedSessions: 2,
      });
      const stored = await testDb
        .select()
        .from(sessions)
        .where(inArray(sessions.id, [first.id, second.id]));
      expect(stored.every((session) => session.revokedAt !== null)).toBe(true);
      const [untouched] = await testDb
        .select()
        .from(sessions)
        .where(eq(sessions.id, alreadyRevoked.id));
      expect(untouched?.revokedAt).toEqual(alreadyRevoked.revokedAt);
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, target.id),
            eq(auditEvents.action, "user.status_changed"),
          ),
        );
      expect(audit?.metadata).toMatchObject({
        previousStatus: "active",
        newStatus: "deactivated",
        revokedSessions: 2,
      });
    } finally {
      await cleanup([actor.id, target.id]);
    }
  });

  it("revokes all sessions explicitly and audits the count", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const actor = await createUser({ role: "administrator" });
    const target = await createUser({ role: "reviewer" });
    await createSession(target.id);
    await createSession(target.id);
    try {
      const result = await revokeAllSessionsForUser({
        userId: target.id,
        actorUserId: actor.id,
        rationale: "Revoking sessions after a lost device report.",
      });
      expect(result).toEqual({ userId: target.id, revoked: 2 });
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, target.id),
            eq(auditEvents.action, "user.sessions_revoked"),
          ),
        );
      expect(audit?.metadata).toMatchObject({ revoked: 2 });
    } finally {
      await cleanup([actor.id, target.id]);
    }
  });

  it("validates and persists the registration policy", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const actor = await createUser({ role: "administrator" });
    const entryIds: string[] = [];
    try {
      const change = await setRegistrationPolicy({
        policy: "closed",
        actorUserId: actor.id,
        rationale: "Closing registration during the pilot.",
      });
      entryIds.push(change.entry.id);
      expect(await getRegistrationPolicy()).toBe("closed");
      await expect(
        setRegistrationPolicy({
          policy: "everyone" as never,
          actorUserId: actor.id,
          rationale: "Invalid policy must not be stored.",
        }),
      ).rejects.toThrow();
      expect(await getRegistrationPolicy()).toBe("closed");
      await expect(
        setRegistrationPolicy({
          policy: "open",
          actorUserId: actor.id,
          rationale: "short",
        }),
      ).rejects.toThrow();
      expect(await getRegistrationPolicy()).toBe("closed");
    } finally {
      for (const entryId of entryIds) {
        await testDb
          .delete(auditEvents)
          .where(eq(auditEvents.targetId, entryId));
        await testDb
          .delete(configurationHistory)
          .where(eq(configurationHistory.entryId, entryId));
        await testDb
          .delete(configurationEntries)
          .where(eq(configurationEntries.id, entryId));
      }
      await cleanup([actor.id]);
    }
  });
});

afterAll(async () => {
  await client?.end();
});
