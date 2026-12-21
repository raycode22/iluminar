import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { NextResponse } from "next/server";
import { ingestionRateLimitWindows } from "@/server/db/schema";
import * as schema from "@/server/db/schema";
import { apiError } from "@/server/api";
import { clientAddressHash } from "@/modules/auth/session";

type Database = PostgresJsDatabase<typeof schema>;

/**
 * Conservative budget for anonymous directory reads. The generic bucket table
 * is shared with ingestion reservations, so each caller uses its own prefix.
 */
export const PUBLIC_DIRECTORY_LIMIT_PER_MINUTE = 60;
export const PUBLIC_READER_LIMIT_PER_MINUTE = 120;
export const PUBLIC_DIRECTORY_WINDOW_SECONDS = 60;
/** Account mutations are cheap but still bounded per subject and action. */
export const ACCOUNT_MUTATION_LIMIT_PER_MINUTE = 30;

/** Hash the client address; callers without one are not bucketed. */
export function publicClientKey(request: Request): string | null {
  return clientAddressHash(request) ?? null;
}

export function rateLimitWindowStart(now: Date, windowSeconds: number): Date {
  const seconds = Math.floor(now.getTime() / 1000);
  return new Date(Math.floor(seconds / windowSeconds) * windowSeconds * 1000);
}

export function rateLimitRetryAfterSeconds(
  windowStart: Date,
  windowSeconds: number,
  now: Date,
): number {
  const remaining =
    windowStart.getTime() + windowSeconds * 1000 - now.getTime();
  return Math.max(1, Math.ceil(remaining / 1000));
}

export async function reservePublicRead(
  database: Database,
  bucketKey: string,
  options: {
    limit?: number;
    now?: Date;
    windowSeconds?: number;
  } = {},
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? PUBLIC_DIRECTORY_LIMIT_PER_MINUTE;
  const windowSeconds =
    options.windowSeconds ?? PUBLIC_DIRECTORY_WINDOW_SECONDS;
  const windowStart = rateLimitWindowStart(now, windowSeconds);

  const [reserved] = await database
    .insert(ingestionRateLimitWindows)
    .values({ bucketKey, windowStart, requestCount: 1 })
    .onConflictDoUpdate({
      target: [
        ingestionRateLimitWindows.bucketKey,
        ingestionRateLimitWindows.windowStart,
      ],
      set: {
        requestCount: sql`${ingestionRateLimitWindows.requestCount} + 1`,
      },
      setWhere: sql`${ingestionRateLimitWindows.requestCount} < ${limit}`,
    })
    .returning({ requestCount: ingestionRateLimitWindows.requestCount });

  return reserved
    ? { allowed: true, retryAfterSeconds: 0 }
    : {
        allowed: false,
        retryAfterSeconds: rateLimitRetryAfterSeconds(
          windowStart,
          windowSeconds,
          now,
        ),
      };
}

/**
 * Rate limits an authenticated account mutation (or an anonymous one keyed by
 * hashed client address). Returns a ready 429 with a bounded Retry-After, or
 * null when the request may proceed.
 */
export async function enforceAccountMutationLimit(
  database: Database,
  subject: string,
  action: string,
  options: { limit?: number } = {},
): Promise<NextResponse | null> {
  const budget = await reservePublicRead(
    database,
    `account:${action}:${subject}`,
    {
      limit: options.limit ?? ACCOUNT_MUTATION_LIMIT_PER_MINUTE,
    },
  );
  if (budget.allowed) return null;
  const response = apiError(
    429,
    "RATE_LIMITED",
    "Too many requests. Try again later.",
  );
  response.headers.set("retry-after", String(budget.retryAfterSeconds));
  return response;
}

/**
 * Single entry point for public GET rate limiting. Returns a ready 429
 * response with a bounded Retry-After, or null when the request may proceed.
 * A request without a client address is allowed without a bucket.
 */
export async function enforcePublicReadLimit(
  database: Database,
  request: Request,
  bucketPrefix: string,
  options: { limit?: number } = {},
): Promise<NextResponse | null> {
  const clientKey = publicClientKey(request);
  if (!clientKey) return null;
  const budget = await reservePublicRead(
    database,
    `${bucketPrefix}:${clientKey}`,
    { limit: options.limit ?? PUBLIC_READER_LIMIT_PER_MINUTE },
  );
  if (budget.allowed) return null;
  const response = apiError(
    429,
    "RATE_LIMITED",
    "Too many requests. Try again later.",
  );
  response.headers.set("retry-after", String(budget.retryAfterSeconds));
  return response;
}
