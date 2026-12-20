import { createHash, randomBytes } from "node:crypto";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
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
  type ModelResult,
} from "@/modules/agents/model";
import { getTaskType } from "@/modules/agents/task-types";
import {
  assertTransition,
  canTransition,
  classifyAgentError,
  isRetryable,
  retryDelayMs,
  type AgentErrorCategory,
  type AgentTaskStatus,
} from "@/modules/agents/task-states";
import {
  evaluateUsageLimits,
  type AgentUsageLimits,
} from "@/modules/agents/usage-limits";
import { waitForModelCall } from "@/modules/agents/concurrency";

function hashLease(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function startOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/**
 * Daily model usage across every agent and framing call. Providers do not
 * always report a total, so missing totals fall back to the sum of the token
 * counts that were reported; otherwise the daily budget could be bypassed.
 */
export async function readDailyModelUsage(
  now = new Date(),
): Promise<{ requestsToday: number; tokensToday: number }> {
  const [row] = await db
    .select({
      requestsToday: sql<number>`coalesce(sum(${agentUsageRecords.requestCount}), 0)`,
      tokensToday: sql<number>`coalesce(sum(coalesce(${agentUsageRecords.totalTokens}, coalesce(${agentUsageRecords.inputTokens}, 0) + coalesce(${agentUsageRecords.outputTokens}, 0))), 0)`,
    })
    .from(agentUsageRecords)
    .where(gte(agentUsageRecords.recordedAt, startOfUtcDay(now)));
  return {
    requestsToday: Number(row?.requestsToday ?? 0),
    tokensToday: Number(row?.tokensToday ?? 0),
  };
}

type TaskMutation = {
  availableAt?: Date;
  output?: Record<string, unknown>;
  completedAt?: Date | null;
  failedAt?: Date | null;
  retryCount?: number;
  errorCategory?: string | null;
  errorMessage?: string | null;
  cancellationRequestedAt?: Date | null;
};

/**
 * Applies a task state change only when the caller still holds the lease and
 * the task is still in the expected state. Every lease-holding mutation goes
 * through this fence.
 */
async function transitionTask(input: {
  taskId: string;
  leaseToken: string;
  from: AgentTaskStatus;
  to: AgentTaskStatus;
  mutation?: TaskMutation;
  now?: Date;
}): Promise<boolean> {
  assertTransition(input.from, input.to);
  const now = input.now ?? new Date();
  const leavesRunning = input.from === "running";
  const [updated] = await db
    .update(agentTasks)
    .set({
      status: input.to,
      updatedAt: now,
      ...(leavesRunning ? { leaseTokenHash: null, leaseExpiresAt: null } : {}),
      ...input.mutation,
    })
    .where(
      and(
        eq(agentTasks.id, input.taskId),
        eq(agentTasks.status, input.from),
        eq(agentTasks.leaseTokenHash, hashLease(input.leaseToken)),
      ),
    )
    .returning({ id: agentTasks.id });
  return Boolean(updated);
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
  initiatedByUserId?: string | null;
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
      actorUserId: input.initiatedByUserId ?? null,
      action: "agent.task.submitted",
      targetType: "agent_task",
      targetId: task.id,
      metadata: {
        taskType: input.taskType,
        agentKey: input.agentKey,
        initiatingPrincipal: input.initiatedByUserId ? "user" : "system",
      },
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
      cancellationRequestedAt: agentTasks.cancellationRequestedAt,
    })
    .from(agentTasks)
    .where(
      and(
        eq(agentTasks.status, "running"),
        lte(agentTasks.leaseExpiresAt, now),
      ),
    )
    .limit(50);
  let recovered = 0;
  for (const candidate of candidates) {
    const cancelled = Boolean(candidate.cancellationRequestedAt);
    const exhausted = candidate.retryCount >= candidate.maxAttempts;
    const target: AgentTaskStatus = cancelled
      ? "cancelled"
      : exhausted
        ? "failed"
        : "retry_wait";
    assertTransition("running", target);
    const [updated] = await db
      .update(agentTasks)
      .set({
        status: target,
        availableAt: now,
        leaseTokenHash: null,
        leaseExpiresAt: null,
        retryCount: cancelled ? candidate.retryCount : candidate.retryCount + 1,
        errorCategory: cancelled ? "cancelled" : "timeout",
        errorMessage: cancelled
          ? "Cancellation requested; expired lease was released"
          : "Execution lease expired; task recovered",
        failedAt: cancelled ? null : exhausted ? now : null,
        updatedAt: now,
      })
      .where(
        and(
          eq(agentTasks.id, candidate.id),
          eq(agentTasks.status, "running"),
          lte(agentTasks.leaseExpiresAt, now),
        ),
      )
      .returning({ id: agentTasks.id });
    if (updated) recovered += 1;
  }
  return recovered;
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
          isNull(agentTasks.leaseTokenHash),
          eq(agentDefinitions.active, true),
          options.agentKey
            ? eq(agentDefinitions.agentKey, options.agentKey)
            : undefined,
        ),
      )
      .orderBy(desc(agentTasks.priority), asc(agentTasks.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!candidate) return null;
    assertTransition(candidate.task.status as AgentTaskStatus, "running");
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
          isNull(agentTasks.leaseTokenHash),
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

async function recordUsage(input: {
  result: ModelResult | null;
  model: ModelProvider;
  taskId: string;
  agentId: string;
  durationMs: number;
}) {
  await db.insert(agentUsageRecords).values({
    provider: input.result?.provider ?? input.model.provider,
    modelIdentifier:
      input.result?.modelIdentifier ?? input.model.modelIdentifier,
    taskId: input.taskId,
    agentId: input.agentId,
    inputTokens: input.result?.usage.inputTokens,
    outputTokens: input.result?.usage.outputTokens,
    totalTokens: input.result?.usage.totalTokens,
    cachedTokens: input.result?.usage.cachedTokens,
    requestCount: 1,
    durationMs: input.durationMs,
    estimatedCostMicros: 0,
  });
}

export async function executeAgentTask(input: {
  taskId: string;
  leaseToken: string;
  model: ModelProvider;
  limits: AgentUsageLimits;
  modelTimeoutSeconds?: number;
  now?: Date;
  concurrencyWaitMs?: number;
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
  if (!row.agent.active) {
    await finalize(
      input,
      "failed",
      "Agent definition is inactive",
      "configuration",
    );
    return { status: "failed", reason: "inactive_agent" };
  }

  const taskType = getTaskType(row.task.taskType);
  const parsedInput = taskType.inputSchema.parse(row.task.input);
  const [{ value: attemptCount }] = await db
    .select({ value: count() })
    .from(agentTaskAttempts)
    .where(eq(agentTaskAttempts.taskId, input.taskId));

  let requests = Number(attemptCount);
  let repairsUsed = 0;
  let validationIssues = "";
  while (requests < input.limits.maxRequestsPerTask) {
    const [current] = await db
      .select()
      .from(agentTasks)
      .where(eq(agentTasks.id, input.taskId))
      .limit(1);
    if (!current) throw new Error("Agent task was deleted");
    if (
      current.leaseTokenHash !== hashLease(input.leaseToken) ||
      current.status !== "running"
    ) {
      return {
        status: current.status as AgentTaskStatus,
        reason: "lease_lost",
      };
    }
    if (current.cancellationRequestedAt) {
      await finalize(input, "cancelled", "Cancellation requested");
      return { status: "cancelled" };
    }

    const prompt = validationIssues
      ? `${taskType.prompt(parsedInput as never)}\n\nYour previous output was invalid: ${validationIssues}\nReturn corrected JSON only.`
      : taskType.prompt(parsedInput as never);
    const { requestsToday, tokensToday } = await readDailyModelUsage(now);
    const decision = evaluateUsageLimits(
      input.limits,
      {
        requestsForTask: requests,
        requestsToday,
        tokensToday,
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
    const timeoutMs =
      Math.min(
        current.executionTimeoutSeconds,
        input.modelTimeoutSeconds ?? 30,
      ) * 1000;
    const reservation = await waitForModelCall({
      holder: `${input.taskId}:${attemptNumber}:${input.leaseToken.slice(0, 8)}`,
      maxConcurrent: input.limits.maxConcurrentCalls,
      leaseSeconds: Math.ceil(timeoutMs / 1000) + 20,
      taskId: input.taskId,
      waitMs: input.concurrencyWaitMs ?? 5_000,
    });
    if (!reservation) {
      const availableAt = new Date(
        now.getTime() + retryDelayMs(attemptNumber, Math.random()),
      );
      const moved = await transitionTask({
        taskId: input.taskId,
        leaseToken: input.leaseToken,
        from: "running",
        to: "retry_wait",
        mutation: {
          availableAt,
          errorCategory: "rate_limited",
          errorMessage: "Concurrent model call limit reached",
        },
      });
      return {
        status: moved ? "retry_wait" : "running",
        reason: "concurrency_limit",
      };
    }

    const startedAt = new Date();
    try {
      const result = await input.model.generate({
        systemInstruction: taskType.systemInstruction,
        prompt,
        maxOutputTokens: input.limits.maxOutputTokens,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const endedAt = new Date();
      const durationMs = endedAt.getTime() - startedAt.getTime();
      await recordUsage({
        result,
        model: input.model,
        taskId: input.taskId,
        agentId: row.agent.id,
        durationMs,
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
        requests += 1;
        repairsUsed += 1;
        const repairAllowed = repairsUsed <= 1;
        await db.insert(agentTaskAttempts).values({
          taskId: input.taskId,
          agentId: row.agent.id,
          attemptNumber,
          modelProvider: result.provider,
          modelIdentifier: result.modelIdentifier,
          startedAt,
          endedAt,
          resultStatus: "validation_failed",
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.totalTokens,
          cachedTokens: result.usage.cachedTokens,
          requestMetadata: { taskType: row.task.taskType },
          responseMetadata: result.metadata,
          errorCategory: "validation_failed",
          retryDecision: repairAllowed ? "repair" : "stop",
          durationMs,
        });
        if (!repairAllowed) {
          await finalize(
            input,
            "failed",
            "Structured output repair exhausted after one repair attempt",
            "validation_failed",
          );
          return { status: "failed", reason: "validation_failed" };
        }
        validationIssues = validationError;
        continue;
      }

      assertTransition(current.status as AgentTaskStatus, "succeeded");
      const committed = await db.transaction(async (transaction) => {
        const [updated] = await transaction
          .update(agentTasks)
          .set({
            status: "succeeded",
            output: outputCheck.data as Record<string, unknown>,
            completedAt: endedAt,
            leaseTokenHash: null,
            leaseExpiresAt: null,
            retryCount: requests + 1,
            updatedAt: endedAt,
          })
          .where(
            and(
              eq(agentTasks.id, input.taskId),
              eq(agentTasks.status, "running"),
              eq(agentTasks.leaseTokenHash, hashLease(input.leaseToken)),
            ),
          )
          .returning({ id: agentTasks.id });
        if (!updated) return false;
        await transaction.insert(agentTaskAttempts).values({
          taskId: input.taskId,
          agentId: row.agent.id,
          attemptNumber,
          modelProvider: result.provider,
          modelIdentifier: result.modelIdentifier,
          startedAt,
          endedAt,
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
        return true;
      });
      if (committed) return { status: "succeeded" };
      const [after] = await db
        .select({ status: agentTasks.status })
        .from(agentTasks)
        .where(eq(agentTasks.id, input.taskId))
        .limit(1);
      return {
        status: (after?.status as AgentTaskStatus) ?? "failed",
        reason: "lease_lost",
      };
    } catch (error) {
      const endedAt = new Date();
      const durationMs = endedAt.getTime() - startedAt.getTime();
      const modelError = error instanceof ModelInvocationError ? error : null;
      const category = classifyAgentError({
        category: modelError?.category,
        httpStatus: modelError?.httpStatus,
        errorCode: error instanceof Error ? error.name : undefined,
      });
      const retryable = isRetryable(category);
      const attemptsLeft = requests + 1 < current.maxAttempts;
      await recordUsage({
        result: null,
        model: input.model,
        taskId: input.taskId,
        agentId: row.agent.id,
        durationMs,
      });
      await db.insert(agentTaskAttempts).values({
        taskId: input.taskId,
        agentId: row.agent.id,
        attemptNumber,
        modelProvider: input.model.provider,
        modelIdentifier: input.model.modelIdentifier,
        startedAt,
        endedAt,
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
        const moved = await transitionTask({
          taskId: input.taskId,
          leaseToken: input.leaseToken,
          from: "running",
          to: "retry_wait",
          mutation: {
            availableAt,
            retryCount: attemptNumber,
            errorCategory: category,
            errorMessage: modelError?.message ?? "Model invocation failed",
          },
        });
        if (!moved) {
          const [after] = await db
            .select({ status: agentTasks.status })
            .from(agentTasks)
            .where(eq(agentTasks.id, input.taskId))
            .limit(1);
          return {
            status: (after?.status as AgentTaskStatus) ?? "failed",
            reason: "lease_lost",
          };
        }
        return { status: "retry_wait", reason: category };
      }
      const target: AgentTaskStatus =
        category === "rate_limited" || category === "quota_exhausted"
          ? "quota_exhausted"
          : "failed";
      await finalize(
        input,
        target,
        modelError?.message ?? "Model invocation failed",
        category,
      );
      return { status: target, reason: category };
    } finally {
      await reservation.release();
    }
  }

  await finalize(input, "failed", "Maximum request attempts reached");
  return { status: "failed", reason: "attempts_exhausted" };
}

async function finalize(
  input: { taskId: string; leaseToken: string },
  status: "failed" | "cancelled" | "quota_exhausted" | "retry_wait",
  reason: string,
  category?: AgentErrorCategory | "validation_failed",
): Promise<boolean> {
  const [current] = await db
    .select({ status: agentTasks.status })
    .from(agentTasks)
    .where(
      and(
        eq(agentTasks.id, input.taskId),
        eq(agentTasks.leaseTokenHash, hashLease(input.leaseToken)),
      ),
    )
    .limit(1);
  if (!current) return false;
  const from = current.status as AgentTaskStatus;
  if (!canTransition(from, status)) return false;
  const now = new Date();
  return transitionTask({
    taskId: input.taskId,
    leaseToken: input.leaseToken,
    from,
    to: status,
    now,
    mutation: {
      availableAt: status === "retry_wait" ? now : undefined,
      failedAt: ["failed", "quota_exhausted"].includes(status) ? now : null,
      errorMessage: reason.slice(0, 2000),
      errorCategory: category ?? null,
    },
  });
}

export async function cancelAgentTask(taskId: string): Promise<boolean> {
  const [task] = await db
    .select({ status: agentTasks.status })
    .from(agentTasks)
    .where(eq(agentTasks.id, taskId))
    .limit(1);
  if (!task) return false;
  const status = task.status as AgentTaskStatus;
  if (status === "running") {
    const [updated] = await db
      .update(agentTasks)
      .set({ cancellationRequestedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(agentTasks.id, taskId), eq(agentTasks.status, "running")))
      .returning({ id: agentTasks.id });
    return Boolean(updated);
  }
  if (!canTransition(status, "cancelled")) return false;
  const [updated] = await db
    .update(agentTasks)
    .set({
      status: "cancelled",
      cancellationRequestedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(agentTasks.id, taskId), eq(agentTasks.status, status)))
    .returning({ id: agentTasks.id });
  return Boolean(updated);
}
