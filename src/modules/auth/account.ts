import { randomBytes, randomUUID } from "node:crypto";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  disputes,
  followedCategories,
  followedPublishers,
  savedContentItems,
  savedStories,
  sessions,
  users,
} from "@/server/db/schema";
import { revokeUserSessions } from "@/modules/auth/session";

/**
 * Readers authenticate as the `read_only` role. It grants only `content.read`
 * (see `roles.ts`), so a self-registered account can read the platform but not
 * mutate editorial data. Registration assigns it server-side; no request field
 * can choose a role.
 */
export const READER_ROLE = "read_only" as const;

const accountEmailSchema = z
  .string()
  .trim()
  .email()
  .max(320)
  .transform((value) => value.toLowerCase());

export const registerAccountSchema = z
  .object({
    email: accountEmailSchema,
    displayName: z.string().trim().min(1).max(200),
    password: z.string().min(12).max(1024),
  })
  .strict();

export const updateAccountProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(200),
  })
  .strict();

export const changeAccountPasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(1024),
    newPassword: z.string().min(12).max(1024),
  })
  .strict();

/**
 * Account deletion needs the current password and a typed confirmation, so a
 * single mistaken request (or a stolen cookie alone) cannot erase an account.
 */
export const DELETE_ACCOUNT_CONFIRMATION = "delete my account" as const;

export const deleteAccountSchema = z
  .object({
    currentPassword: z.string().min(1).max(1024),
    confirm: z.literal(DELETE_ACCOUNT_CONFIRMATION),
  })
  .strict();

/** Credential-free projection returned by the account profile endpoints. */
export const accountProfileProjection = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  role: users.role,
  createdAt: users.createdAt,
} as const;

/** Targets accepted by the existing disputes table for reader corrections. */
export const feedbackTargetTypeSchema = z.enum([
  "entity",
  "source",
  "relationship",
  "article",
  "story",
  "framing",
  "claim",
  "coverage",
]);

export const accountFeedbackSchema = z
  .object({
    message: z.string().trim().min(10).max(3000),
    /** Optional contact address for anonymous submitters. */
    email: accountEmailSchema.optional(),
    targetType: feedbackTargetTypeSchema.optional(),
    targetId: z.string().uuid().optional(),
    evidenceReferences: z
      .array(z.record(z.string(), z.unknown()))
      .max(20)
      .default([]),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.targetType === undefined) !== (value.targetId === undefined)) {
      context.addIssue({
        code: "custom",
        path: ["targetId"],
        message: "targetType and targetId must be provided together",
      });
    }
  });

/** Hard row cap per export category so one account cannot stream the database. */
export const ACCOUNT_EXPORT_ROW_LIMIT = 500;

export type BoundedExportCategory<T> = {
  limit: number;
  returned: number;
  truncated: boolean;
  items: T[];
};

/**
 * Slices a `limit + 1` read into a bounded category. Callers query one extra
 * row, so `truncated` is exact without a second count query.
 */
export function boundedExportCategory<T>(
  rows: readonly T[],
  limit: number = ACCOUNT_EXPORT_ROW_LIMIT,
): BoundedExportCategory<T> {
  return {
    limit,
    returned: Math.min(rows.length, limit),
    truncated: rows.length > limit,
    items: rows.slice(0, limit),
  };
}

export type AccountExport = Awaited<ReturnType<typeof exportAccountData>>;

/**
 * Collects only the caller's own records for a downloadable export. Credential
 * columns (password hash/salt), session token hashes, address hashes, and audit
 * metadata are deliberately excluded: they are secrets or may quote other
 * people's data. Each category is capped at ACCOUNT_EXPORT_ROW_LIMIT and says
 * so when truncated.
 */
export async function exportAccountData(userId: string) {
  const exportLimit = ACCOUNT_EXPORT_ROW_LIMIT;
  const readLimit = exportLimit + 1;

  const [
    profileRows,
    sessionRows,
    articleRows,
    storyRows,
    categoryRows,
    publisherRows,
    disputeRows,
    auditRows,
  ] = await Promise.all([
    db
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
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select({
        id: sessions.id,
        createdAt: sessions.createdAt,
        expiresAt: sessions.expiresAt,
        revokedAt: sessions.revokedAt,
      })
      .from(sessions)
      .where(eq(sessions.userId, userId))
      .orderBy(desc(sessions.createdAt))
      .limit(readLimit),
    db
      .select({
        contentItemId: savedContentItems.contentItemId,
        savedAt: savedContentItems.savedAt,
      })
      .from(savedContentItems)
      .where(eq(savedContentItems.userId, userId))
      .orderBy(desc(savedContentItems.savedAt))
      .limit(readLimit),
    db
      .select({
        storyClusterId: savedStories.storyClusterId,
        savedAt: savedStories.savedAt,
      })
      .from(savedStories)
      .where(eq(savedStories.userId, userId))
      .orderBy(desc(savedStories.savedAt))
      .limit(readLimit),
    db
      .select({
        category: followedCategories.category,
        followedAt: followedCategories.followedAt,
      })
      .from(followedCategories)
      .where(eq(followedCategories.userId, userId))
      .orderBy(desc(followedCategories.followedAt))
      .limit(readLimit),
    db
      .select({
        publisherName: followedPublishers.publisherName,
        followedAt: followedPublishers.followedAt,
      })
      .from(followedPublishers)
      .where(eq(followedPublishers.userId, userId))
      .orderBy(desc(followedPublishers.followedAt))
      .limit(readLimit),
    db
      .select({
        id: disputes.id,
        targetType: disputes.targetType,
        targetId: disputes.targetId,
        status: disputes.status,
        description: disputes.description,
        evidenceReferences: disputes.evidenceReferences,
        resolution: disputes.resolution,
        resolvedAt: disputes.resolvedAt,
        createdAt: disputes.createdAt,
      })
      .from(disputes)
      .where(eq(disputes.submitterUserId, userId))
      .orderBy(desc(disputes.createdAt))
      .limit(readLimit),
    db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        targetType: auditEvents.targetType,
        targetId: auditEvents.targetId,
        createdAt: auditEvents.createdAt,
      })
      .from(auditEvents)
      .where(eq(auditEvents.actorUserId, userId))
      .orderBy(desc(auditEvents.createdAt))
      .limit(readLimit),
  ]);

  const [profile] = profileRows;
  if (!profile) return null;

  return {
    data: {
      exportedAt: new Date().toISOString(),
      profile,
      sessions: boundedExportCategory(sessionRows, exportLimit),
      personalLibrary: {
        savedArticles: boundedExportCategory(articleRows, exportLimit),
        savedStories: boundedExportCategory(storyRows, exportLimit),
        followedCategories: boundedExportCategory(categoryRows, exportLimit),
        followedPublishers: boundedExportCategory(publisherRows, exportLimit),
      },
      disputes: boundedExportCategory(disputeRows, exportLimit),
      auditEvents: boundedExportCategory(auditRows, exportLimit),
      notes: {
        sessionTokenHashes: "excluded",
        passwordCredentials: "excluded",
        auditMetadata: "excluded; identifiers only",
        truncation:
          "each category lists at most ACCOUNT_EXPORT_ROW_LIMIT rows; truncated=true means more exist",
      },
    },
  };
}

export type DeleteAccountResult =
  | { kind: "missing" }
  | { kind: "last_administrator" }
  | {
      kind: "deleted";
      revokedSessions: number;
      deletedLibraryEntries: {
        savedArticles: number;
        savedStories: number;
        followedCategories: number;
        followedPublishers: number;
      };
    };

/**
 * Anonymizes one account instead of deleting the row, because disputes, audit
 * events, and editorial assessments reference it and must be retained. The
 * email becomes a unique `deleted-<uuid>@invalid` address, the display name is
 * replaced, the password becomes an unusable random value, every session is
 * revoked, and personal-library rows are deleted. The last active
 * administrator is refused so the Control Center cannot be locked out.
 */
export async function deleteAccount(
  userId: string,
  options: { ipHash?: string; now?: Date } = {},
): Promise<DeleteAccountResult> {
  const now = options.now ?? new Date();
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
    if (!target || target.status !== "active") return { kind: "missing" };

    if (target.role === "administrator") {
      const [{ value: activeAdministrators }] = await transaction
        .select({ value: count() })
        .from(users)
        .where(
          and(eq(users.role, "administrator"), eq(users.status, "active")),
        );
      if (Number(activeAdministrators) <= 1) {
        return { kind: "last_administrator" };
      }
    }

    const { revoked } = await revokeUserSessions(userId, {
      database: transaction,
      now,
    });

    const deletedArticles = await transaction
      .delete(savedContentItems)
      .where(eq(savedContentItems.userId, userId))
      .returning({ contentItemId: savedContentItems.contentItemId });
    const deletedStories = await transaction
      .delete(savedStories)
      .where(eq(savedStories.userId, userId))
      .returning({ storyClusterId: savedStories.storyClusterId });
    const deletedCategories = await transaction
      .delete(followedCategories)
      .where(eq(followedCategories.userId, userId))
      .returning({ category: followedCategories.category });
    const deletedPublishers = await transaction
      .delete(followedPublishers)
      .where(eq(followedPublishers.userId, userId))
      .returning({ publisherName: followedPublishers.publisherName });

    await transaction
      .update(users)
      .set({
        email: `deleted-${randomUUID()}@invalid`,
        displayName: "Deleted account",
        status: "deactivated",
        // No value can match scrypt output, so the credential is unusable.
        passwordHash: randomBytes(64).toString("hex"),
        passwordSalt: randomBytes(16).toString("hex"),
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    const deletedLibraryEntries = {
      savedArticles: deletedArticles.length,
      savedStories: deletedStories.length,
      followedCategories: deletedCategories.length,
      followedPublishers: deletedPublishers.length,
    };
    await transaction.insert(auditEvents).values({
      actorUserId: userId,
      action: "account.deleted",
      targetType: "user",
      targetId: userId,
      metadata: {
        revokedSessions: revoked,
        deletedLibraryEntries,
        retained: ["audit_events", "disputes", "editorial_assessments"],
      },
      ipHash: options.ipHash,
    });

    return { kind: "deleted", revokedSessions: revoked, deletedLibraryEntries };
  });
}
