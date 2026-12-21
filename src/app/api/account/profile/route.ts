import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, users } from "@/server/db/schema";
import {
  accountProfileProjection,
  updateAccountProfileSchema,
} from "@/modules/auth/account";
import { enforceAccountMutationLimit } from "@/modules/auth/request-rate-limit";
import { clientAddressHash, getSession } from "@/modules/auth/session";
import {
  apiError,
  handleApiError,
  readJsonBody,
  validateMutationOrigin,
} from "@/server/api";

export async function GET(request: Request) {
  const user = await getSession(request);
  if (!user) {
    return apiError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  try {
    const [row] = await db
      .select(accountProfileProjection)
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);
    if (!row) {
      return apiError(401, "UNAUTHENTICATED", "Authentication is required");
    }
    return Response.json({ data: row });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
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
      "profile",
    );
    if (limited) return limited;

    const body = updateAccountProfileSchema.parse(await readJsonBody(request));
    const updated = await db.transaction(async (transaction) => {
      const [target] = await transaction
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1)
        .for("update");
      if (!target) return null;
      const [row] = await transaction
        .update(users)
        .set({ displayName: body.displayName, updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning(accountProfileProjection);
      await transaction.insert(auditEvents).values({
        actorUserId: user.id,
        action: "account.profile_updated",
        targetType: "user",
        targetId: user.id,
        metadata: {
          previousDisplayName: target.displayName,
          nextDisplayName: body.displayName,
        },
        ipHash: clientAddressHash(request),
      });
      return row;
    });
    if (!updated) {
      return apiError(401, "UNAUTHENTICATED", "Authentication is required");
    }
    return Response.json({ data: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
