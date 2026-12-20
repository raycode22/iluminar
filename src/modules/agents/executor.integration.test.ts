import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  agentDefinitions,
  agentTaskAttempts,
  agentTasks,
  agentUsageRecords,
  auditEvents,
} from "@/server/db/schema";
import {
  claimAgentTask,
  executeAgentTask,
  readDailyModelUsage,
  recoverAbandonedTasks,
  submitAgentTask,
} from "@/modules/agents/executor";
import { reserveModelCall } from "@/modules/agents/concurrency";
import {
  ModelInvocationError,
  type ModelProvider,
} from "@/modules/agents/model";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 8 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;
const limits = {
  maxTokensPerRequest: 4096,
  maxOutputTokens: 512,
  maxRequestsPerTask: 2,
  maxRequestsPerDay: 100_000,
  maxTokensPerDay: 100_000_000,
  maxConcurrentCalls: 1,
};
const generousLimits = { ...limits, maxRequestsPerTask: 4 };

function fakeModel(outputs: string[]): ModelProvider {
  let index = 0;
  return {
    provider: "fake",
    modelIdentifier: "fake-gemma",
    async generate() {
      const text = outputs[Math.min(index, outputs.length - 1)];
      index += 1;
      return {
        provider: "fake",
        modelIdentifier: "fake-gemma",
        text,
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        metadata: {},
      };
    },
  };
}

function failingModel(): ModelProvider {
  return {
    provider: "fake",
    modelIdentifier: "fake-gemma",
    async generate() {
      throw new ModelInvocationError(
        "Model service is unavailable",
        "unavailable",
        503,
      );
    },
  };
}

async function createAgent(
  overrides: Partial<typeof agentDefinitions.$inferInsert> = {},
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [agent] = await testDb
    .insert(agentDefinitions)
    .values({
      agentKey: `foundation-test-${randomUUID()}`,
      name: "Foundation Test Agent",
      description: "Test-only agent",
      role: "test",
      active: true,
      autonomyLevel: "act_with_audit",
      allowedCapabilities: ["model.invoke"],
      allowedTools: [],
      ...overrides,
    })
    .returning();
  return agent;
}

async function cleanupAgent(agentId: string) {
  if (!testDb) return;
  const tasks = await testDb
    .select({ id: agentTasks.id })
    .from(agentTasks)
    .where(eq(agentTasks.agentId, agentId));
  for (const task of tasks) {
    await testDb
      .delete(agentUsageRecords)
      .where(eq(agentUsageRecords.taskId, task.id));
    await testDb.delete(auditEvents).where(eq(auditEvents.targetId, task.id));
    await testDb.delete(agentTasks).where(eq(agentTasks.id, task.id));
  }
  await testDb.delete(agentDefinitions).where(eq(agentDefinitions.id, agentId));
}

integrationDescribe("agent task execution", () => {
  it("executes a validated task, records usage, and repairs invalid output", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent();
    try {
      const { task } = await submitAgentTask({
        taskType: "structured_summary",
        agentKey: agent.agentKey,
        input: {
          text: "The ferry terminal closed after an inspection.",
          maxPoints: 1,
        },
        correlationId: "integration-test",
        idempotencyKey: `agent-test-${agent.id}`,
        maxAttempts: 2,
      });
      expect(task.status).toBe("queued");
      const claim = await claimAgentTask({ agentKey: agent.agentKey });
      if (!claim) throw new Error("Task was not claimed");
      const result = await executeAgentTask({
        taskId: claim.task.id,
        leaseToken: claim.leaseToken,
        model: fakeModel([
          "not json",
          '{"summary":"The terminal closed after inspection.","keyPoints":["closed"]}',
        ]),
        limits,
      });
      expect(result.status).toBe("succeeded");
      const [stored] = await testDb
        .select()
        .from(agentTasks)
        .where(eq(agentTasks.id, task.id));
      expect(stored).toMatchObject({
        status: "succeeded",
        output: {
          summary: "The terminal closed after inspection.",
          keyPoints: ["closed"],
        },
      });
      const attempts = await testDb
        .select()
        .from(agentTaskAttempts)
        .where(eq(agentTaskAttempts.taskId, task.id));
      expect(attempts.map((attempt) => attempt.resultStatus)).toEqual([
        "validation_failed",
        "succeeded",
      ]);
      expect(
        await testDb
          .select()
          .from(agentUsageRecords)
          .where(eq(agentUsageRecords.taskId, task.id)),
      ).toHaveLength(2);
      expect(
        await testDb
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.targetId, task.id)),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ action: "agent.task.submitted" }),
          expect.objectContaining({ action: "agent.task.succeeded" }),
        ]),
      );
    } finally {
      await cleanupAgent(agent.id);
    }
  });

  it("claims distinct tasks for concurrent workers", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent();
    try {
      for (let index = 0; index < 3; index += 1) {
        await submitAgentTask({
          taskType: "structured_summary",
          agentKey: agent.agentKey,
          input: { text: `Concurrent task ${index}`, maxPoints: 1 },
          correlationId: `concurrent-${index}`,
          idempotencyKey: `concurrent-${agent.id}-${index}`,
        });
      }
      const claims = await Promise.all([
        claimAgentTask({ agentKey: agent.agentKey }),
        claimAgentTask({ agentKey: agent.agentKey }),
        claimAgentTask({ agentKey: agent.agentKey }),
      ]);
      const ids = claims.flatMap((claim) => (claim ? [claim.task.id] : []));
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
    } finally {
      await cleanupAgent(agent.id);
    }
  });

  it("does not claim tasks for inactive agent definitions", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent({ active: false });
    try {
      await testDb.insert(agentTasks).values({
        taskType: "structured_summary",
        agentId: agent.id,
        input: { text: "Inactive agent task", maxPoints: 1 },
        status: "queued",
        correlationId: "inactive-agent",
      });
      expect(await claimAgentTask({ agentKey: agent.agentKey })).toBeNull();
    } finally {
      await cleanupAgent(agent.id);
    }
  });

  it("rejects a stale lease without mutating the task", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent();
    try {
      const { task } = await submitAgentTask({
        taskType: "structured_summary",
        agentKey: agent.agentKey,
        input: { text: "Lease fencing", maxPoints: 1 },
        correlationId: "stale-lease",
        idempotencyKey: `stale-${agent.id}`,
      });
      const first = await claimAgentTask({ agentKey: agent.agentKey });
      if (!first) throw new Error("Task was not claimed");
      await testDb
        .update(agentTasks)
        .set({ status: "queued", leaseTokenHash: null, leaseExpiresAt: null })
        .where(eq(agentTasks.id, task.id));
      const second = await claimAgentTask({ agentKey: agent.agentKey });
      if (!second) throw new Error("Task was not reclaimed");
      await expect(
        executeAgentTask({
          taskId: second.task.id,
          leaseToken: first.leaseToken,
          model: fakeModel(['{"summary":"ok","keyPoints":["ok"]}']),
          limits,
        }),
      ).rejects.toThrow(/lease is not current/i);
      const [stored] = await testDb
        .select()
        .from(agentTasks)
        .where(eq(agentTasks.id, task.id));
      expect(stored.status).toBe("running");
      expect(stored.leaseTokenHash).not.toBeNull();
    } finally {
      await cleanupAgent(agent.id);
    }
  });

  it("records usage and attempt timestamps for a failed provider request", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent();
    try {
      const { task } = await submitAgentTask({
        taskType: "structured_summary",
        agentKey: agent.agentKey,
        input: { text: "Provider failure", maxPoints: 1 },
        correlationId: "failed-request",
        idempotencyKey: `failed-${agent.id}`,
        maxAttempts: 1,
      });
      const claim = await claimAgentTask({ agentKey: agent.agentKey });
      if (!claim) throw new Error("Task was not claimed");
      const result = await executeAgentTask({
        taskId: claim.task.id,
        leaseToken: claim.leaseToken,
        model: failingModel(),
        limits: { ...limits, maxRequestsPerTask: 1 },
      });
      expect(result.status).toBe("failed");
      const usage = await testDb
        .select()
        .from(agentUsageRecords)
        .where(eq(agentUsageRecords.taskId, task.id));
      expect(usage).toHaveLength(1);
      expect(usage[0]?.requestCount).toBe(1);
      const [attempt] = await testDb
        .select()
        .from(agentTaskAttempts)
        .where(eq(agentTaskAttempts.taskId, task.id));
      expect(attempt?.resultStatus).toBe("failed");
      expect(attempt?.retryDecision).toBe("stop");
      expect(attempt?.startedAt).toBeInstanceOf(Date);
      expect(attempt?.endedAt).toBeInstanceOf(Date);
      expect(attempt?.endedAt!.getTime()).toBeGreaterThanOrEqual(
        attempt!.startedAt.getTime(),
      );
    } finally {
      await cleanupAgent(agent.id);
    }
  });

  it("allows exactly one structured-output repair", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent();
    try {
      const { task } = await submitAgentTask({
        taskType: "structured_summary",
        agentKey: agent.agentKey,
        input: { text: "Repair bound", maxPoints: 1 },
        correlationId: "repair-bound",
        idempotencyKey: `repair-${agent.id}`,
      });
      const claim = await claimAgentTask({ agentKey: agent.agentKey });
      if (!claim) throw new Error("Task was not claimed");
      const result = await executeAgentTask({
        taskId: claim.task.id,
        leaseToken: claim.leaseToken,
        model: fakeModel([
          "not json",
          "still not json",
          '{"summary":"should not run","keyPoints":["no"]}',
        ]),
        limits: generousLimits,
      });
      expect(result.status).toBe("failed");
      expect(result.reason).toBe("validation_failed");
      const attempts = await testDb
        .select()
        .from(agentTaskAttempts)
        .where(eq(agentTaskAttempts.taskId, task.id));
      expect(attempts).toHaveLength(2);
      expect(attempts.map((attempt) => attempt.retryDecision)).toEqual([
        "repair",
        "stop",
      ]);
    } finally {
      await cleanupAgent(agent.id);
    }
  });

  it("reserves model call slots atomically in PostgreSQL", async () => {
    const first = await reserveModelCall({
      holder: "concurrency-test-a",
      maxConcurrent: 1,
      leaseSeconds: 30,
    });
    expect(first).not.toBeNull();
    try {
      expect(
        await reserveModelCall({
          holder: "concurrency-test-b",
          maxConcurrent: 1,
          leaseSeconds: 30,
        }),
      ).toBeNull();
    } finally {
      await first!.release();
    }
    const third = await reserveModelCall({
      holder: "concurrency-test-b",
      maxConcurrent: 1,
      leaseSeconds: 30,
    });
    expect(third).not.toBeNull();
    await third!.release();
  });

  it("cancels a task whose lease expired after cancellation was requested", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent();
    try {
      const { task } = await submitAgentTask({
        taskType: "structured_summary",
        agentKey: agent.agentKey,
        input: { text: "Cancelled abandoned lease", maxPoints: 1 },
        correlationId: "cancelled-abandoned",
        idempotencyKey: `cancelled-abandoned-${agent.id}`,
      });
      const claim = await claimAgentTask({ agentKey: agent.agentKey });
      if (!claim) throw new Error("Task was not claimed");
      await testDb
        .update(agentTasks)
        .set({
          leaseExpiresAt: new Date(Date.now() - 1000),
          cancellationRequestedAt: new Date(),
        })
        .where(eq(agentTasks.id, task.id));
      await recoverAbandonedTasks(new Date());
      const [stored] = await testDb
        .select()
        .from(agentTasks)
        .where(eq(agentTasks.id, task.id));
      expect(stored.status).toBe("cancelled");
      expect(stored.leaseTokenHash).toBeNull();
      expect(stored.retryCount).toBe(0);
      expect(stored.errorCategory).toBe("cancelled");
    } finally {
      await cleanupAgent(agent.id);
    }
  });

  it("counts input and output tokens when a provider omits the total", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const before = await readDailyModelUsage();
    const [record] = await testDb
      .insert(agentUsageRecords)
      .values({
        provider: "fake",
        modelIdentifier: "fake-gemma",
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: null,
        requestCount: 3,
      })
      .returning();
    try {
      const after = await readDailyModelUsage();
      expect(after.requestsToday - before.requestsToday).toBe(3);
      expect(after.tokensToday - before.tokensToday).toBe(15);
    } finally {
      await testDb
        .delete(agentUsageRecords)
        .where(eq(agentUsageRecords.id, record.id));
    }
  });

  it("recovers an abandoned lease without losing the task", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgent();
    try {
      const { task } = await submitAgentTask({
        taskType: "structured_summary",
        agentKey: agent.agentKey,
        input: { text: "Abandoned lease", maxPoints: 1 },
        correlationId: "abandoned",
        idempotencyKey: `abandoned-${agent.id}`,
      });
      const claim = await claimAgentTask({ agentKey: agent.agentKey });
      if (!claim) throw new Error("Task was not claimed");
      await testDb
        .update(agentTasks)
        .set({ leaseExpiresAt: new Date(Date.now() - 1000) })
        .where(eq(agentTasks.id, task.id));
      const recovered = await recoverAbandonedTasks(new Date());
      expect(recovered).toBeGreaterThanOrEqual(1);
      const [stored] = await testDb
        .select()
        .from(agentTasks)
        .where(eq(agentTasks.id, task.id));
      expect(stored.status).toBe("retry_wait");
      expect(stored.leaseTokenHash).toBeNull();
    } finally {
      await cleanupAgent(agent.id);
    }
  });
});

afterAll(async () => {
  await client?.end();
});
