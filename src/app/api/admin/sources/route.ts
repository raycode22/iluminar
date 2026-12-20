import { z } from "zod";
import { and, count, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/server/db";
import { entities, sourceEndpoints } from "@/server/db/schema";
import { handleApiError, requireAdministratorApi } from "@/server/api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).default(""),
  status: z.enum(["active", "inactive", "suspended"]).optional(),
  validationStatus: z
    .enum(["unvalidated", "under_review", "validated", "rejected", "suspended"])
    .optional(),
});

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      search: url.searchParams.get("search") ?? "",
      status: url.searchParams.get("status") ?? undefined,
      validationStatus: url.searchParams.get("validationStatus") ?? undefined,
    });

    const filters = [];
    if (query.search) {
      const pattern = `%${query.search}%`;
      filters.push(
        or(
          ilike(entities.canonicalName, pattern),
          ilike(sourceEndpoints.url, pattern),
        ),
      );
    }
    if (query.status) filters.push(eq(sourceEndpoints.status, query.status));
    if (query.validationStatus) {
      filters.push(
        eq(sourceEndpoints.validationStatus, query.validationStatus),
      );
    }
    const where = filters.length ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          id: sourceEndpoints.id,
          ownerEntityId: sourceEndpoints.ownerEntityId,
          ownerName: entities.canonicalName,
          platform: sourceEndpoints.platform,
          endpointType: sourceEndpoints.endpointType,
          url: sourceEndpoints.url,
          status: sourceEndpoints.status,
          validationStatus: sourceEndpoints.validationStatus,
          termsReviewed: sourceEndpoints.termsReviewed,
          pollIntervalSeconds: sourceEndpoints.pollIntervalSeconds,
          lastPolledAt: sourceEndpoints.lastPolledAt,
          nextPollAt: sourceEndpoints.nextPollAt,
          deactivatedAt: sourceEndpoints.deactivatedAt,
          robotsDirective: sourceEndpoints.robotsDirective,
          feedVerificationStatus: sourceEndpoints.feedVerificationStatus,
          feedLastCheckedAt: sourceEndpoints.feedLastCheckedAt,
          feedLastSuccessfulAt: sourceEndpoints.feedLastSuccessfulAt,
          feedLastError: sourceEndpoints.feedLastError,
          language: sourceEndpoints.language,
          geographicCoverage: sourceEndpoints.geographicCoverage,
        })
        .from(sourceEndpoints)
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
        .where(where)
        .orderBy(desc(sourceEndpoints.createdAt), desc(sourceEndpoints.id))
        .limit(query.pageSize)
        .offset(offset),
      db
        .select({ value: count() })
        .from(sourceEndpoints)
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
        .where(where),
    ]);

    return Response.json({
      data: rows.map((row) => ({
        ...row,
        active: row.status === "active" && row.deactivatedAt === null,
        schedulable:
          row.status === "active" &&
          row.deactivatedAt === null &&
          row.validationStatus === "validated" &&
          row.termsReviewed,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total: Number(total),
        totalPages: Math.ceil(Number(total) / query.pageSize),
      },
      scheduler: {
        source: "local_source_endpoints",
        // Core's listSchedulableSources is not available in this workspace.
        note: "Schedulable fields are projected from source_endpoints; private metadata and parser payloads are withheld.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
