import { z } from "zod";
import { desc, count } from "drizzle-orm";
import { db } from "@/server/db";
import { contentItems } from "@/server/db/schema";
import { handleApiError } from "@/server/api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: Request) {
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
        .from(contentItems)
        .orderBy(desc(contentItems.collectedAt))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(contentItems),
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
