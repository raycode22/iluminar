import { z } from "zod";
import { count, desc } from "drizzle-orm";
import { db } from "@/server/db";
import { agentTasks } from "@/server/db/schema";
import {
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { submitAgentTask } from "@/modules/agents/executor";
import { redactSensitive } from "@/modules/agents/redaction";

const submitSchema = z.object({
  taskType: z.string().trim().min(1).max(120),
  agentKey: z.string().trim().min(1).max(80),
  input: z.record(z.string(), z.unknown()),
  correlationId: z.string().trim().min(1).max(200),
  priority: z.number().int().min(-100).max(100).optional(),
  maxAttempts: z.number().int().min(1).max(5).optional(),
  executionTimeoutSeconds: z.number().int().min(5).max(300).optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9._:-]+$/)
    .optional(),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "editorial.propose");
  if (!authorization.ok) return authorization.response;
  try {
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select()
        .from(agentTasks)
        .orderBy(desc(agentTasks.createdAt))
        .limit(50),
      db.select({ value: count() }).from(agentTasks),
    ]);
    return Response.json({
      data: rows.map((row) => ({
        ...row,
        input: redactSensitive(row.input),
        output: redactSensitive(row.output),
        executionMetadata: redactSensitive(row.executionMetadata),
        leaseTokenHash: undefined,
      })),
      total,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization.response;
  try {
    const body = submitSchema.parse(await request.json());
    const result = await submitAgentTask({
      ...body,
      initiatedByUserId: authorization.user.id,
    });
    return Response.json(
      {
        data: {
          id: result.task.id,
          status: result.task.status,
          taskType: result.task.taskType,
          created: result.created,
        },
      },
      { status: result.created ? 201 : 200 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
