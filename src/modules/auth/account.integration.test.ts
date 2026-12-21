import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { POST as register } from "@/app/api/auth/register/route";
import {
  GET as getProfile,
  PATCH as updateProfile,
} from "@/app/api/account/profile/route";
import { POST as changePassword } from "@/app/api/account/password/route";
import { POST as submitFeedback } from "@/app/api/account/feedback/route";
import { GET as exportAccount } from "@/app/api/account/export/route";
import { POST as deleteAccount } from "@/app/api/account/delete/route";
import { POST as login } from "@/app/api/auth/login/route";
import { hashPassword, verifyPassword } from "@/modules/auth/password";
import { MAX_JSON_BODY_BYTES } from "@/server/api";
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
  disputes,
  followedCategories,
  followedPublishers,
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

type RegistrationPolicy = "open" | "invite_only" | "closed";

function jsonRequest(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: unknown,
): Request {
  return new Request(url, {
    method,
    headers: {
      ...headers,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function sessionHeaders(token: string): Record<string, string> {
  return { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` };
}

function sessionRequest(token: string): Request {
  return new Request("http://localhost/api/auth/me", {
    headers: sessionHeaders(token),
  });
}

async function addSession(userId: string): Promise<string> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const token = createSessionToken();
  await testDb.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return token;
}

async function createSyntheticUser(
  options: { role?: "administrator" | "read_only"; password?: string } = {},
): Promise<{ id: string; email: string; token: string; password: string }> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const password = options.password ?? "long-secure-password";
  const credentials = await hashPassword(password);
  const email = `account-test-${randomUUID()}@example.test`;
  const [user] = await testDb
    .insert(users)
    .values({
      email,
      displayName: "Synthetic account user",
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role: options.role ?? "read_only",
    })
    .returning({ id: users.id });
  return { id: user.id, email, token: await addSession(user.id), password };
}

async function setRegistrationPolicy(policy: RegistrationPolicy) {
  await setConfigurationValue({
    path: "registration.policy",
    value: policy,
    changeReason: `Account integration test ${randomUUID()}`,
  });
}

async function cleanupUsers(userIds: string[]) {
  if (!testDb || userIds.length === 0) return;
  await testDb
    .delete(disputes)
    .where(inArray(disputes.submitterUserId, userIds));
  await testDb
    .delete(auditEvents)
    .where(
      or(
        inArray(auditEvents.actorUserId, userIds),
        inArray(auditEvents.targetId, userIds),
      ),
    );
  await testDb.delete(sessions).where(inArray(sessions.userId, userIds));
  await testDb
    .delete(ingestionRateLimitWindows)
    .where(
      or(
        ...userIds.map((id) =>
          like(ingestionRateLimitWindows.bucketKey, `%${id}%`),
        ),
      ),
    );
  await testDb.delete(users).where(inArray(users.id, userIds));
}

integrationDescribe("reader account authentication surface", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("honors registration policy and never reveals an existing email", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const originalPolicy = await getConfigurationValue("registration.policy");
    const email = `account-register-${randomUUID()}@example.test`;
    const createdIds: string[] = [];
    try {
      await setRegistrationPolicy("open");
      const first = await register(
        jsonRequest(
          "http://localhost/api/auth/register",
          "POST",
          {},
          {
            email,
            displayName: "  Synthetic Reader  ",
            password: "reader-password-123",
          },
        ),
      );
      expect(first.status).toBe(202);
      const firstBody = await first.json();
      expect(firstBody).toEqual({ data: { accepted: true } });
      expect(JSON.stringify(firstBody)).not.toContain("reader-password-123");

      const [created] = await testDb
        .select()
        .from(users)
        .where(eq(users.email, email));
      expect(created?.role).toBe("read_only");
      expect(created?.displayName).toBe("Synthetic Reader");
      expect(
        await verifyPassword(
          "reader-password-123",
          created.passwordSalt,
          created.passwordHash,
        ),
      ).toBe(true);
      createdIds.push(created.id);
      const [registeredAudit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "auth.register"),
            eq(auditEvents.targetId, created.id),
          ),
        );
      expect(registeredAudit?.metadata).toMatchObject({ role: "read_only" });

      const duplicate = await register(
        jsonRequest(
          "http://localhost/api/auth/register",
          "POST",
          {},
          {
            email,
            displayName: "Synthetic Reader",
            password: "reader-password-123",
          },
        ),
      );
      expect(duplicate.status).toBe(202);
      expect(await duplicate.json()).toEqual(firstBody);
      expect(
        await testDb
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, email)),
      ).toHaveLength(1);

      const roleInjection = await register(
        jsonRequest(
          "http://localhost/api/auth/register",
          "POST",
          {},
          {
            email: `account-register-${randomUUID()}@example.test`,
            displayName: "Role Injector",
            password: "reader-password-123",
            role: "administrator",
          },
        ),
      );
      expect(roleInjection.status).toBe(400);

      await setRegistrationPolicy("invite_only");
      const invite = await register(
        jsonRequest(
          "http://localhost/api/auth/register",
          "POST",
          {},
          {
            email: `account-register-${randomUUID()}@example.test`,
            displayName: "Invited Reader",
            password: "reader-password-123",
          },
        ),
      );
      expect(invite.status).toBe(403);
      expect(await invite.json()).toMatchObject({
        error: { code: "REGISTRATION_INVITE_ONLY" },
      });

      await setRegistrationPolicy("closed");
      const closed = await register(
        jsonRequest(
          "http://localhost/api/auth/register",
          "POST",
          {},
          {
            email: `account-register-${randomUUID()}@example.test`,
            displayName: "Closed Reader",
            password: "reader-password-123",
          },
        ),
      );
      expect(closed.status).toBe(403);
      expect(await closed.json()).toMatchObject({
        error: { code: "REGISTRATION_CLOSED" },
      });
    } finally {
      await setRegistrationPolicy(originalPolicy);
      await cleanupUsers(createdIds);
      await testDb.delete(loginAttempts).where(eq(loginAttempts.email, email));
    }
  });

  it("returns and updates only the authenticated reader profile", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser();
    try {
      const unauthorized = await getProfile(
        new Request("http://localhost/api/account/profile"),
      );
      expect(unauthorized.status).toBe(401);

      const response = await getProfile(
        new Request("http://localhost/api/account/profile", {
          headers: sessionHeaders(reader.token),
        }),
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.data).toMatchObject({
        id: reader.id,
        email: reader.email,
        displayName: "Synthetic account user",
        role: "read_only",
      });
      expect(body.data.createdAt).toBeTruthy();
      expect(JSON.stringify(body)).not.toContain("password");

      const update = await updateProfile(
        jsonRequest(
          "http://localhost/api/account/profile",
          "PATCH",
          sessionHeaders(reader.token),
          { displayName: "  Updated Reader  " },
        ),
      );
      expect(update.status).toBe(200);
      expect(await update.json()).toMatchObject({
        data: { displayName: "Updated Reader" },
      });
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "account.profile_updated"),
            eq(auditEvents.targetId, reader.id),
          ),
        );
      expect(audit?.metadata).toMatchObject({
        previousDisplayName: "Synthetic account user",
        nextDisplayName: "Updated Reader",
      });

      const roleInjection = await updateProfile(
        jsonRequest(
          "http://localhost/api/account/profile",
          "PATCH",
          sessionHeaders(reader.token),
          { displayName: "Updated Reader", role: "administrator" },
        ),
      );
      expect(roleInjection.status).toBe(400);
    } finally {
      await cleanupUsers([reader.id]);
    }
  });

  it("rejects malformed and oversized JSON bodies as client errors", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser();
    const url = "http://localhost/api/account/profile";
    const jsonHeaders = {
      ...sessionHeaders(reader.token),
      "content-type": "application/json",
    };
    try {
      const malformed = await updateProfile(
        new Request(url, {
          method: "PATCH",
          headers: jsonHeaders,
          body: '{"displayName":',
        }),
      );
      expect(malformed.status).toBe(400);
      expect(await malformed.json()).toMatchObject({
        error: { code: "INVALID_JSON" },
      });

      const oversized = await updateProfile(
        new Request(url, {
          method: "PATCH",
          headers: jsonHeaders,
          body: JSON.stringify({
            displayName: "x".repeat(MAX_JSON_BODY_BYTES + 1),
          }),
        }),
      );
      expect(oversized.status).toBe(413);
      expect(await oversized.json()).toMatchObject({
        error: { code: "PAYLOAD_TOO_LARGE" },
      });

      const crossOrigin = await updateProfile(
        new Request(url, {
          method: "PATCH",
          headers: { ...jsonHeaders, origin: "https://evil.example" },
          body: JSON.stringify({ displayName: "Cross-origin update" }),
        }),
      );
      expect(crossOrigin.status).toBe(403);
      expect(await crossOrigin.json()).toMatchObject({
        error: { code: "CSRF_REJECTED" },
      });

      const sameOrigin = await updateProfile(
        new Request(url, {
          method: "PATCH",
          headers: { ...jsonHeaders, origin: "http://localhost" },
          body: JSON.stringify({ displayName: "Same-origin update" }),
        }),
      );
      expect(sameOrigin.status).toBe(200);
    } finally {
      await cleanupUsers([reader.id]);
    }
  });

  it("changes the password, revokes other sessions, and audits without secrets", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser({
      password: "original-password-123",
    });
    const otherToken = await addSession(reader.id);
    try {
      const unauthorized = await changePassword(
        new Request("http://localhost/api/account/password", {
          method: "POST",
        }),
      );
      expect(unauthorized.status).toBe(401);

      const wrong = await changePassword(
        jsonRequest(
          "http://localhost/api/account/password",
          "POST",
          sessionHeaders(reader.token),
          {
            currentPassword: "wrong-password",
            newPassword: "replacement-password-456",
          },
        ),
      );
      expect(wrong.status).toBe(400);
      expect(await wrong.json()).toMatchObject({
        error: { code: "INVALID_CURRENT_PASSWORD" },
      });

      const reused = await changePassword(
        jsonRequest(
          "http://localhost/api/account/password",
          "POST",
          sessionHeaders(reader.token),
          {
            currentPassword: "original-password-123",
            newPassword: "original-password-123",
          },
        ),
      );
      expect(reused.status).toBe(400);
      expect(await reused.json()).toMatchObject({
        error: { code: "PASSWORD_UNCHANGED" },
      });

      const response = await changePassword(
        jsonRequest(
          "http://localhost/api/account/password",
          "POST",
          sessionHeaders(reader.token),
          {
            currentPassword: "original-password-123",
            newPassword: "replacement-password-456",
          },
        ),
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({
        data: { changed: true, revokedSessions: 1 },
      });
      expect(JSON.stringify(body)).not.toContain("replacement-password-456");

      const [updated] = await testDb
        .select()
        .from(users)
        .where(eq(users.id, reader.id));
      expect(
        await verifyPassword(
          "replacement-password-456",
          updated.passwordSalt,
          updated.passwordHash,
        ),
      ).toBe(true);
      expect(await getSession(sessionRequest(otherToken))).toBeNull();
      expect(await getSession(sessionRequest(reader.token))).toMatchObject({
        id: reader.id,
      });

      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "account.password_changed"),
            eq(auditEvents.targetId, reader.id),
          ),
        );
      expect(audit?.metadata).toMatchObject({ revokedSessions: 1 });
      expect(JSON.stringify(audit?.metadata)).not.toMatch(/password/i);

      const short = await changePassword(
        jsonRequest(
          "http://localhost/api/account/password",
          "POST",
          sessionHeaders(reader.token),
          {
            currentPassword: "replacement-password-456",
            newPassword: "too-short",
          },
        ),
      );
      expect(short.status).toBe(400);
    } finally {
      await cleanupUsers([reader.id]);
    }
  });

  it("stores targeted feedback as a dispute and refuses untargeted feedback", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser();
    const storyTargetId = randomUUID();
    const articleTargetId = randomUUID();
    const disputeIds: string[] = [];
    try {
      const general = await submitFeedback(
        jsonRequest(
          "http://localhost/api/account/feedback",
          "POST",
          sessionHeaders(reader.token),
          { message: "This is general feedback about the site." },
        ),
      );
      expect(general.status).toBe(501);
      expect(await general.json()).toMatchObject({
        error: { code: "FEEDBACK_STORAGE_UNAVAILABLE" },
      });

      const targeted = await submitFeedback(
        jsonRequest(
          "http://localhost/api/account/feedback",
          "POST",
          sessionHeaders(reader.token),
          {
            message: "The story headline misstates the recorded figure.",
            targetType: "story",
            targetId: storyTargetId,
          },
        ),
      );
      expect(targeted.status).toBe(201);
      const targetedBody = await targeted.json();
      disputeIds.push(targetedBody.data.id);
      const [dispute] = await testDb
        .select()
        .from(disputes)
        .where(eq(disputes.id, targetedBody.data.id));
      expect(dispute).toMatchObject({
        targetType: "story",
        targetId: storyTargetId,
        submitterUserId: reader.id,
      });

      const anonymous = await submitFeedback(
        jsonRequest(
          "http://localhost/api/account/feedback",
          "POST",
          {},
          {
            message: "Anonymous correction of the article record.",
            email: "reader@example.test",
            targetType: "article",
            targetId: articleTargetId,
          },
        ),
      );
      expect(anonymous.status).toBe(201);
      const anonymousBody = await anonymous.json();
      disputeIds.push(anonymousBody.data.id);
      const [anonymousDispute] = await testDb
        .select()
        .from(disputes)
        .where(eq(disputes.id, anonymousBody.data.id));
      expect(anonymousDispute?.submitterUserId).toBeNull();
      expect(anonymousDispute?.evidenceReferences).toContainEqual({
        kind: "submitter_contact_email",
        value: "reader@example.test",
      });
    } finally {
      await testDb
        .delete(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "account.feedback_dispute"),
            inArray(auditEvents.targetId, [storyTargetId, articleTargetId]),
          ),
        );
      if (disputeIds.length > 0) {
        await testDb.delete(disputes).where(inArray(disputes.id, disputeIds));
      }
      await cleanupUsers([reader.id]);
    }
  });

  it("exports only the caller's data without credentials or token hashes", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser();
    const other = await createSyntheticUser();
    const ownDisputeId = randomUUID();
    const otherDisputeId = randomUUID();
    try {
      await testDb.insert(followedCategories).values([
        { userId: reader.id, category: "Own followed category" },
        { userId: other.id, category: "Other followed category" },
      ]);
      await testDb.insert(followedPublishers).values([
        { userId: reader.id, publisherName: "Own Publisher" },
        { userId: other.id, publisherName: "Other Publisher" },
      ]);
      await testDb.insert(disputes).values([
        {
          id: ownDisputeId,
          targetType: "story",
          targetId: randomUUID(),
          submitterUserId: reader.id,
          description: "Own export dispute description",
        },
        {
          id: otherDisputeId,
          targetType: "story",
          targetId: randomUUID(),
          submitterUserId: other.id,
          description: "Other export dispute description",
        },
      ]);
      await testDb.insert(auditEvents).values([
        {
          actorUserId: reader.id,
          action: "test.export.own",
          targetType: "user",
          targetId: reader.id,
        },
        {
          actorUserId: other.id,
          action: "test.export.other",
          targetType: "user",
          targetId: other.id,
        },
      ]);

      const unauthorized = await exportAccount(
        new Request("http://localhost/api/account/export"),
      );
      expect(unauthorized.status).toBe(401);

      const response = await exportAccount(
        new Request("http://localhost/api/account/export", {
          headers: sessionHeaders(reader.token),
        }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain(
        "application/json",
      );
      expect(response.headers.get("content-disposition")).toMatch(
        /^attachment; filename="iluminar-account-export-\d{4}-\d{2}-\d{2}\.json"$/,
      );
      const text = await response.text();
      const body = JSON.parse(text) as {
        data: {
          profile: { id: string; email: string };
          sessions: { items: unknown[]; truncated: boolean };
          personalLibrary: {
            followedCategories: {
              items: Array<{ category: string }>;
              truncated: boolean;
            };
            followedPublishers: {
              items: Array<{ publisherName: string }>;
              truncated: boolean;
            };
          };
          disputes: { items: Array<{ id: string }>; truncated: boolean };
          auditEvents: { items: Array<{ action: string }>; truncated: boolean };
        };
      };
      expect(body.data.profile).toMatchObject({
        id: reader.id,
        email: reader.email,
      });
      expect(
        body.data.personalLibrary.followedCategories.items.map(
          (item) => item.category,
        ),
      ).toEqual(["Own followed category"]);
      expect(
        body.data.personalLibrary.followedPublishers.items.map(
          (item) => item.publisherName,
        ),
      ).toEqual(["Own Publisher"]);
      expect(body.data.disputes.items.map((item) => item.id)).toEqual([
        ownDisputeId,
      ]);
      expect(body.data.auditEvents.items.map((item) => item.action)).toEqual([
        "test.export.own",
      ]);
      expect(body.data.sessions.truncated).toBe(false);

      expect(text).not.toContain(other.id);
      expect(text).not.toContain(other.email);
      expect(text).not.toContain(otherDisputeId);
      expect(text).not.toContain("Other followed category");
      expect(text).not.toContain("Other Publisher");
      expect(text).not.toContain("test.export.other");
      expect(text).not.toContain(hashToken(reader.token));
      expect(text).not.toContain(hashToken(other.token));
      expect(text).not.toMatch(/passwordHash|passwordSalt|tokenHash/);
    } finally {
      await cleanupUsers([reader.id, other.id]);
    }
  });

  it("bounds each export category and reports truncation", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser();
    try {
      await testDb.insert(auditEvents).values(
        Array.from({ length: 501 }, () => ({
          actorUserId: reader.id,
          action: "test.export.bounded",
          targetType: "user",
          targetId: reader.id,
        })),
      );
      const response = await exportAccount(
        new Request("http://localhost/api/account/export", {
          headers: sessionHeaders(reader.token),
        }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: {
          auditEvents: { limit: number; returned: number; truncated: boolean };
        };
      };
      expect(body.data.auditEvents).toMatchObject({
        limit: 500,
        returned: 500,
        truncated: true,
      });
    } finally {
      await cleanupUsers([reader.id]);
    }
  });

  it("refuses deletion with a wrong password or confirmation", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser({
      password: "original-password-123",
    });
    try {
      const unauthorized = await deleteAccount(
        new Request("http://localhost/api/account/delete", { method: "POST" }),
      );
      expect(unauthorized.status).toBe(401);

      const wrongPassword = await deleteAccount(
        jsonRequest(
          "http://localhost/api/account/delete",
          "POST",
          sessionHeaders(reader.token),
          { currentPassword: "wrong-password", confirm: "delete my account" },
        ),
      );
      expect(wrongPassword.status).toBe(400);
      expect(await wrongPassword.json()).toMatchObject({
        error: { code: "INVALID_CURRENT_PASSWORD" },
      });

      const wrongConfirmation = await deleteAccount(
        jsonRequest(
          "http://localhost/api/account/delete",
          "POST",
          sessionHeaders(reader.token),
          {
            currentPassword: "original-password-123",
            confirm: "delete",
          },
        ),
      );
      expect(wrongConfirmation.status).toBe(400);
      expect(await wrongConfirmation.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });

      const [unchanged] = await testDb
        .select({ status: users.status, email: users.email })
        .from(users)
        .where(eq(users.id, reader.id));
      expect(unchanged).toEqual({
        status: "active",
        email: reader.email,
      });
    } finally {
      await cleanupUsers([reader.id]);
    }
  });

  it("deletes an account by anonymizing it, revoking sessions, and retaining governed records", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const reader = await createSyntheticUser({
      password: "original-password-123",
    });
    const otherToken = await addSession(reader.id);
    const [original] = await testDb
      .select()
      .from(users)
      .where(eq(users.id, reader.id));
    try {
      await testDb
        .insert(followedCategories)
        .values({ userId: reader.id, category: "Deletion category" });
      await testDb
        .insert(followedPublishers)
        .values({ userId: reader.id, publisherName: "Deletion Publisher" });
      const [dispute] = await testDb
        .insert(disputes)
        .values({
          targetType: "story",
          targetId: randomUUID(),
          submitterUserId: reader.id,
          description: "Dispute retained after account deletion",
        })
        .returning({ id: disputes.id });

      const response = await deleteAccount(
        jsonRequest(
          "http://localhost/api/account/delete",
          "POST",
          sessionHeaders(reader.token),
          {
            currentPassword: "original-password-123",
            confirm: "delete my account",
          },
        ),
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({
        data: {
          deleted: true,
          revokedSessions: 2,
          deletedLibraryEntries: {
            followedCategories: 1,
            followedPublishers: 1,
          },
        },
      });
      expect(JSON.stringify(body)).not.toMatch(/original-password-123/);
      expect(response.headers.get("set-cookie")).toMatch(
        /iluminar_session=;.*Max-Age=0/,
      );

      const [anonymized] = await testDb
        .select()
        .from(users)
        .where(eq(users.id, reader.id));
      expect(anonymized).toMatchObject({
        displayName: "Deleted account",
        status: "deactivated",
      });
      expect(anonymized.email).toMatch(/^deleted-[0-9a-f-]{36}@invalid$/);
      expect(anonymized.email).not.toBe(reader.email);
      expect(anonymized.passwordHash).not.toBe(original.passwordHash);
      expect(
        await verifyPassword(
          "original-password-123",
          anonymized.passwordSalt,
          anonymized.passwordHash,
        ),
      ).toBe(false);

      const sessionRows = await testDb
        .select({ revokedAt: sessions.revokedAt })
        .from(sessions)
        .where(eq(sessions.userId, reader.id));
      expect(sessionRows).toHaveLength(2);
      expect(sessionRows.every((row) => row.revokedAt !== null)).toBe(true);
      expect(await getSession(sessionRequest(reader.token))).toBeNull();
      expect(await getSession(sessionRequest(otherToken))).toBeNull();

      expect(
        await testDb
          .select()
          .from(followedCategories)
          .where(eq(followedCategories.userId, reader.id)),
      ).toHaveLength(0);
      expect(
        await testDb
          .select()
          .from(followedPublishers)
          .where(eq(followedPublishers.userId, reader.id)),
      ).toHaveLength(0);

      const [retainedDispute] = await testDb
        .select()
        .from(disputes)
        .where(eq(disputes.id, dispute.id));
      expect(retainedDispute?.submitterUserId).toBe(reader.id);

      const [deletionAudit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "account.deleted"),
            eq(auditEvents.targetId, reader.id),
          ),
        );
      expect(deletionAudit?.metadata).toMatchObject({
        revokedSessions: 2,
        retained: ["audit_events", "disputes", "editorial_assessments"],
      });
      expect(JSON.stringify(deletionAudit?.metadata)).not.toMatch(/password/i);

      const oldEmailLogin = await login(
        jsonRequest(
          "http://localhost/api/auth/login",
          "POST",
          {},
          {
            email: reader.email,
            password: "original-password-123",
          },
        ),
      );
      expect(oldEmailLogin.status).toBe(401);
      const anonymizedLogin = await login(
        jsonRequest(
          "http://localhost/api/auth/login",
          "POST",
          {},
          {
            email: anonymized.email,
            password: "original-password-123",
          },
        ),
      );
      // The `@invalid` placeholder fails email validation (400) before any
      // credential lookup; if it ever passed, the deactivated status and
      // random password still reject the login (401).
      expect([400, 401]).toContain(anonymizedLogin.status);
      expect(anonymizedLogin.headers.get("set-cookie")).toBeNull();
    } finally {
      await testDb
        .delete(loginAttempts)
        .where(
          or(
            eq(loginAttempts.email, reader.email),
            like(loginAttempts.email, "deleted-%@invalid"),
          ),
        );
      await cleanupUsers([reader.id]);
    }
  });

  it("refuses to delete the last active administrator", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    // Park administrators left by other files so this scenario controls the
    // last-administrator state deterministically.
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
    const administrator = await createSyntheticUser({
      role: "administrator",
      password: "administrator-password-123",
    });
    try {
      const refused = await deleteAccount(
        jsonRequest(
          "http://localhost/api/account/delete",
          "POST",
          sessionHeaders(administrator.token),
          {
            currentPassword: "administrator-password-123",
            confirm: "delete my account",
          },
        ),
      );
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        error: { code: "LAST_ADMINISTRATOR" },
      });
      const [unchanged] = await testDb
        .select({ status: users.status, email: users.email })
        .from(users)
        .where(eq(users.id, administrator.id));
      expect(unchanged).toEqual({
        status: "active",
        email: administrator.email,
      });
    } finally {
      await cleanupUsers([administrator.id]);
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
});
