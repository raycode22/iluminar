import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { agentTaskAttempts, agentTasks } from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { cancelAgentTask } from "@/modules/agents/executor";
import { redactSensitive } from "@/modules/agents/redaction";

export async function GET(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
) {
  const authorization = await requirePermission(request, "editorial.propose");
  if (!authorization.ok) return authorization.response;
  try {
    const { taskId } = z
      .object({ taskId: z.string().uuid() })
      .parse(await context.params);
    const [task] = await db
      .select()
      .from(agentTasks)
      .where(eq(agentTasks.id, taskId))
      .limit(1);
    if (!task) return apiError(404, "NOT_FOUND", "Agent task not found");
    const attempts = await db
      .select({
        id: agentTaskAttempts.id,
        attemptNumber: agentTaskAttempts.attemptNumber,
        modelProvider: agentTaskAttempts.modelProvider,
        modelIdentifier: agentTaskAttempts.modelIdentifier,
        startedAt: agentTaskAttempts.startedAt,
        endedAt: agentTaskAttempts.endedAt,
        resultStatus: agentTaskAttempts.resultStatus,
        inputTokens: agentTaskAttempts.inputTokens,
        outputTokens: agentTaskAttempts.outputTokens,
        totalTokens: agentTaskAttempts.totalTokens,
        errorCategory: agentTaskAttempts.errorCategory,
        retryDecision: agentTaskAttempts.retryDecision,
        durationMs: agentTaskAttempts.durationMs,
      })
      .from(agentTaskAttempts)
      .where(eq(agentTaskAttempts.taskId, taskId))
      .orderBy(asc(agentTaskAttempts.attemptNumber));
    return Response.json({
      data: {
        ...task,
        input: redactSensitive(task.input),
        output: redactSensitive(task.output),
        executionMetadata: redactSensitive(task.executionMetadata),
        leaseTokenHash: undefined,
        attempts: attempts.map((attempt) => ({
          ...attempt,
          requestMetadata: undefined,
        })),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;
  try {
    const { taskId } = z
      .object({ taskId: z.string().uuid() })
      .parse(await context.params);
    const cancelled = await cancelAgentTask(taskId);
    if (!cancelled) {
      return apiError(
        409,
        "CANCEL_NOT_ELIGIBLE",
        "The task does not exist or is not in a cancellable state",
      );
    }
    return Response.json({ data: { id: taskId, cancelRequested: true } });
  } catch (error) {
    return handleApiError(error);
  }
}
