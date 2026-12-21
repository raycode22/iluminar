import { stderr, stdout } from "node:process";
import postgres from "postgres";
import { z } from "zod";
import { hashPassword } from "../src/modules/auth/password.ts";
import { readConfirmedPassword, readLine } from "./admin-prompts.ts";

const emailSchema = z.string().trim().email().max(320);
const displayNameSchema = z.string().trim().min(1).max(200);
const passwordSchema = z.string().min(12).max(1024);

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL must be configured in the ignored .env file");
  }

  const email = emailSchema.parse(
    (await readLine("Administrator email: ")).toLowerCase(),
  );
  const displayName = displayNameSchema.parse(
    await readLine("Administrator display name: "),
  );
  const password = passwordSchema.parse(await readConfirmedPassword());
  const credentials = await hashPassword(password);
  const client = postgres(databaseUrl, { max: 1, prepare: false });

  try {
    await client.begin(async (transaction) => {
      await transaction`SET LOCAL lock_timeout = '10s'`;
      await transaction`SELECT pg_advisory_xact_lock(hashtextextended('iluminar-admin-bootstrap', 0))`;
      const existing = await transaction`
        SELECT id FROM users WHERE role = 'administrator' LIMIT 1
      `;
      if (existing.length > 0) {
        throw new Error(
          "Administrator bootstrap is already complete; use the local recovery procedure",
        );
      }

      const [user] = await transaction`
        INSERT INTO users (email, display_name, password_hash, password_salt, role)
        VALUES (${email}, ${displayName}, ${credentials.hash}, ${credentials.salt}, 'administrator')
        RETURNING id
      `;
      await transaction`
        INSERT INTO audit_events (actor_user_id, action, target_type, target_id, metadata)
        VALUES (
          NULL,
          'admin.bootstrap',
          'user',
          ${user.id},
          ${JSON.stringify({ method: "local-one-time-cli" })}::jsonb
        )
      `;
    });
  } finally {
    await client.end();
  }

  stdout.write(
    "Initial administrator created. Sign in through the application.\n",
  );
}

main().catch((error: unknown) => {
  stderr.write(
    `${error instanceof Error ? error.message : "Administrator bootstrap failed"}\n`,
  );
  process.exitCode = 1;
});
