import { and, asc, count, eq, gte, isNotNull, max } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { loginAttempts } from "@/server/db/schema";
import * as schema from "@/server/db/schema";

type Database = PostgresJsDatabase<typeof schema>;

export const LOGIN_THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES_PER_EMAIL = 10;
export const LOGIN_MAX_FAILURES_PER_IP = 30;

/** Same generic message for unknown emails, inactive users, and bad passwords. */
export const INVALID_CREDENTIALS_MESSAGE = "Email or password is invalid";

export type LoginThrottleDecision =
  | { limited: false }
  | {
      limited: true;
      retryAfterSeconds: number;
      reason: "email" | "ip";
    };

export type LoginThrottleCounts = {
  /** Failed attempts for this email since its last success or window start. */
  emailFailures: number;
  /** Failed attempts for this client IP inside the window. */
  ipFailures: number;
  /** Oldest still-counted attempt per dimension, used for Retry-After. */
  oldestEmailFailureAt: Date | null;
  oldestIpFailureAt: Date | null;
};

function retryAfterSeconds(oldest: Date | null, now: Date): number {
  if (!oldest) return Math.ceil(LOGIN_THROTTLE_WINDOW_MS / 1000);
  const remaining = oldest.getTime() + LOGIN_THROTTLE_WINDOW_MS - now.getTime();
  return Math.max(1, Math.ceil(remaining / 1000));
}

/**
 * Pure decision rule. A successful login resets the email dimension (proof of
 * the password) but never the IP dimension, because one valid account must not
 * clear abuse evidence accumulated across accounts on the same address.
 */
export function evaluateLoginThrottle(
  counts: LoginThrottleCounts,
  now: Date,
): LoginThrottleDecision {
  if (counts.emailFailures >= LOGIN_MAX_FAILURES_PER_EMAIL) {
    return {
      limited: true,
      reason: "email",
      retryAfterSeconds: retryAfterSeconds(counts.oldestEmailFailureAt, now),
    };
  }
  if (counts.ipFailures >= LOGIN_MAX_FAILURES_PER_IP) {
    return {
      limited: true,
      reason: "ip",
      retryAfterSeconds: retryAfterSeconds(counts.oldestIpFailureAt, now),
    };
  }
  return { limited: false };
}

export function loginThrottleWindowStart(now: Date): Date {
  return new Date(now.getTime() - LOGIN_THROTTLE_WINDOW_MS);
}

/**
 * Email failures are counted after the most recent success (if it is still in
 * the window). The IP dimension deliberately ignores successes.
 */
export function emailFailureWindowStart(
  lastSuccess: Date | null,
  now: Date,
): Date {
  const windowStart = loginThrottleWindowStart(now);
  return lastSuccess && lastSuccess > windowStart ? lastSuccess : windowStart;
}

async function failuresSince(
  database: Database,
  column: typeof loginAttempts.email | typeof loginAttempts.ipHash,
  value: string,
  since: Date,
): Promise<{ failures: number; oldest: Date | null }> {
  const where = and(
    eq(column, value),
    eq(loginAttempts.succeeded, false),
    gte(loginAttempts.attemptedAt, since),
  );
  const [[{ value: failures }], [oldest]] = await Promise.all([
    database.select({ value: count() }).from(loginAttempts).where(where),
    database
      .select({ value: loginAttempts.attemptedAt })
      .from(loginAttempts)
      .where(where)
      .orderBy(asc(loginAttempts.attemptedAt))
      .limit(1),
  ]);
  return { failures: Number(failures), oldest: oldest?.value ?? null };
}

async function lastSuccess(
  database: Database,
  column: typeof loginAttempts.email | typeof loginAttempts.ipHash,
  value: string,
): Promise<Date | null> {
  const [row] = await database
    .select({ value: max(loginAttempts.attemptedAt) })
    .from(loginAttempts)
    .where(
      and(
        eq(column, value),
        eq(loginAttempts.succeeded, true),
        isNotNull(loginAttempts.attemptedAt),
      ),
    );
  return row?.value ?? null;
}

export async function readLoginThrottle(
  database: Database,
  input: { email: string; ipHash: string | null; now?: Date },
): Promise<LoginThrottleDecision> {
  const now = input.now ?? new Date();
  const windowStart = loginThrottleWindowStart(now);

  const [lastEmailSuccess, ipFailures] = await Promise.all([
    lastSuccess(database, loginAttempts.email, input.email),
    input.ipHash
      ? failuresSince(database, loginAttempts.ipHash, input.ipHash, windowStart)
      : Promise.resolve({ failures: 0, oldest: null }),
  ]);
  const emailSince = emailFailureWindowStart(lastEmailSuccess, now);
  const emailFailures = await failuresSince(
    database,
    loginAttempts.email,
    input.email,
    emailSince,
  );

  return evaluateLoginThrottle(
    {
      emailFailures: emailFailures.failures,
      ipFailures: ipFailures.failures,
      oldestEmailFailureAt: emailFailures.oldest,
      oldestIpFailureAt: ipFailures.oldest,
    },
    now,
  );
}

export async function recordLoginAttempt(
  database: Database,
  input: {
    email: string;
    ipHash: string | null;
    succeeded: boolean;
    now?: Date;
  },
): Promise<void> {
  await database.insert(loginAttempts).values({
    email: input.email,
    ipHash: input.ipHash ?? null,
    succeeded: input.succeeded,
    attemptedAt: input.now ?? new Date(),
  });
}
