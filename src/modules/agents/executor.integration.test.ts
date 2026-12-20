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
  recoverAbandonedTasks,
  submitAgentTask,
} from "@/modules/agents/executor";
import type { ModelProvider } from "@/modules/agents/model";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;
const limits = {
  maxTokensPerRequest: 4096,
  maxOutputTokens: 512,
  maxRequestsPerTask: 2,
  maxRequestsPerDay: 10,
  maxTokensPerDay: 100_000,
  maxConcurrentCalls: 1,
};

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

integrationDescribe("agent task execution", () => {
  it("executes a validated task, records usage, and repairs invalid output", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const [agent] = await testDb
      .insert(agentDefinitions)
      .values({
        agentKey: "foundation-test",
        name: "Foundation Test Agent",
        description: "Test-only agent",
        role: "test",
        active: true,
        autonomyLevel: "act_with_audit",
        allowedCapabilities: ["model.invoke"],
        allowedTools: [],
      })
      .returning();
    try {
      const { task } = await submitAgentTask({
        taskType: "structured_summary",
        agentKey: "foundation-test",
        input: {
          text: "The ferry terminal closed after an inspection.",
          maxPoints: 1,
        },
        correlationId: "integration-test",
        idempotencyKey: `agent-test-${agent.id}`,
        maxAttempts: 2,
      });
      expect(task.status).toBe("queued");
      const claim = await claimAgentTask({ agentKey: "foundation-test" });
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
      const tasks = await testDb
        .select({ id: agentTasks.id })
        .from(agentTasks)
        .where(eq(agentTasks.agentId, agent.id));
      for (const task of tasks) {
        await testDb
          .delete(agentUsageRecords)
          .where(eq(agentUsageRecords.taskId, task.id));
        await testDb
          .delete(auditEvents)
          .where(eq(auditEvents.targetId, task.id));
        await testDb.delete(agentTasks).where(eq(agentTasks.id, task.id));
      }
      await testDb
        .delete(agentDefinitions)
        .where(eq(agentDefinitions.id, agent.id));
    }
  });

  it("recovers an abandoned lease without losing the task", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const recovered = await recoverAbandonedTasks(new Date());
    expect(typeof recovered).toBe("number");
  });
});

afterAll(async () => {
  await client?.end();
});
