import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItemRevisions,
  ingestionDuplicateDecisions,
} from "@/server/db/schema";
import { apiError, handleApiError } from "@/server/api";
import { getRealArticle } from "@/modules/articles/queries";

export async function GET(
  _request: Request,
  context: { params: Promise<{ articleId: string }> },
) {
  try {
    const { articleId } = z
      .object({ articleId: z.string().uuid() })
      .parse(await context.params);
    const row = await getRealArticle(articleId);
    if (!row) return apiError(404, "NOT_FOUND", "Article was not found");
    const [revisions, duplicateDecisions] = await Promise.all([
      db
        .select()
        .from(contentItemRevisions)
        .where(eq(contentItemRevisions.contentItemId, articleId))
        .orderBy(desc(contentItemRevisions.observedAt))
        .limit(50),
      db
        .select()
        .from(ingestionDuplicateDecisions)
        .where(eq(ingestionDuplicateDecisions.contentItemId, articleId))
        .orderBy(desc(ingestionDuplicateDecisions.createdAt))
        .limit(50),
    ]);
    return Response.json({
      data: { ...row, revisions, duplicateDecisions },
      disclosure: {
        dataKind: "real_ingested_record",
        note: "Metadata, permitted excerpt, and original publisher link only; full article text is not stored.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
