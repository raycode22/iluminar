import { z } from "zod";
import { count, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import { entities, entityRelationships } from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z
    .enum([
      "verified",
      "attributed",
      "disputed",
      "alleged",
      "historical",
      "unknown",
    ])
    .optional(),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      status: url.searchParams.get("status") ?? undefined,
    });
    const where = query.status
      ? eq(entityRelationships.status, query.status)
      : undefined;
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          relationship: entityRelationships,
          subjectName: entities.canonicalName,
        })
        .from(entityRelationships)
        .innerJoin(
          entities,
          eq(entityRelationships.subjectEntityId, entities.id),
        )
        .where(where)
        .orderBy(desc(entityRelationships.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(entityRelationships).where(where),
    ]);
    const relatedIds = rows.map((row) => row.relationship.relatedEntityId);
    const related = relatedIds.length
      ? await db
          .select({ id: entities.id, name: entities.canonicalName })
          .from(entities)
          .where(inArray(entities.id, relatedIds))
      : [];
    const relatedNames = new Map(related.map((row) => [row.id, row.name]));
    return Response.json({
      data: rows.map((row) => ({
        ...row.relationship,
        subjectName: row.subjectName,
        relatedName: relatedNames.get(row.relationship.relatedEntityId) ?? null,
      })),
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
