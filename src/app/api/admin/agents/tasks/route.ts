import { z } from "zod";
import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  agentDefinitions,
  agentTaskStatusEnum,
  agentTasks,
} from "@/server/db/schema";
import { redactSensitive } from "@/modules/agents/redaction";
import { handleApiError, requireAdministratorApi } from "@/server/api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(agentTaskStatusEnum.enumValues).optional(),
  agentId: z.string().uuid().optional(),
  taskType: z.string().trim().max(120).optional(),
  includePayload: z.enum(["true", "false"]).default("false"),
});

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      status: url.searchParams.get("status") ?? undefined,
      agentId: url.searchParams.get("agentId") ?? undefined,
      taskType: url.searchParams.get("taskType") ?? undefined,
      includePayload: url.searchParams.get("includePayload") ?? "false",
    });
    const includePayload = query.includePayload === "true";
    const filters = [
      query.status ? eq(agentTasks.status, query.status) : undefined,
      query.agentId ? eq(agentTasks.agentId, query.agentId) : undefined,
      query.taskType ? eq(agentTasks.taskType, query.taskType) : undefined,
    ].filter((value) => value !== undefined);
    const where = filters.length ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          id: agentTasks.id,
          taskType: agentTasks.taskType,
          agentId: agentTasks.agentId,
          agentKey: agentDefinitions.agentKey,
          agentName: agentDefinitions.name,
          status: agentTasks.status,
          priority: agentTasks.priority,
          retryCount: agentTasks.retryCount,
          maxAttempts: agentTasks.maxAttempts,
          correlationId: agentTasks.correlationId,
          createdAt: agentTasks.createdAt,
          queuedAt: agentTasks.queuedAt,
          availableAt: agentTasks.availableAt,
          startedAt: agentTasks.startedAt,
          completedAt: agentTasks.completedAt,
          failedAt: agentTasks.failedAt,
          errorCategory: agentTasks.errorCategory,
          ...(includePayload
            ? { input: agentTasks.input, output: agentTasks.output }
            : {}),
        })
        .from(agentTasks)
        .innerJoin(
          agentDefinitions,
          eq(agentTasks.agentId, agentDefinitions.id),
        )
        .where(where)
        .orderBy(desc(agentTasks.createdAt), desc(agentTasks.id))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(agentTasks).where(where),
    ]);

    return Response.json({
      data: rows.map((row) =>
        includePayload
          ? {
              ...row,
              input: redactSensitive("input" in row ? row.input : undefined),
              output: redactSensitive("output" in row ? row.output : undefined),
            }
          : row,
      ),
      payloadIncluded: includePayload,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total: Number(total),
        totalPages: Math.ceil(Number(total) / query.pageSize),
      },
      note: "Lease hashes, execution metadata, and idempotency keys are never returned. Payloads are redacted when explicitly requested.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
