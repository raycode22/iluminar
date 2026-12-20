import { z } from "zod";
import { count, desc } from "drizzle-orm";
import { db } from "@/server/db";
import { storyClusters } from "@/server/db/schema";
import { handleApiError } from "@/server/api";
import { enforcePublicReadLimit } from "@/modules/auth/request-rate-limit";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: Request) {
  try {
    const limited = await enforcePublicReadLimit(
      db,
      request,
      "public-reader-stories",
    );
    if (limited) return limited;
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
    });
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          id: storyClusters.id,
          title: storyClusters.title,
          summary: storyClusters.summary,
          status: storyClusters.status,
          topicTags: storyClusters.topicTags,
          locationTags: storyClusters.locationTags,
          startedAt: storyClusters.startedAt,
          endedAt: storyClusters.endedAt,
          reviewStatus: storyClusters.reviewStatus,
          methodVersion: storyClusters.methodVersion,
        })
        .from(storyClusters)
        .orderBy(desc(storyClusters.id))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(storyClusters),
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
