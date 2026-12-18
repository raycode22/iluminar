import { and, isNull, lte, or, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { sourceEndpoints } from "@/server/db/schema";
import { requirePermission, handleApiError } from "@/server/api";
import { createIngestionScheduleContract } from "@/modules/ingestion/schedule";

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "ingestion.run");
  if (!authorization.ok) return authorization.response;
  try {
    const now = new Date();
    const rows = await db
      .select({
        id: sourceEndpoints.id,
        url: sourceEndpoints.url,
        pollIntervalSeconds: sourceEndpoints.pollIntervalSeconds,
      })
      .from(sourceEndpoints)
      .where(
        and(
          eq(sourceEndpoints.status, "active"),
          eq(sourceEndpoints.validationStatus, "validated"),
          eq(sourceEndpoints.termsReviewed, true),
          or(
            isNull(sourceEndpoints.nextPollAt),
            lte(sourceEndpoints.nextPollAt, now),
          ),
        ),
      )
      .limit(100);
    const data = rows.map((row) =>
      createIngestionScheduleContract(row.id, now, row.pollIntervalSeconds),
    );
    return Response.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
