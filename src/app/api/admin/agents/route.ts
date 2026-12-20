import { count, desc, eq, gte, inArray, sum } from "drizzle-orm";
import { db } from "@/server/db";
import {
  agentDefinitions,
  agentTasks,
  agentUsageRecords,
} from "@/server/db/schema";
import { getConfigurationValue } from "@/modules/configuration/settings";
import { agentSummaryProjection } from "@/modules/auth/agent-administration";
import { handleApiError, requireAdministratorApi } from "@/server/api";

const USAGE_WINDOW_HOURS = 24;
const QUEUE_STATUSES = ["pending", "queued", "running", "retry_wait"] as const;

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const now = new Date();
    const usageStart = new Date(
      now.getTime() - USAGE_WINDOW_HOURS * 60 * 60 * 1000,
    );
    const [definitions, routing, usage, queue, failed] = await Promise.all([
      db
        .select(agentSummaryProjection)
        .from(agentDefinitions)
        .orderBy(
          desc(agentDefinitions.agentKey),
          desc(agentDefinitions.version),
        ),
      getConfigurationValue("ai.routing"),
      db
        .select({
          agentId: agentUsageRecords.agentId,
          requestCount: sum(agentUsageRecords.requestCount),
          inputTokens: sum(agentUsageRecords.inputTokens),
          outputTokens: sum(agentUsageRecords.outputTokens),
          totalTokens: sum(agentUsageRecords.totalTokens),
          estimatedCostMicros: sum(agentUsageRecords.estimatedCostMicros),
        })
        .from(agentUsageRecords)
        .where(gte(agentUsageRecords.recordedAt, usageStart))
        .groupBy(agentUsageRecords.agentId),
      db
        .select({
          agentId: agentTasks.agentId,
          status: agentTasks.status,
          value: count(),
        })
        .from(agentTasks)
        .where(inArray(agentTasks.status, [...QUEUE_STATUSES]))
        .groupBy(agentTasks.agentId, agentTasks.status),
      db
        .select({
          agentId: agentTasks.agentId,
          errorCategory: agentTasks.errorCategory,
          failedAt: agentTasks.failedAt,
        })
        .from(agentTasks)
        .where(eq(agentTasks.status, "failed"))
        .orderBy(desc(agentTasks.failedAt))
        .limit(200),
    ]);

    const usageByAgent = new Map(
      usage.map((row) => [
        row.agentId,
        {
          requestCount: Number(row.requestCount ?? 0),
          inputTokens: Number(row.inputTokens ?? 0),
          outputTokens: Number(row.outputTokens ?? 0),
          totalTokens: Number(row.totalTokens ?? 0),
          estimatedCostMicros: Number(row.estimatedCostMicros ?? 0),
        },
      ]),
    );
    const queueByAgent = new Map<string, Record<string, number>>();
    for (const row of queue) {
      if (!row.agentId) continue;
      const current = queueByAgent.get(row.agentId) ?? {};
      current[row.status] = Number(row.value);
      queueByAgent.set(row.agentId, current);
    }
    const lastErrorByAgent = new Map<string, string | null>();
    for (const row of failed) {
      if (!lastErrorByAgent.has(row.agentId)) {
        lastErrorByAgent.set(row.agentId, row.errorCategory);
      }
    }

    return Response.json({
      data: {
        // Safe projection only: no permission scopes, model config, or leases.
        definitions: definitions.map((agent) => ({
          ...agent,
          status: agent.active ? "active" : "paused",
          queue:
            queueByAgent.get(agent.id) ??
            Object.fromEntries(QUEUE_STATUSES.map((status) => [status, 0])),
          usageInWindow: usageByAgent.get(agent.id) ?? {
            requestCount: 0,
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            estimatedCostMicros: 0,
          },
          lastErrorCategory: lastErrorByAgent.get(agent.id) ?? null,
        })),
        // Routing is keyed by task type, not by agent; it is reported once.
        routing: {
          defaultProvider: routing.defaultProvider,
          defaultModel: routing.defaultModel,
          taskTypes: Object.keys(routing.tasks),
        },
        usageWindowHours: USAGE_WINDOW_HOURS,
        queueStatuses: QUEUE_STATUSES,
      },
      disclosure: {
        note: "Agent identities are separate from human users. Payloads, permission scopes, and lease hashes are never returned here.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
