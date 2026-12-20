import { z } from "zod";
import { and, count, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, users } from "@/server/db/schema";
import {
  userRoleSchema,
  userIdParamsSchema,
  userSummaryProjection,
  removesLastActiveAdministrator,
} from "@/modules/auth/user-administration";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const roleChangeSchema = z
  .object({
    role: userRoleSchema,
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
    const body = roleChangeSchema.parse(await request.json());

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
      if (target.role === body.role) return { kind: "unchanged" as const };
      if (
        target.role === "administrator" &&
        target.status === "active" &&
        body.role !== "administrator"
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
            nextRole: body.role,
          })
        ) {
          return { kind: "last_administrator" as const };
        }
      }

      const [updated] = await transaction
        .update(users)
        .set({ role: body.role, updatedAt: new Date() })
        .where(eq(users.id, userId))
        .returning(userSummaryProjection);
      await transaction.insert(auditEvents).values({
        actorUserId: authorization.user.id,
        action: "user.role_changed",
        targetType: "user",
        targetId: userId,
        metadata: {
          previousRole: target.role,
          nextRole: body.role,
          rationale: body.rationale,
          selfChange: authorization.user.id === userId,
        },
      });
      return { kind: "updated" as const, user: updated };
    });

    if (result.kind === "not_found") {
      return apiError(404, "NOT_FOUND", "User was not found");
    }
    if (result.kind === "unchanged") {
      return apiError(
        409,
        "NO_ROLE_CHANGE",
        "The requested role matches the current role",
      );
    }
    if (result.kind === "last_administrator") {
      return apiError(
        409,
        "LAST_ADMINISTRATOR",
        "The last active administrator cannot lose the administrator role",
      );
    }
    return Response.json({ data: result.user });
  } catch (error) {
    return handleApiError(error);
  }
}
