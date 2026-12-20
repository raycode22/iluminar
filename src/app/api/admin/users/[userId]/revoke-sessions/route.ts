import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { revokeUserSessions } from "@/modules/auth/session";
import { userIdParamsSchema } from "@/modules/auth/user-administration";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const revokeSchema = z
  .object({ rationale: z.string().trim().min(10).max(3000) })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { userId } = userIdParamsSchema.parse(await context.params);
    const body = revokeSchema.parse(await request.json());
    const [target] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!target) return apiError(404, "NOT_FOUND", "User was not found");

    const { revoked } = await revokeUserSessions(userId);
    await recordAuditEvent(
      request,
      authorization.user.id,
      "user.sessions_revoked",
      "user",
      userId,
      { revoked, rationale: body.rationale },
    );
    return Response.json({ data: { userId, revoked } });
  } catch (error) {
    return handleApiError(error);
  }
}
