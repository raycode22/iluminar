import { and, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { db } from "@/server/db";
import {
  ingestionRateLimitWindows,
  loginAttempts,
  sessions,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";
import { LOGIN_THROTTLE_WINDOW_MS } from "@/modules/auth/login-throttle";

type Database = PostgresJsDatabase<typeof schema>;

/** Login attempts only feed a fifteen-minute throttle window. */
export const LOGIN_ATTEMPT_RETENTION_MS = LOGIN_THROTTLE_WINDOW_MS;
/** Rate windows are one minute wide; keep an hour for diagnostics. */
export const RATE_WINDOW_RETENTION_MS = 60 * 60 * 1000;
/** Revoked or expired sessions stay for a week of incident review. */
export const SESSION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Small bounded batch per table per run; never a table-wide scan. */
export const AUTH_CLEANUP_BATCH_SIZE = 200;
/** Skip opportunistic cleanup when one ran recently in this process. */
export const AUTH_CLEANUP_MARKER_INTERVAL_MS = 5 * 60 * 1000;

let lastAuthCleanupAt: number | undefined;

export function shouldRunAuthCleanup(
  now: Date,
  lastRunAt: number | undefined = lastAuthCleanupAt,
): boolean {
  return (
    lastRunAt === undefined ||
    now.getTime() - lastRunAt >= AUTH_CLEANUP_MARKER_INTERVAL_MS
  );
}

export function authRetentionCutoffs(now: Date) {
  return {
    loginAttemptsBefore: new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_MS),
    rateWindowsBefore: new Date(now.getTime() - RATE_WINDOW_RETENTION_MS),
    sessionsBefore: new Date(now.getTime() - SESSION_RETENTION_MS),
  };
}

export type AuthCleanupResult =
  | { skipped: true }
  | {
      skipped: false;
      loginAttempts: number;
      rateWindows: number;
      sessions: number;
    };

export async function cleanupAuthArtifacts(
  options: {
    now?: Date;
    force?: boolean;
    batchSize?: number;
    database?: Database;
  } = {},
): Promise<AuthCleanupResult> {
  const now = options.now ?? new Date();
  if (!options.force && !shouldRunAuthCleanup(now)) {
    return { skipped: true };
  }

  const database = options.database ?? db;
  const batchSize = options.batchSize ?? AUTH_CLEANUP_BATCH_SIZE;
  const cutoffs = authRetentionCutoffs(now);

  const staleLoginAttempts = database
    .select({ id: loginAttempts.id })
    .from(loginAttempts)
    .where(lt(loginAttempts.attemptedAt, cutoffs.loginAttemptsBefore))
    .limit(batchSize);
  const removedLoginAttempts = await database
    .delete(loginAttempts)
    .where(inArray(loginAttempts.id, staleLoginAttempts))
    .returning({ id: loginAttempts.id });

  const removedRateWindows = await database.execute(sql`
    WITH stale AS (
      SELECT bucket_key, window_start
      FROM ${ingestionRateLimitWindows}
      WHERE window_start < ${cutoffs.rateWindowsBefore.toISOString()}::timestamptz
      LIMIT ${batchSize}
    )
    DELETE FROM ${ingestionRateLimitWindows} AS target
    USING stale
    WHERE target.bucket_key = stale.bucket_key
      AND target.window_start = stale.window_start
    RETURNING target.bucket_key
  `);

  const staleSessions = database
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      or(
        lt(sessions.revokedAt, cutoffs.sessionsBefore),
        and(
          isNull(sessions.revokedAt),
          lt(sessions.expiresAt, cutoffs.sessionsBefore),
        ),
      ),
    )
    .limit(batchSize);
  const removedSessions = await database
    .delete(sessions)
    .where(inArray(sessions.id, staleSessions))
    .returning({ id: sessions.id });

  lastAuthCleanupAt = now.getTime();
  return {
    skipped: false,
    loginAttempts: removedLoginAttempts.length,
    rateWindows: removedRateWindows.length,
    sessions: removedSessions.length,
  };
}
