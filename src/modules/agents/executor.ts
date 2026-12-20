import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/server/db";
import {
  agentDefinitions,
  agentTasks,
  agentTaskAttempts,
  agentUsageRecords,
  auditEvents,
} from "@/server/db/schema";
import {
  ModelInvocationError,
  type ModelProvider,
} from "@/modules/agents/model";
import { getTaskType } from "@/modules/agents/task-types";
import {
  classifyAgentError,
  isRetryable,
  retryDelayMs,
  type AgentTaskStatus,
} from "@/modules/agents/task-states";
import {
  evaluateUsageLimits,
  type AgentUsageLimits,
} from "@/modules/agents/usage-limits";

function hashLease(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function startOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export async function submitAgentTask(input: {
  taskType: string;
  agentKey: string;
  input: unknown;
  correlationId: string;
  priority?: number;
  maxAttempts?: number;
  executionTimeoutSeconds?: number;
  idempotencyKey?: string;
}) {
  const taskType = getTaskType(input.taskType);
  const parsedInput = taskType.inputSchema.parse(input.input) as Record<
    string,
    unknown
  >;
  const [agent] = await db
    .select()
    .from(agentDefinitions)
    .where(
      and(
        eq(agentDefinitions.agentKey, input.agentKey),
        eq(agentDefinitions.active, true),
      ),
    )
    .orderBy(desc(agentDefinitions.version))
    .limit(1);
  if (!agent) throw new Error("No active agent definition matches that key");

  const [task] = await db
    .insert(agentTasks)
    .values({
      taskType: input.taskType,
      agentId: agent.id,
      input: parsedInput,
      status: "queued",
      queuedAt: new Date(),
      priority: input.priority ?? 0,
      maxAttempts: input.maxAttempts ?? 3,
      executionTimeoutSeconds: input.executionTimeoutSeconds ?? 60,
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    })
    .onConflictDoNothing({ target: agentTasks.idempotencyKey })
    .returning();
  if (task) {
    await db.insert(auditEvents).values({
      actorUserId: null,
      action: "agent.task.submitted",
      targetType: "agent_task",
      targetId: task.id,
      metadata: { taskType: input.taskType, agentKey: input.agentKey },
    });
    return { task, created: true };
  }
  const [existing] = await db
    .select()
    .from(agentTasks)
    .where(eq(agentTasks.idempotencyKey, input.idempotencyKey ?? ""))
    .limit(1);
  if (!existing)
    throw new Error("Idempotent agent task could not be retrieved");
  return { task: existing, created: false };
}

export async function recoverAbandonedTasks(now = new Date()): Promise<number> {
  const candidates = await db
    .select({
      id: agentTasks.id,
      retryCount: agentTasks.retryCount,
      maxAttempts: agentTasks.maxAttempts,
    })
    .from(agentTasks)
    .where(
      and(
        eq(agentTasks.status, "running"),
        lte(agentTasks.leaseExpiresAt, now),
      ),
    )
    .limit(50);
  for (const candidate of candidates) {
    const exhausted = candidate.retryCount >= candidate.maxAttempts;
    await db
      .update(agentTasks)
      .set({
        status: exhausted ? "failed" : "retry_wait",
        availableAt: now,
        leaseTokenHash: null,
        leaseExpiresAt: null,
        errorCategory: "timeout",
        errorMessage: "Execution lease expired; task recovered",
        updatedAt: now,
      })
      .where(
        and(
          eq(agentTasks.id, candidate.id),
          eq(agentTasks.status, "running"),
          lte(agentTasks.leaseExpiresAt, now),
        ),
      );
  }
  return candidates.length;
}

export async function claimAgentTask(options: {
  now?: Date;
  leaseSeconds?: number;
  agentKey?: string;
}) {
  const now = options.now ?? new Date();
  const leaseToken = randomBytes(32).toString("base64url");
  const leaseExpiresAt = new Date(
    now.getTime() + (options.leaseSeconds ?? 120) * 1000,
  );
  return db.transaction(async (transaction) => {
    const [candidate] = await transaction
      .select({ task: agentTasks, agentKey: agentDefinitions.agentKey })
      .from(agentTasks)
      .innerJoin(agentDefinitions, eq(agentTasks.agentId, agentDefinitions.id))
      .where(
        and(
          inArray(agentTasks.status, ["queued", "retry_wait"]),
          lte(agentTasks.availableAt, now),
          options.agentKey
            ? eq(agentDefinitions.agentKey, options.agentKey)
            : undefined,
        ),
      )
      .orderBy(desc(agentTasks.priority), asc(agentTasks.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!candidate) return null;
    if (candidate.task.leaseExpiresAt && candidate.task.leaseExpiresAt > now) {
      return null;
    }
    const [claimed] = await transaction
      .update(agentTasks)
      .set({
        status: "running",
        startedAt: candidate.task.startedAt ?? now,
        leaseTokenHash: hashLease(leaseToken),
        leaseExpiresAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(agentTasks.id, candidate.task.id),
          inArray(agentTasks.status, ["queued", "retry_wait"]),
        ),
      )
      .returning();
    return claimed
      ? { task: claimed, leaseToken, agentKey: candidate.agentKey }
      : null;
  });
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const withoutFence = trimmed.startsWith("```")
    ? trimmed.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "")
    : trimmed;
  return JSON.parse(withoutFence);
}

export async function executeAgentTask(input: {
  taskId: string;
  leaseToken: string;
  model: ModelProvider;
  limits: AgentUsageLimits;
  modelTimeoutSeconds?: number;
  now?: Date;
}): Promise<{ status: AgentTaskStatus; reason?: string }> {
  const now = input.now ?? new Date();
  const [row] = await db
    .select({ task: agentTasks, agent: agentDefinitions })
    .from(agentTasks)
    .innerJoin(agentDefinitions, eq(agentTasks.agentId, agentDefinitions.id))
    .where(eq(agentTasks.id, input.taskId))
    .limit(1);
  if (!row) throw new Error("Agent task was not found");
  if (
    row.task.status !== "running" ||
    row.task.leaseTokenHash !== hashLease(input.leaseToken)
  ) {
    throw new Error("Agent task lease is not current");
  }
  if (!row.agent.active) throw new Error("Agent definition is inactive");

  const taskType = getTaskType(row.task.taskType);
  const parsedInput = taskType.inputSchema.parse(row.task.input);
  const [{ value: attemptCount }] = await db
    .select({ value: count() })
    .from(agentTaskAttempts)
    .where(eq(agentTaskAttempts.taskId, input.taskId));

  let requests = Number(attemptCount);
  let validationIssues = "";
  while (requests < input.limits.maxRequestsPerTask) {
    const [current] = await db
      .select()
      .from(agentTasks)
      .where(eq(agentTasks.id, input.taskId))
      .limit(1);
    if (!current) throw new Error("Agent task was deleted");
    if (current.cancellationRequestedAt) {
      await finalize(input, "cancelled", "Cancellation requested");
      return { status: "cancelled" };
    }

    const prompt = validationIssues
      ? `${taskType.prompt(parsedInput as never)}\n\nYour previous output was invalid: ${validationIssues}\nReturn corrected JSON only.`
      : taskType.prompt(parsedInput as never);
    const [{ requestsToday, tokensToday }] = await db
      .select({
        requestsToday: sql<number>`coalesce(sum(${agentUsageRecords.requestCount}), 0)`,
        tokensToday: sql<number>`coalesce(sum(${agentUsageRecords.totalTokens}), 0)`,
      })
      .from(agentUsageRecords)
      .where(gte(agentUsageRecords.recordedAt, startOfUtcDay(now)));
    const decision = evaluateUsageLimits(
      input.limits,
      {
        requestsForTask: requests,
        requestsToday: Number(requestsToday),
        tokensToday: Number(tokensToday),
        concurrentCalls: 0,
      },
      {
        tokens: Math.ceil(prompt.length / 4) + input.limits.maxOutputTokens,
        outputTokens: input.limits.maxOutputTokens,
      },
    );
    if (!decision.allowed) {
      const quotaRelated = /daily|request limit/i.test(decision.reason);
      await finalize(
        input,
        quotaRelated ? "quota_exhausted" : "failed",
        decision.reason,
      );
      return {
        status: quotaRelated ? "quota_exhausted" : "failed",
        reason: decision.reason,
      };
    }

    const attemptNumber = requests + 1;
    const startedAt = new Date();
    try {
      const result = await input.model.generate({
        systemInstruction: taskType.systemInstruction,
        prompt,
        maxOutputTokens: input.limits.maxOutputTokens,
        signal: AbortSignal.timeout(
          Math.min(
            row.task.executionTimeoutSeconds,
            input.modelTimeoutSeconds ?? 30,
          ) * 1000,
        ),
      });
      const durationMs = Date.now() - startedAt.getTime();
      await db.insert(agentUsageRecords).values({
        provider: result.provider,
        modelIdentifier: result.modelIdentifier,
        taskId: input.taskId,
        agentId: row.agent.id,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        totalTokens: result.usage.totalTokens,
        cachedTokens: result.usage.cachedTokens,
        requestCount: 1,
        durationMs,
        estimatedCostMicros: 0,
      });

      let parsedOutput: unknown;
      let validationError = "";
      try {
        parsedOutput = extractJson(result.text);
      } catch {
        validationError = "Response was not valid JSON.";
      }
      const outputCheck = validationError
        ? null
        : taskType.outputSchema.safeParse(parsedOutput);
      if (!outputCheck || !outputCheck.success) {
        validationError =
          validationError ||
          (outputCheck && !outputCheck.success
            ? outputCheck.error.issues
                .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
                .join("; ")
            : "Invalid output");
        await db.insert(agentTaskAttempts).values({
          taskId: input.taskId,
          agentId: row.agent.id,
          attemptNumber,
          modelProvider: result.provider,
          modelIdentifier: result.modelIdentifier,
          endedAt: new Date(),
          resultStatus: "validation_failed",
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.totalTokens,
          cachedTokens: result.usage.cachedTokens,
          requestMetadata: { taskType: row.task.taskType },
          responseMetadata: result.metadata,
          errorCategory: "validation_failed",
          retryDecision: "repair",
          durationMs,
        });
        requests += 1;
        validationIssues = validationError;
        continue;
      }

      await db.transaction(async (transaction) => {
        const [updated] = await transaction
          .update(agentTasks)
          .set({
            status: "succeeded",
            output: outputCheck.data as Record<string, unknown>,
            completedAt: new Date(),
            leaseTokenHash: null,
            leaseExpiresAt: null,
            retryCount: requests + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(agentTasks.id, input.taskId),
              eq(agentTasks.status, "running"),
              eq(agentTasks.leaseTokenHash, hashLease(input.leaseToken)),
            ),
          )
          .returning({ id: agentTasks.id });
        if (!updated) throw new Error("Agent task lease is no longer current");
        await transaction.insert(agentTaskAttempts).values({
          taskId: input.taskId,
          agentId: row.agent.id,
          attemptNumber,
          modelProvider: result.provider,
          modelIdentifier: result.modelIdentifier,
          endedAt: new Date(),
          resultStatus: "succeeded",
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.totalTokens,
          cachedTokens: result.usage.cachedTokens,
          requestMetadata: { taskType: row.task.taskType },
          responseMetadata: result.metadata,
          retryDecision: "none",
          durationMs,
        });
        await transaction.insert(auditEvents).values({
          actorUserId: null,
          action: "agent.task.succeeded",
          targetType: "agent_task",
          targetId: input.taskId,
          metadata: {
            agentKey: row.agent.agentKey,
            attemptNumber,
            modelIdentifier: result.modelIdentifier,
          },
        });
      });
      return { status: "succeeded" };
    } catch (error) {
      const durationMs = Date.now() - startedAt.getTime();
      const modelError = error instanceof ModelInvocationError ? error : null;
      const category = classifyAgentError({
        category: modelError?.category,
        httpStatus: modelError?.httpStatus,
        errorCode: error instanceof Error ? error.name : undefined,
      });
      const retryable = isRetryable(category);
      const attemptsLeft = requests + 1 < row.task.maxAttempts;
      await db.insert(agentTaskAttempts).values({
        taskId: input.taskId,
        agentId: row.agent.id,
        attemptNumber,
        modelProvider: input.model.provider,
        modelIdentifier: input.model.modelIdentifier,
        endedAt: new Date(),
        resultStatus: "failed",
        requestMetadata: { taskType: row.task.taskType },
        responseMetadata: {},
        errorCategory: category,
        retryDecision: retryable && attemptsLeft ? "retry" : "stop",
        durationMs,
      });
      if (retryable && attemptsLeft) {
        const availableAt = new Date(
          now.getTime() +
            retryDelayMs(attemptNumber, Math.random(), {
              retryAfterSeconds: modelError?.retryAfterSeconds,
            }),
        );
        await db
          .update(agentTasks)
          .set({
            status: "retry_wait",
            availableAt,
            leaseTokenHash: null,
            leaseExpiresAt: null,
            retryCount: attemptNumber,
            errorCategory: category,
            errorMessage: modelError?.message ?? "Model invocation failed",
            updatedAt: new Date(),
          })
          .where(eq(agentTasks.id, input.taskId));
        return { status: "retry_wait", reason: category };
      }
      await finalize(
        input,
        category === "rate_limited" || category === "quota_exhausted"
          ? "quota_exhausted"
          : "failed",
        modelError?.message ?? "Model invocation failed",
        category,
      );
      return {
        status:
          category === "rate_limited" || category === "quota_exhausted"
            ? "quota_exhausted"
            : "failed",
        reason: category,
      };
    }
  }

  await finalize(input, "failed", "Maximum request attempts reached");
  return { status: "failed", reason: "attempts_exhausted" };
}

async function finalize(
  input: { taskId: string; leaseToken: string },
  status: "failed" | "cancelled" | "quota_exhausted" | "retry_wait",
  reason: string,
  category?: string,
): Promise<void> {
  await db
    .update(agentTasks)
    .set({
      status,
      failedAt: ["failed", "quota_exhausted"].includes(status)
        ? new Date()
        : null,
      errorMessage: reason.slice(0, 2000),
      errorCategory: category,
      leaseTokenHash: null,
      leaseExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(agentTasks.id, input.taskId),
        eq(agentTasks.leaseTokenHash, hashLease(input.leaseToken)),
      ),
    );
}

export async function cancelAgentTask(taskId: string): Promise<boolean> {
  const [task] = await db
    .select({ status: agentTasks.status })
    .from(agentTasks)
    .where(eq(agentTasks.id, taskId))
    .limit(1);
  if (!task) return false;
  if (task.status === "running") {
    await db
      .update(agentTasks)
      .set({ cancellationRequestedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(agentTasks.id, taskId), eq(agentTasks.status, "running")));
    return true;
  }
  if (
    !["pending", "queued", "retry_wait", "quota_exhausted"].includes(
      task.status,
    )
  ) {
    return false;
  }
  await db
    .update(agentTasks)
    .set({
      status: "cancelled",
      cancellationRequestedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(agentTasks.id, taskId));
  return true;
}
