import { and, eq, lte } from "drizzle-orm";
import { db } from "@/server/db";
import { agentCallReservations } from "@/server/db/schema";

export type ModelCallReservation = {
  slot: number;
  holder: string;
  release: () => Promise<void>;
};

/**
 * Atomically reserves one of `maxConcurrent` PostgreSQL-backed model call
 * slots. Expired reservations from crashed workers are reclaimed first.
 * Competing workers insert into the same primary keys, so the database, not
 * process memory, is the single source of concurrency truth.
 */
export async function reserveModelCall(input: {
  holder: string;
  maxConcurrent: number;
  leaseSeconds: number;
  taskId?: string | null;
  now?: Date;
}): Promise<ModelCallReservation | null> {
  if (input.maxConcurrent < 1) return null;
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + input.leaseSeconds * 1000);

  return db.transaction(async (transaction) => {
    await transaction
      .delete(agentCallReservations)
      .where(lte(agentCallReservations.expiresAt, now));
    for (let slot = 1; slot <= input.maxConcurrent; slot += 1) {
      const [row] = await transaction
        .insert(agentCallReservations)
        .values({
          slot,
          holder: input.holder,
          taskId: input.taskId ?? null,
          acquiredAt: now,
          expiresAt,
        })
        .onConflictDoNothing()
        .returning({ slot: agentCallReservations.slot });
      if (row) {
        return {
          slot: row.slot,
          holder: input.holder,
          release: async () => {
            await db
              .delete(agentCallReservations)
              .where(
                and(
                  eq(agentCallReservations.slot, row.slot),
                  eq(agentCallReservations.holder, input.holder),
                ),
              );
          },
        };
      }
    }
    return null;
  });
}

export async function waitForModelCall(
  input: {
    holder: string;
    maxConcurrent: number;
    leaseSeconds: number;
    taskId?: string | null;
    waitMs?: number;
    pollMs?: number;
    now?: Date;
  },
  sleep: (milliseconds: number) => Promise<void> = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
): Promise<ModelCallReservation | null> {
  const deadline = Date.now() + (input.waitMs ?? 0);
  for (;;) {
    const reservation = await reserveModelCall(input);
    if (reservation) return reservation;
    if (Date.now() >= deadline) return null;
    await sleep(input.pollMs ?? 100);
  }
}

export async function withModelCallReservation<T>(
  input: {
    holder: string;
    maxConcurrent: number;
    leaseSeconds: number;
    taskId?: string | null;
    waitMs?: number;
  },
  operation: () => Promise<T>,
): Promise<{ reserved: true; value: T } | { reserved: false }> {
  const reservation = await waitForModelCall(input);
  if (!reservation) return { reserved: false };
  try {
    return { reserved: true, value: await operation() };
  } finally {
    await reservation.release();
  }
}
