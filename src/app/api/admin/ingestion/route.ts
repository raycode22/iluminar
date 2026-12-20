import { and, count, eq, gte, lte, sum } from "drizzle-orm";
import { db } from "@/server/db";
import {
  ingestionJobs,
  ingestionRuns,
  sourceEndpoints,
} from "@/server/db/schema";
import { handleApiError, requireAdministratorApi } from "@/server/api";

const RECENT_WINDOW_HOURS = 24;

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const now = new Date();
    const recentStart = new Date(
      now.getTime() - RECENT_WINDOW_HOURS * 60 * 60 * 1000,
    );

    // Core's getIngestionOperationsSummary is not available in this
    // workspace; these are read-only counts with an explicit time window.
    const [endpointCounts, jobCounts, runCounts, runTotals, [dueJobs]] =
      await Promise.all([
        db
          .select({ status: sourceEndpoints.status, value: count() })
          .from(sourceEndpoints)
          .groupBy(sourceEndpoints.status),
        db
          .select({ status: ingestionJobs.status, value: count() })
          .from(ingestionJobs)
          .groupBy(ingestionJobs.status),
        db
          .select({ status: ingestionRuns.status, value: count() })
          .from(ingestionRuns)
          .where(gte(ingestionRuns.startedAt, recentStart))
          .groupBy(ingestionRuns.status),
        db
          .select({
            itemsCreated: sum(ingestionRuns.itemsCreated),
            itemsRejected: sum(ingestionRuns.itemsRejected),
            duplicatesFound: sum(ingestionRuns.duplicatesFound),
          })
          .from(ingestionRuns)
          .where(gte(ingestionRuns.startedAt, recentStart)),
        db
          .select({ value: count() })
          .from(ingestionJobs)
          .where(
            and(
              eq(ingestionJobs.status, "pending"),
              lte(ingestionJobs.availableAt, now),
            ),
          ),
      ]);

    const countBy = (
      rows: Array<{ status: string; value: unknown }>,
    ): Record<string, number> =>
      Object.fromEntries(rows.map((row) => [row.status, Number(row.value)]));
    const endpointsByStatus = countBy(endpointCounts);
    const jobsByStatus = countBy(jobCounts);
    const runsByStatus = countBy(runCounts);

    return Response.json({
      data: {
        generatedAt: now.toISOString(),
        windows: {
          recentHours: RECENT_WINDOW_HOURS,
          recentStart: recentStart.toISOString(),
        },
        sources: {
          total: Object.values(endpointsByStatus).reduce(
            (total, value) => total + value,
            0,
          ),
          byStatus: endpointsByStatus,
        },
        jobs: {
          byStatus: jobsByStatus,
          due: Number(dueJobs?.value ?? 0),
        },
        runs: {
          recent: {
            total: Object.values(runsByStatus).reduce(
              (total, value) => total + value,
              0,
            ),
            byStatus: runsByStatus,
            itemsCreated: Number(runTotals[0]?.itemsCreated ?? 0),
            itemsRejected: Number(runTotals[0]?.itemsRejected ?? 0),
            duplicatesFound: Number(runTotals[0]?.duplicatesFound ?? 0),
          },
        },
        relatedApis: {
          runs: "/api/ingestion/runs",
          rejected: "/api/ingestion/rejected",
          failed: "/api/admin/ingestion/failed",
        },
        summarySource: "local_operational_tables",
        note: "Counts are read-only and limited to the stated time window; no content or credentials are returned.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
