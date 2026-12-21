import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, users } from "@/server/db/schema";
import { changeAccountPasswordSchema } from "@/modules/auth/account";
import { checkCurrentPassword } from "@/modules/auth/account-credentials";
import { hashPassword } from "@/modules/auth/password";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import {
  clientAddressHash,
  getSession,
  revokeOtherUserSessions,
} from "@/modules/auth/session";
import { apiError, handleApiError, validateMutationOrigin } from "@/server/api";

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const user = await getSession(request);
  if (!user) {
    return apiError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  try {
    const limited = await enforceAccountMutationLimit(
      db,
      `user:${user.id}`,
      "password",
    );
    if (limited) return limited;

    const body = changeAccountPasswordSchema.parse(await request.json());
    const current = await checkCurrentPassword(user.id, body.currentPassword);
    if (current === "missing") {
      return apiError(401, "UNAUTHENTICATED", "Authentication is required");
    }
    if (current === "invalid") {
      return apiError(
        400,
        "INVALID_CURRENT_PASSWORD",
        "Current password is invalid",
      );
    }
    if (body.newPassword === body.currentPassword) {
      return apiError(
        400,
        "PASSWORD_UNCHANGED",
        "The new password must differ from the current password",
      );
    }

    const credentials = await hashPassword(body.newPassword);
    const revokedSessions = await db.transaction(async (transaction) => {
      await transaction
        .update(users)
        .set({
          passwordHash: credentials.hash,
          passwordSalt: credentials.salt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));
      const { revoked } = await revokeOtherUserSessions(request, user.id, {
        database: transaction,
      });
      // The password itself is never recorded, only the security effect.
      await transaction.insert(auditEvents).values({
        actorUserId: user.id,
        action: "account.password_changed",
        targetType: "user",
        targetId: user.id,
        metadata: { revokedSessions: revoked },
        ipHash: clientAddressHash(request),
      });
      return revoked;
    });
    return Response.json({ data: { changed: true, revokedSessions } });
  } catch (error) {
    return handleApiError(error);
  }
}
