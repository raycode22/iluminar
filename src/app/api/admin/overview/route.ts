import { and, count, gt, gte, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, sessions, users } from "@/server/db/schema";
import { handleApiError, requireAdministratorApi } from "@/server/api";

/** Bounded Control Center summary; no rows or personal data are returned. */
export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const now = new Date();
    const [usersByRole, [activeSessions], [recentAuditEvents]] =
      await Promise.all([
        db
          .select({ role: users.role, value: count() })
          .from(users)
          .groupBy(users.role),
        db
          .select({ value: count() })
          .from(sessions)
          .where(and(isNull(sessions.revokedAt), gt(sessions.expiresAt, now))),
        db
          .select({ value: count() })
          .from(auditEvents)
          .where(
            gte(
              auditEvents.createdAt,
              new Date(now.getTime() - 24 * 60 * 60 * 1000),
            ),
          ),
      ]);

    const byRole: Record<string, number> = {};
    let totalUsers = 0;
    for (const row of usersByRole) {
      const value = Number(row.value);
      byRole[row.role] = value;
      totalUsers += value;
    }

    return Response.json({
      data: {
        users: { total: totalUsers, byRole },
        sessions: { active: Number(activeSessions?.value ?? 0) },
        auditEvents: { last24Hours: Number(recentAuditEvents?.value ?? 0) },
      },
      generatedAt: now.toISOString(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
