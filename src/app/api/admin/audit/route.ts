import { and, count, desc, eq, gte, ilike, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  actorUserId: z.string().uuid().optional(),
  action: z.string().trim().max(120).optional(),
  targetType: z.string().trim().max(120).optional(),
  targetId: z.string().trim().max(300).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "users.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      actorUserId: url.searchParams.get("actorUserId") ?? undefined,
      action: url.searchParams.get("action") ?? undefined,
      targetType: url.searchParams.get("targetType") ?? undefined,
      targetId: url.searchParams.get("targetId") ?? undefined,
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
    });
    const filters = [
      query.actorUserId
        ? eq(auditEvents.actorUserId, query.actorUserId)
        : undefined,
      query.action ? ilike(auditEvents.action, `%${query.action}%`) : undefined,
      query.targetType
        ? eq(auditEvents.targetType, query.targetType)
        : undefined,
      query.targetId ? eq(auditEvents.targetId, query.targetId) : undefined,
      query.from ? gte(auditEvents.createdAt, new Date(query.from)) : undefined,
      query.to ? lte(auditEvents.createdAt, new Date(query.to)) : undefined,
    ].filter((value) => value !== undefined);
    const where = filters.length ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select()
        .from(auditEvents)
        .where(where)
        .orderBy(desc(auditEvents.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(auditEvents).where(where),
    ]);
    return Response.json({
      data: rows,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
