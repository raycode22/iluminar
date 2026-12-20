import {
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { auditEvents, sessions, userRoleEnum, users } from "@/server/db/schema";
import { revokeUserSessions } from "@/modules/auth/session";
import {
  getConfigurationValue,
  setConfigurationValue,
} from "@/modules/configuration/settings";

export const userAdministrationRoles = userRoleEnum.enumValues;
export type UserAdministrationRole = (typeof userAdministrationRoles)[number];

export const userAdministrationStatuses = ["active", "deactivated"] as const;
export type UserAdministrationStatus =
  (typeof userAdministrationStatuses)[number];

export type UserSessionSummary = {
  activeSessions: number;
  latestSessionAt: Date | null;
  latestSessionExpiresAt: Date | null;
};

export type UserAdministrationListEntry = {
  id: string;
  email: string;
  displayName: string;
  role: UserAdministrationRole;
  status: string;
  createdAt: Date;
  sessionSummary: UserSessionSummary;
};

export type UserAdministrationList = {
  page: number;
  pageSize: number;
  total: number;
  rows: UserAdministrationListEntry[];
};

export type UserRoleHistoryEntry = {
  auditEventId: string;
  previousRole: string | null;
  newRole: string | null;
  actorUserId: string | null;
  rationale: string | null;
  createdAt: Date;
};

export type UserAdministrationDetail = {
  profile: {
    id: string;
    email: string;
    displayName: string;
    role: UserAdministrationRole;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  };
  activeSessionCount: number;
  latestSessionAt: Date | null;
  recentAuditEvents: Array<{
    id: string;
    action: string;
    actorUserId: string | null;
    targetType: string;
    targetId: string | null;
    metadata: Record<string, unknown>;
    createdAt: Date;
  }>;
  roleHistory: UserRoleHistoryEntry[];
};

export type UserRoleChangeResult = {
  userId: string;
  previousRole: UserAdministrationRole;
  role: UserAdministrationRole;
  changed: boolean;
};

export type UserStatusChangeResult = {
  userId: string;
  previousStatus: string;
  status: UserAdministrationStatus;
  revokedSessions: number;
};

export type UserSessionRevocationResult = {
  userId: string;
  revoked: number;
};

export type RegistrationPolicy = "open" | "invite_only" | "closed";

const userListInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  role: z.enum(userAdministrationRoles).optional(),
  status: z.string().trim().min(1).max(40).optional(),
});

export type ListUsersForAdministrationInput = z.input<
  typeof userListInputSchema
>;

async function sessionSummaries(
  userIds: string[],
  now: Date,
): Promise<Map<string, UserSessionSummary>> {
  const summaries = new Map<string, UserSessionSummary>();
  if (userIds.length === 0) return summaries;
  const rows = await db
    .select({
      userId: sessions.userId,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(
      and(
        inArray(sessions.userId, userIds),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    );
  for (const row of rows) {
    const current = summaries.get(row.userId) ?? {
      activeSessions: 0,
      latestSessionAt: null,
      latestSessionExpiresAt: null,
    };
    current.activeSessions += 1;
    if (!current.latestSessionAt || row.createdAt > current.latestSessionAt) {
      current.latestSessionAt = row.createdAt;
      current.latestSessionExpiresAt = row.expiresAt;
    }
    summaries.set(row.userId, current);
  }
  return summaries;
}

const emptySessionSummary: UserSessionSummary = {
  activeSessions: 0,
  latestSessionAt: null,
  latestSessionExpiresAt: null,
};

/** Explicit projection: never returns password hash or salt. */
export async function listUsersForAdministration(
  input: ListUsersForAdministrationInput = {},
  now = new Date(),
): Promise<UserAdministrationList> {
  const parsed = userListInputSchema.parse(input);
  const conditions = [];
  if (parsed.search) {
    const pattern = `%${parsed.search}%`;
    conditions.push(
      or(ilike(users.email, pattern), ilike(users.displayName, pattern)),
    );
  }
  if (parsed.role) conditions.push(eq(users.role, parsed.role));
  if (parsed.status) conditions.push(eq(users.status, parsed.status));
  const where = conditions.length ? and(...conditions) : undefined;
  const offset = (parsed.page - 1) * parsed.pageSize;
  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        status: users.status,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(where)
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(parsed.pageSize)
      .offset(offset),
    db.select({ value: count() }).from(users).where(where),
  ]);
  const summaries = await sessionSummaries(
    rows.map((row) => row.id),
    now,
  );
  return {
    page: parsed.page,
    pageSize: parsed.pageSize,
    total: Number(total),
    rows: rows.map((row) => ({
      ...row,
      sessionSummary: summaries.get(row.id) ?? emptySessionSummary,
    })),
  };
}

/** Profile, session count, recent audit trail, and role history. */
export async function getUserAdministrationDetail(
  userId: string,
  now = new Date(),
): Promise<UserAdministrationDetail> {
  const id = z.string().uuid().parse(userId);
  const [profile] = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  if (!profile) throw new Error("User was not found");
  const [sessionRow] = await db
    .select({
      activeSessions: count(),
      latestSessionAt: sql<Date | null>`max(${sessions.createdAt})`,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, id),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    );
  const recentAuditEvents = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      actorUserId: auditEvents.actorUserId,
      targetType: auditEvents.targetType,
      targetId: auditEvents.targetId,
      metadata: auditEvents.metadata,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .where(
      and(eq(auditEvents.targetType, "user"), eq(auditEvents.targetId, id)),
    )
    .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
    .limit(20);
  const roleHistory: UserRoleHistoryEntry[] = recentAuditEvents
    .filter((event) => event.action === "user.role_changed")
    .map((event) => ({
      auditEventId: event.id,
      previousRole:
        typeof event.metadata.previousRole === "string"
          ? event.metadata.previousRole
          : null,
      newRole:
        typeof event.metadata.newRole === "string"
          ? event.metadata.newRole
          : null,
      actorUserId: event.actorUserId,
      rationale:
        typeof event.metadata.rationale === "string"
          ? event.metadata.rationale
          : null,
      createdAt: event.createdAt,
    }));
  return {
    profile,
    activeSessionCount: Number(sessionRow?.activeSessions ?? 0),
    latestSessionAt: sessionRow?.latestSessionAt
      ? new Date(sessionRow.latestSessionAt)
      : null,
    recentAuditEvents,
    roleHistory,
  };
}

const rationaleSchema = z.string().trim().min(10).max(1000);
const actorSchema = z.string().uuid();

async function activeAdministratorCount(
  transaction: Parameters<Parameters<typeof db.transaction>[0]>[0],
  excludingUserId?: string,
): Promise<number> {
  const conditions = [
    eq(users.role, "administrator"),
    eq(users.status, "active"),
  ];
  if (excludingUserId) conditions.push(ne(users.id, excludingUserId));
  const [{ value }] = await transaction
    .select({ value: count() })
    .from(users)
    .where(and(...conditions));
  return Number(value);
}

/**
 * Changes a user's role. The user row is locked, the role enum is validated,
 * the last active administrator cannot be demoted, and every change is
 * audited with the actor, rationale, and old/new values.
 */
export async function setUserRole(input: {
  userId: string;
  role: UserAdministrationRole;
  actorUserId: string;
  rationale: string;
}): Promise<UserRoleChangeResult> {
  const userId = z.string().uuid().parse(input.userId);
  const role = z.enum(userAdministrationRoles).parse(input.role);
  const actorUserId = actorSchema.parse(input.actorUserId);
  const rationale = rationaleSchema.parse(input.rationale);
  return db.transaction(async (transaction) => {
    const [actor] = await transaction
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, actorUserId))
      .limit(1);
    if (!actor) throw new Error("Acting administrator was not found");
    const [target] = await transaction
      .select({
        id: users.id,
        role: users.role,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("update");
    if (!target) throw new Error("User was not found");
    if (target.role === role) {
      return {
        userId,
        previousRole: target.role,
        role,
        changed: false,
      };
    }
    if (
      target.role === "administrator" &&
      role !== "administrator" &&
      target.status === "active" &&
      (await activeAdministratorCount(transaction, target.id)) === 0
    ) {
      throw new Error("The last active administrator cannot be demoted");
    }
    await transaction
      .update(users)
      .set({ role, updatedAt: new Date() })
      .where(eq(users.id, userId));
    await transaction.insert(auditEvents).values({
      actorUserId,
      action: "user.role_changed",
      targetType: "user",
      targetId: userId,
      metadata: {
        previousRole: target.role,
        newRole: role,
        rationale,
        selfChange: actorUserId === userId,
      },
    });
    return { userId, previousRole: target.role, role, changed: true };
  });
}

/**
 * Activates or deactivates a user. Deactivation revokes every live session in
 * the same transaction, and the last active administrator cannot be
 * deactivated.
 */
export async function setUserStatus(input: {
  userId: string;
  status: UserAdministrationStatus;
  actorUserId: string;
  rationale: string;
}): Promise<UserStatusChangeResult> {
  const userId = z.string().uuid().parse(input.userId);
  const status = z.enum(userAdministrationStatuses).parse(input.status);
  const actorUserId = actorSchema.parse(input.actorUserId);
  const rationale = rationaleSchema.parse(input.rationale);
  return db.transaction(async (transaction) => {
    const [target] = await transaction
      .select({
        id: users.id,
        role: users.role,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("update");
    if (!target) throw new Error("User was not found");
    if (
      status === "deactivated" &&
      target.role === "administrator" &&
      target.status === "active" &&
      (await activeAdministratorCount(transaction, target.id)) === 0
    ) {
      throw new Error("The last active administrator cannot be deactivated");
    }
    if (target.status === status) {
      return {
        userId,
        previousStatus: target.status,
        status,
        revokedSessions: 0,
      };
    }
    await transaction
      .update(users)
      .set({ status, updatedAt: new Date() })
      .where(eq(users.id, userId));
    const revocation =
      status === "deactivated"
        ? await revokeUserSessions(userId, { database: transaction })
        : { revoked: 0 };
    await transaction.insert(auditEvents).values({
      actorUserId,
      action: "user.status_changed",
      targetType: "user",
      targetId: userId,
      metadata: {
        previousStatus: target.status,
        newStatus: status,
        rationale,
        revokedSessions: revocation.revoked,
        selfChange: actorUserId === userId,
      },
    });
    return {
      userId,
      previousStatus: target.status,
      status,
      revokedSessions: revocation.revoked,
    };
  });
}

/** Revokes every live session for a user and audits the count. */
export async function revokeAllSessionsForUser(input: {
  userId: string;
  actorUserId: string;
  rationale: string;
}): Promise<UserSessionRevocationResult> {
  const userId = z.string().uuid().parse(input.userId);
  const actorUserId = actorSchema.parse(input.actorUserId);
  const rationale = rationaleSchema.parse(input.rationale);
  return db.transaction(async (transaction) => {
    const [target] = await transaction
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!target) throw new Error("User was not found");
    const { revoked } = await revokeUserSessions(userId, {
      database: transaction,
    });
    await transaction.insert(auditEvents).values({
      actorUserId,
      action: "user.sessions_revoked",
      targetType: "user",
      targetId: userId,
      metadata: { revoked, rationale },
    });
    return { userId, revoked };
  });
}

export async function getRegistrationPolicy(): Promise<RegistrationPolicy> {
  return getConfigurationValue("registration.policy");
}

/** Reuses the configuration registry validation, history, and audit trail. */
export async function setRegistrationPolicy(input: {
  policy: RegistrationPolicy;
  actorUserId: string;
  rationale: string;
}) {
  const policy = z.enum(["open", "invite_only", "closed"]).parse(input.policy);
  const actorUserId = actorSchema.parse(input.actorUserId);
  const rationale = rationaleSchema.parse(input.rationale);
  return setConfigurationValue({
    path: "registration.policy",
    value: policy,
    changeReason: rationale,
    actorUserId,
  });
}
