import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { verifyPassword } from "@/modules/auth/password";

export type CurrentPasswordCheck = "valid" | "invalid" | "missing";

/**
 * Verifies the signed-in user's current password inside the auth module so
 * route handlers never project credential columns themselves.
 */
export async function checkCurrentPassword(
  userId: string,
  password: string,
): Promise<CurrentPasswordCheck> {
  const [account] = await db
    .select({
      passwordHash: users.passwordHash,
      passwordSalt: users.passwordSalt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!account) return "missing";
  const matches = await verifyPassword(
    password,
    account.passwordSalt,
    account.passwordHash,
  );
  return matches ? "valid" : "invalid";
}
