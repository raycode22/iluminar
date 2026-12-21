import { stderr, stdout } from "node:process";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { hashPassword } from "../src/modules/auth/password.ts";
import { revokeUserSessions } from "../src/modules/auth/session.ts";
import { db, closeDatabase } from "../src/server/db/index.ts";
import { auditEvents, users } from "../src/server/db/schema.ts";
import { readConfirmedPassword, readLine } from "./admin-prompts.ts";

const emailSchema = z.string().trim().email().max(320);
const passwordSchema = z.string().min(12).max(1024);

async function main(): Promise<void> {
  const email = emailSchema.parse(
    (await readLine("Administrator email to recover: ")).toLowerCase(),
  );
  const password = passwordSchema.parse(await readConfirmedPassword());
  const credentials = await hashPassword(password);

  try {
    const revokedSessions = await db.transaction(async (transaction) => {
      await transaction.execute(sql`SET LOCAL lock_timeout = '10s'`);
      await transaction.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended('iluminar-admin-password-reset', 0))`,
      );
      const [user] = await transaction
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), eq(users.role, "administrator")))
        .limit(1)
        .for("update");
      if (!user) {
        throw new Error("No administrator account matches that email");
      }

      await transaction
        .update(users)
        .set({
          passwordHash: credentials.hash,
          passwordSalt: credentials.salt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      const { revoked } = await revokeUserSessions(user.id, {
        database: transaction,
      });
      await transaction.insert(auditEvents).values({
        actorUserId: null,
        action: "admin.password_reset",
        targetType: "user",
        targetId: user.id,
        metadata: { method: "local-recovery-cli", revokedSessions: revoked },
      });
      return revoked;
    });

    stdout.write(
      `Administrator password updated; ${revokedSessions} session(s) revoked.\n`,
    );
  } finally {
    await closeDatabase();
  }
}

main().catch((error: unknown) => {
  stderr.write(
    `${error instanceof Error ? error.message : "Administrator recovery failed"}\n`,
  );
  process.exitCode = 1;
});
