import { z } from "zod";
import { and, count, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, users } from "@/server/db/schema";
import { revokeUserSessions } from "@/modules/auth/session";
import {
  userIdParamsSchema,
  userStatusSchema,
  removesLastActiveAdministrator,
} from "@/modules/auth/user-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const statusChangeSchema = z
  .object({
    status: userStatusSchema,
    rationale: z.string().trim().min(10).max(3000),
  })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { userId } = userIdParamsSchema.parse(await context.params);
    const body = statusChangeSchema.parse(await request.json());

    const result = await db.transaction(async (transaction) => {
      const [target] = await transaction
        .select({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          status: users.status,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
        .for("update");
      if (!target) return { kind: "not_found" as const };
      if (target.status === body.status) {
        return { kind: "unchanged" as const };
      }
      if (
        target.status === "active" &&
        target.role === "administrator" &&
        body.status !== "active"
      ) {
        const [{ value: activeAdministrators }] = await transaction
          .select({ value: count() })
          .from(users)
          .where(
            and(eq(users.role, "administrator"), eq(users.status, "active")),
          );
        if (
          removesLastActiveAdministrator({
            activeAdministrators: Number(activeAdministrators),
            targetRole: target.role,
            targetStatus: target.status,
            nextStatus: body.status,
          })
        ) {
          return { kind: "last_administrator" as const };
        }
      }

      const [updated] = await transaction
        .update(users)
        .set({ status: body.status, updatedAt: new Date() })
        .where(eq(users.id, userId))
        .returning({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          status: users.status,
        });
      // Any non-active status must stop existing cookies from authenticating.
      const revokedSessions =
        body.status === "active"
          ? 0
          : (await revokeUserSessions(userId, { database: transaction }))
              .revoked;
      await transaction.insert(auditEvents).values({
        actorUserId: authorization.user.id,
        action: "user.status_changed",
        targetType: "user",
        targetId: userId,
        metadata: {
          previousStatus: target.status,
          nextStatus: body.status,
          rationale: body.rationale,
          revokedSessions,
          selfChange: authorization.user.id === userId,
        },
      });
      return { kind: "updated" as const, user: updated, revokedSessions };
    });

    if (result.kind === "not_found") {
      return apiError(404, "NOT_FOUND", "User was not found");
    }
    if (result.kind === "unchanged") {
      return apiError(
        409,
        "NO_STATUS_CHANGE",
        "The requested status matches the current status",
      );
    }
    if (result.kind === "last_administrator") {
      return apiError(
        409,
        "LAST_ADMINISTRATOR",
        "The last active administrator cannot be deactivated",
      );
    }
    return Response.json({
      data: { ...result.user, revokedSessions: result.revokedSessions },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
