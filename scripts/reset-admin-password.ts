import { stderr, stdout } from "node:process";
import postgres from "postgres";
import { z } from "zod";
import { hashPassword } from "../src/modules/auth/password.ts";
import { readConfirmedPassword, readLine } from "./admin-prompts.ts";

const emailSchema = z.string().trim().email().max(320);
const passwordSchema = z.string().min(12).max(1024);

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL must be configured in the ignored .env file");
  }

  const email = emailSchema.parse(
    (await readLine("Administrator email to recover: ")).toLowerCase(),
  );
  const password = passwordSchema.parse(await readConfirmedPassword());
  const credentials = await hashPassword(password);
  const client = postgres(databaseUrl, { max: 1, prepare: false });

  try {
    await client.begin(async (transaction) => {
      await transaction`SELECT pg_advisory_xact_lock(hashtext('iluminar-admin-password-reset'))`;
      const [user] = await transaction`
        SELECT id FROM users
        WHERE email = ${email} AND role = 'administrator'
        LIMIT 1
        FOR UPDATE
      `;
      if (!user) {
        throw new Error("No administrator account matches that email");
      }

      await transaction`
        UPDATE users
        SET password_hash = ${credentials.hash},
            password_salt = ${credentials.salt},
            updated_at = now()
        WHERE id = ${user.id}
      `;
      const revokedSessions = await transaction`
        UPDATE sessions
        SET revoked_at = now()
        WHERE user_id = ${user.id} AND revoked_at IS NULL
        RETURNING id
      `;
      await transaction`
        INSERT INTO audit_events (actor_user_id, action, target_type, target_id, metadata)
        VALUES (
          NULL,
          'admin.password_reset',
          'user',
          ${user.id},
          ${JSON.stringify({
            method: "local-recovery-cli",
            revokedSessions: revokedSessions.length,
          })}::jsonb
        )
      `;
    });
  } finally {
    await client.end();
  }

  stdout.write(
    "Administrator password updated; all of that account's sessions were revoked.\n",
  );
}

main().catch((error: unknown) => {
  stderr.write(
    `${error instanceof Error ? error.message : "Administrator recovery failed"}\n`,
  );
  process.exitCode = 1;
});
