import { z } from "zod";
import { count, desc, ilike } from "drizzle-orm";
import { db } from "@/server/db";
import { entities } from "@/server/db/schema";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { enforcePublicReadLimit } from "@/modules/auth/request-rate-limit";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
});

const createEntitySchema = z.object({
  entityType: z.enum([
    "organization",
    "publisher",
    "newsroom",
    "program",
    "podcast",
    "creator",
    "channel",
    "agency",
    "company",
    "political_actor",
    "institution",
    "other",
  ]),
  canonicalName: z.string().trim().min(1).max(300),
  aliases: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
  metadata: z.record(z.string(), z.unknown()).default({}),
});

export async function GET(request: Request) {
  try {
    const limited = await enforcePublicReadLimit(
      db,
      request,
      "public-reader-entities",
    );
    if (limited) return limited;
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      search: url.searchParams.get("search") ?? undefined,
    });
    const offset = (query.page - 1) * query.pageSize;
    const search = query.search?.trim();
    const where = search
      ? ilike(entities.canonicalName, `%${search}%`)
      : undefined;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          id: entities.id,
          canonicalName: entities.canonicalName,
          entityType: entities.entityType,
          aliases: entities.aliases,
          canonicalDomain: entities.canonicalDomain,
          publicDocumentationUrl: entities.publicDocumentationUrl,
        })
        .from(entities)
        .where(where)
        .orderBy(desc(entities.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(entities).where(where),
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

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const body = createEntitySchema.parse(await request.json());
    const [row] = await db.insert(entities).values(body).returning();
    await recordAuditEvent(
      request,
      authorization.user.id,
      "entity.create",
      "entity",
      row.id,
      { entityType: body.entityType },
    );
    return Response.json({ data: row }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
