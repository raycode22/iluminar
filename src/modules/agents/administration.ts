import { and, count, desc, eq, gte, ilike, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  agentAutonomyLevelEnum,
  agentDefinitions,
  agentTaskAttempts,
  agentTaskStatusEnum,
  agentTasks,
  auditEvents,
  users,
} from "@/server/db/schema";
import { readDailyModelUsage } from "@/modules/agents/executor";
import { taskCategories, type ModelTaskCategory } from "@/modules/agents/model";
import { resolveModelAssignment } from "@/modules/agents/model-routing";

/**
 * Known capability vocabulary for agent definitions. It mirrors the
 * application's existing permission strings plus model invocation.
 */
export const agentCapabilityRegistry = [
  "model.invoke",
  "content.read",
  "editorial.propose",
  "editorial.mutate",
  "sources.manage",
  "ingestion.run",
  "users.manage",
] as const;

export type AgentCapability = (typeof agentCapabilityRegistry)[number];
export const agentAutonomyLevels = agentAutonomyLevelEnum.enumValues;
export type AgentAutonomyLevel = (typeof agentAutonomyLevels)[number];

export type AgentAdministrationSummary = {
  generatedAt: Date;
  definitionsByActiveState: {
    source: "agent_definitions.active";
    timeWindow: "as of generatedAt";
    active: number;
    inactive: number;
    total: number;
  };
  tasksByStatus: {
    source: "agent_tasks.status";
    timeWindow: "all time";
    byStatus: Record<string, number>;
    total: number;
  };
  attemptsLast24Hours: {
    source: "agent_task_attempts.started_at";
    timeWindow: "last 24 hours";
    count: number;
  };
  usageToday: {
    source: "agent_usage_records.recorded_at";
    timeWindow: "current UTC day";
    requests: number;
    tokens: number;
  };
  failedTasksLast24Hours: {
    source: "agent_tasks.failed_at";
    timeWindow: "last 24 hours";
    count: number;
  };
  queuedTaskCount: {
    source: "agent_tasks.status";
    timeWindow: "as of generatedAt";
    queued: number;
    retryWait: number;
    total: number;
  };
};

export async function getAgentAdministrationSummary(
  now = new Date(),
): Promise<AgentAdministrationSummary> {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [
    activeRows,
    taskStatusRows,
    attemptRows,
    failedRows,
    queuedRows,
    usage,
  ] = await Promise.all([
    db
      .select({ active: agentDefinitions.active, value: count() })
      .from(agentDefinitions)
      .groupBy(agentDefinitions.active),
    db
      .select({ status: agentTasks.status, value: count() })
      .from(agentTasks)
      .groupBy(agentTasks.status),
    db
      .select({ value: count() })
      .from(agentTaskAttempts)
      .where(gte(agentTaskAttempts.startedAt, cutoff)),
    db
      .select({ value: count() })
      .from(agentTasks)
      .where(
        and(eq(agentTasks.status, "failed"), gte(agentTasks.failedAt, cutoff)),
      ),
    db
      .select({ status: agentTasks.status, value: count() })
      .from(agentTasks)
      .where(inArray(agentTasks.status, ["queued", "retry_wait"]))
      .groupBy(agentTasks.status),
    readDailyModelUsage(now),
  ]);
  const byStatus: Record<string, number> = Object.fromEntries(
    agentTaskStatusEnum.enumValues.map((status) => [status, 0]),
  );
  for (const row of taskStatusRows) byStatus[row.status] = Number(row.value);
  const active = Number(activeRows.find((row) => row.active)?.value ?? 0);
  const inactive = Number(activeRows.find((row) => !row.active)?.value ?? 0);
  const queued = Number(
    queuedRows.find((row) => row.status === "queued")?.value ?? 0,
  );
  const retryWait = Number(
    queuedRows.find((row) => row.status === "retry_wait")?.value ?? 0,
  );
  return {
    generatedAt: now,
    definitionsByActiveState: {
      source: "agent_definitions.active",
      timeWindow: "as of generatedAt",
      active,
      inactive,
      total: active + inactive,
    },
    tasksByStatus: {
      source: "agent_tasks.status",
      timeWindow: "all time",
      byStatus,
      total: taskStatusRows.reduce((sum, row) => sum + Number(row.value), 0),
    },
    attemptsLast24Hours: {
      source: "agent_task_attempts.started_at",
      timeWindow: "last 24 hours",
      count: Number(attemptRows[0]?.value ?? 0),
    },
    usageToday: {
      source: "agent_usage_records.recorded_at",
      timeWindow: "current UTC day",
      requests: usage.requestsToday,
      tokens: usage.tokensToday,
    },
    failedTasksLast24Hours: {
      source: "agent_tasks.failed_at",
      timeWindow: "last 24 hours",
      count: Number(failedRows[0]?.value ?? 0),
    },
    queuedTaskCount: {
      source: "agent_tasks.status",
      timeWindow: "as of generatedAt",
      queued,
      retryWait,
      total: queued + retryWait,
    },
  };
}

export type AgentDefinitionAdministrationEntry = {
  id: string;
  agentKey: string;
  name: string;
  role: string;
  version: string;
  active: boolean;
  autonomyLevel: AgentAutonomyLevel;
  allowedCapabilities: string[];
  allowedTools: string[];
  modelConfigSummary: {
    taskCategory: string | null;
    keys: string[];
  };
  permissionScopeSummary: {
    entryCount: number;
    keys: string[];
  };
  createdAt: Date;
  updatedAt: Date;
};

/** Explicit projection; permission scope is summarized, never returned raw. */
export async function listAgentDefinitionsForAdministration(): Promise<
  AgentDefinitionAdministrationEntry[]
> {
  const rows = await db
    .select({
      id: agentDefinitions.id,
      agentKey: agentDefinitions.agentKey,
      name: agentDefinitions.name,
      role: agentDefinitions.role,
      version: agentDefinitions.version,
      active: agentDefinitions.active,
      autonomyLevel: agentDefinitions.autonomyLevel,
      allowedCapabilities: agentDefinitions.allowedCapabilities,
      allowedTools: agentDefinitions.allowedTools,
      permissionScope: agentDefinitions.permissionScope,
      modelConfig: agentDefinitions.modelConfig,
      createdAt: agentDefinitions.createdAt,
      updatedAt: agentDefinitions.updatedAt,
    })
    .from(agentDefinitions)
    .orderBy(desc(agentDefinitions.updatedAt), desc(agentDefinitions.id));
  return rows.map((row) => ({
    id: row.id,
    agentKey: row.agentKey,
    name: row.name,
    role: row.role,
    version: row.version,
    active: row.active,
    autonomyLevel: row.autonomyLevel,
    allowedCapabilities: row.allowedCapabilities,
    allowedTools: row.allowedTools,
    modelConfigSummary: {
      taskCategory:
        typeof row.modelConfig.taskCategory === "string"
          ? row.modelConfig.taskCategory
          : null,
      keys: Object.keys(row.modelConfig),
    },
    permissionScopeSummary: {
      entryCount: Object.keys(row.permissionScope).length,
      keys: Object.keys(row.permissionScope),
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

const listTasksInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
  status: z.enum(agentTaskStatusEnum.enumValues).optional(),
  agentKey: z.string().trim().min(1).max(80).optional(),
  taskType: z.string().trim().min(1).max(120).optional(),
});

export type ListAgentTasksInput = z.input<typeof listTasksInputSchema>;

export type AgentTaskAdministrationEntry = {
  id: string;
  taskType: string;
  agentId: string;
  agentKey: string;
  agentName: string;
  status: string;
  priority: number;
  attemptCount: number;
  maxAttempts: number;
  retryCount: number;
  lastErrorCategory: string | null;
  createdAt: Date;
  availableAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  failedAt: Date | null;
  cancellationRequestedAt: Date | null;
};

export type AgentTaskAdministrationList = {
  page: number;
  pageSize: number;
  total: number;
  rows: AgentTaskAdministrationEntry[];
};

/** Task projection: no input/output payloads, lease hashes, or model metadata. */
export async function listAgentTasksForAdministration(
  input: ListAgentTasksInput = {},
): Promise<AgentTaskAdministrationList> {
  const parsed = listTasksInputSchema.parse(input);
  const conditions = [];
  if (parsed.status) conditions.push(eq(agentTasks.status, parsed.status));
  if (parsed.agentKey)
    conditions.push(eq(agentDefinitions.agentKey, parsed.agentKey));
  if (parsed.taskType)
    conditions.push(ilike(agentTasks.taskType, `%${parsed.taskType}%`));
  const where = conditions.length ? and(...conditions) : undefined;
  const offset = (parsed.page - 1) * parsed.pageSize;
  const base = db
    .select({ task: agentTasks, agent: agentDefinitions })
    .from(agentTasks)
    .innerJoin(agentDefinitions, eq(agentTasks.agentId, agentDefinitions.id));
  const [taskRows, [{ value: total }]] = await Promise.all([
    base
      .where(where)
      .orderBy(desc(agentTasks.createdAt), desc(agentTasks.id))
      .limit(parsed.pageSize)
      .offset(offset),
    db
      .select({ value: count() })
      .from(agentTasks)
      .innerJoin(agentDefinitions, eq(agentTasks.agentId, agentDefinitions.id))
      .where(where),
  ]);
  const attemptCounts =
    taskRows.length > 0
      ? await db
          .select({ taskId: agentTaskAttempts.taskId, value: count() })
          .from(agentTaskAttempts)
          .where(
            inArray(
              agentTaskAttempts.taskId,
              taskRows.map((row) => row.task.id),
            ),
          )
          .groupBy(agentTaskAttempts.taskId)
      : [];
  const attemptByTask = new Map(
    attemptCounts.map((row) => [row.taskId, Number(row.value)]),
  );
  return {
    page: parsed.page,
    pageSize: parsed.pageSize,
    total: Number(total),
    rows: taskRows.map(({ task, agent }) => ({
      id: task.id,
      taskType: task.taskType,
      agentId: agent.id,
      agentKey: agent.agentKey,
      agentName: agent.name,
      status: task.status,
      priority: task.priority,
      attemptCount: attemptByTask.get(task.id) ?? 0,
      maxAttempts: task.maxAttempts,
      retryCount: task.retryCount,
      lastErrorCategory: task.errorCategory,
      createdAt: task.createdAt,
      availableAt: task.availableAt,
      startedAt: task.startedAt,
      completedAt: task.completedAt,
      failedAt: task.failedAt,
      cancellationRequestedAt: task.cancellationRequestedAt,
    })),
  };
}

export class AgentAdministrationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "not_found"
      | "actor_not_administrator"
      | "invalid_capability"
      | "model_assignment_required"
      | "model_assignment_unsupported",
  ) {
    super(message);
    this.name = "AgentAdministrationError";
  }
}

export type AgentDefinitionSettingsInput = {
  agentId: string;
  active: boolean;
  autonomyLevel: AgentAutonomyLevel;
  allowedCapabilities: string[];
  allowedTools: string[];
  actorUserId: string;
  rationale: string;
};

export type AgentDefinitionSettingsResult = {
  agentId: string;
  agentKey: string;
  previous: {
    active: boolean;
    autonomyLevel: AgentAutonomyLevel;
    allowedCapabilities: string[];
    allowedTools: string[];
  };
  next: {
    active: boolean;
    autonomyLevel: AgentAutonomyLevel;
    allowedCapabilities: string[];
    allowedTools: string[];
  };
  changed: boolean;
};

const actorSchema = z.string().uuid();
const rationaleSchema = z.string().trim().min(10).max(1000);
const capabilitiesSchema = z
  .array(z.enum(agentCapabilityRegistry))
  .max(50)
  .refine((values) => new Set(values).size === values.length, {
    message: "Capabilities must be unique",
  });
const toolsSchema = z
  .array(z.string().trim().min(1).max(120))
  .max(50)
  .refine((values) => new Set(values).size === values.length, {
    message: "Tools must be unique",
  });

async function requireAdministrator(userId: string) {
  const [actor] = await db
    .select({ id: users.id, role: users.role, status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!actor || actor.role !== "administrator" || actor.status !== "active") {
    throw new AgentAdministrationError(
      "Only an active administrator can change agent definitions",
      "actor_not_administrator",
    );
  }
  return actor;
}

export async function validateActivationRouting(
  modelConfig: Record<string, unknown>,
) {
  const taskCategory = modelConfig.taskCategory;
  if (
    typeof taskCategory !== "string" ||
    !(taskCategories as readonly string[]).includes(taskCategory)
  ) {
    throw new AgentAdministrationError(
      "Activation requires modelConfig.taskCategory with a resolvable model assignment",
      "model_assignment_required",
    );
  }
  try {
    await resolveModelAssignment(taskCategory as ModelTaskCategory);
  } catch (error) {
    throw new AgentAdministrationError(
      `Activation refused: model assignment for ${taskCategory} is unsupported (${error instanceof Error ? error.message : "unknown error"})`,
      "model_assignment_unsupported",
    );
  }
}

async function mutateAgentDefinition(input: {
  agentId: string;
  actorUserId: string;
  rationale: string;
  activationRequested: boolean;
  mutate: (current: {
    active: boolean;
    autonomyLevel: AgentAutonomyLevel;
    allowedCapabilities: string[];
    allowedTools: string[];
    modelConfig: Record<string, unknown>;
  }) => {
    active: boolean;
    autonomyLevel: AgentAutonomyLevel;
    allowedCapabilities: string[];
    allowedTools: string[];
  };
}): Promise<AgentDefinitionSettingsResult> {
  const agentId = z.string().uuid().parse(input.agentId);
  const actorUserId = actorSchema.parse(input.actorUserId);
  const rationale = rationaleSchema.parse(input.rationale);
  await requireAdministrator(actorUserId);
  // Routing reads the configuration through the global connection, so it must
  // run before this transaction holds the single pooled connection.
  if (input.activationRequested) {
    const [preview] = await db
      .select({ modelConfig: agentDefinitions.modelConfig })
      .from(agentDefinitions)
      .where(eq(agentDefinitions.id, agentId))
      .limit(1);
    if (!preview) {
      throw new AgentAdministrationError(
        "Agent definition was not found",
        "not_found",
      );
    }
    await validateActivationRouting(preview.modelConfig);
  }
  return db.transaction(async (transaction) => {
    const [agent] = await transaction
      .select({
        id: agentDefinitions.id,
        agentKey: agentDefinitions.agentKey,
        active: agentDefinitions.active,
        autonomyLevel: agentDefinitions.autonomyLevel,
        allowedCapabilities: agentDefinitions.allowedCapabilities,
        allowedTools: agentDefinitions.allowedTools,
        modelConfig: agentDefinitions.modelConfig,
      })
      .from(agentDefinitions)
      .where(eq(agentDefinitions.id, agentId))
      .limit(1)
      .for("update");
    if (!agent) {
      throw new AgentAdministrationError(
        "Agent definition was not found",
        "not_found",
      );
    }
    const next = input.mutate(agent);
    const changed =
      agent.active !== next.active ||
      agent.autonomyLevel !== next.autonomyLevel ||
      JSON.stringify(agent.allowedCapabilities) !==
        JSON.stringify(next.allowedCapabilities) ||
      JSON.stringify(agent.allowedTools) !== JSON.stringify(next.allowedTools);
    if (!changed) {
      return {
        agentId: agent.id,
        agentKey: agent.agentKey,
        previous: {
          active: agent.active,
          autonomyLevel: agent.autonomyLevel,
          allowedCapabilities: agent.allowedCapabilities,
          allowedTools: agent.allowedTools,
        },
        next: {
          active: next.active,
          autonomyLevel: next.autonomyLevel,
          allowedCapabilities: next.allowedCapabilities,
          allowedTools: next.allowedTools,
        },
        changed: false,
      };
    }
    await transaction
      .update(agentDefinitions)
      .set({
        active: next.active,
        autonomyLevel: next.autonomyLevel,
        allowedCapabilities: next.allowedCapabilities,
        allowedTools: next.allowedTools,
        updatedAt: new Date(),
      })
      .where(eq(agentDefinitions.id, agent.id));
    await transaction.insert(auditEvents).values({
      actorUserId,
      action: "agent.definition_settings_updated",
      targetType: "agent_definition",
      targetId: agent.id,
      metadata: {
        agentKey: agent.agentKey,
        rationale,
        previousActive: agent.active,
        active: next.active,
        previousAutonomyLevel: agent.autonomyLevel,
        autonomyLevel: next.autonomyLevel,
        previousAllowedCapabilities: agent.allowedCapabilities,
        allowedCapabilities: next.allowedCapabilities,
        previousAllowedTools: agent.allowedTools,
        allowedTools: next.allowedTools,
      },
    });
    return {
      agentId: agent.id,
      agentKey: agent.agentKey,
      previous: {
        active: agent.active,
        autonomyLevel: agent.autonomyLevel,
        allowedCapabilities: agent.allowedCapabilities,
        allowedTools: agent.allowedTools,
      },
      next: {
        active: next.active,
        autonomyLevel: next.autonomyLevel,
        allowedCapabilities: next.allowedCapabilities,
        allowedTools: next.allowedTools,
      },
      changed: true,
    };
  });
}

/** Validated, audited definition change; the actor must be an administrator. */
export async function applyAgentDefinitionSettings(
  input: AgentDefinitionSettingsInput,
): Promise<AgentDefinitionSettingsResult> {
  const autonomyLevel = z.enum(agentAutonomyLevels).parse(input.autonomyLevel);
  const allowedCapabilities = capabilitiesSchema.parse(
    input.allowedCapabilities,
  );
  const allowedTools = toolsSchema.parse(input.allowedTools);
  return mutateAgentDefinition({
    agentId: input.agentId,
    actorUserId: input.actorUserId,
    rationale: input.rationale,
    activationRequested: z.boolean().parse(input.active),
    mutate: () => ({
      active: z.boolean().parse(input.active),
      autonomyLevel,
      allowedCapabilities,
      allowedTools,
    }),
  });
}

export async function pauseAgentDefinition(input: {
  agentId: string;
  actorUserId: string;
  rationale: string;
}): Promise<AgentDefinitionSettingsResult> {
  return mutateAgentDefinition({
    ...input,
    activationRequested: false,
    mutate: (current) => ({ ...current, active: false }),
  });
}

export async function resumeAgentDefinition(input: {
  agentId: string;
  actorUserId: string;
  rationale: string;
}): Promise<AgentDefinitionSettingsResult> {
  return mutateAgentDefinition({
    ...input,
    activationRequested: true,
    mutate: (current) => ({ ...current, active: true }),
  });
}
