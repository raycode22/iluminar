import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { ingestionRateLimitWindows } from "@/server/db/schema";
import * as schema from "@/server/db/schema";
import { getIngestionWindow } from "@/modules/ingestion/rate-limit";

export const GLOBAL_INGESTION_REQUEST_LIMIT_PER_HOUR = 120;

type Database = PostgresJsDatabase<typeof schema>;

class ReservationDenied extends Error {}

async function reserveBucket(
  transaction: Parameters<Parameters<Database["transaction"]>[0]>[0],
  bucketKey: string,
  windowStart: Date,
  limit: number,
): Promise<boolean> {
  const reserved = await transaction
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
  return reserved.length > 0;
}

export async function reserveIngestionRequest(
  database: Database,
  endpointId: string,
  sourceLimit: number,
  options: { now?: Date; globalLimit?: number } = {},
): Promise<boolean> {
  const now = options.now ?? new Date();
  const windowStart = getIngestionWindow(now, 3600);
  const globalLimit =
    options.globalLimit ?? GLOBAL_INGESTION_REQUEST_LIMIT_PER_HOUR;

  try {
    await database.transaction(async (transaction) => {
      if (
        !(await reserveBucket(
          transaction,
          "global:ingestion",
          windowStart,
          globalLimit,
        ))
      ) {
        throw new ReservationDenied();
      }
      if (
        !(await reserveBucket(
          transaction,
          `source:${endpointId}`,
          windowStart,
          sourceLimit,
        ))
      ) {
        throw new ReservationDenied();
      }
    });
    return true;
  } catch (error) {
    if (error instanceof ReservationDenied) return false;
    throw error;
  }
}
