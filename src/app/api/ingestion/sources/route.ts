import { z } from "zod";
import { count, desc } from "drizzle-orm";
import { db } from "@/server/db";
import { sourceEndpoints } from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { normalizeSourceFeedConfig } from "@/modules/ingestion/source-config";
import { registerRssSource } from "@/modules/source-operations/registration";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
    });
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select()
        .from(sourceEndpoints)
        .orderBy(desc(sourceEndpoints.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(sourceEndpoints),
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
    const config = normalizeSourceFeedConfig(await request.json());
    const result = await registerRssSource(db, config);
    if (result.kind === "conflict") {
      return apiError(
        409,
        "SOURCE_URL_CONFLICT",
        "This endpoint URL is already registered to another source entity",
      );
    }
    if (result.kind === "duplicate") {
      return Response.json(
        { data: result.row, duplicate: true },
        { status: 200 },
      );
    }
    const row = result.row;
    await recordAuditEvent(
      request,
      authorization.user.id,
      "source.register",
      "source_endpoint",
      row.id,
      { endpointType: "rss_atom" },
    );
    return Response.json({ data: row }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
