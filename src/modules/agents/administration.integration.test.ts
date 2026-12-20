import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  agentDefinitions,
  agentTaskAttempts,
  agentTasks,
  agentUsageRecords,
  auditEvents,
  configurationEntries,
  configurationHistory,
  users,
} from "@/server/db/schema";
import {
  applyAgentDefinitionSettings,
  getAgentAdministrationSummary,
  listAgentDefinitionsForAdministration,
  listAgentTasksForAdministration,
  pauseAgentDefinition,
  resumeAgentDefinition,
} from "@/modules/agents/administration";
import { setConfigurationValue } from "@/modules/configuration/settings";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function createUser(
  role: "administrator" | "editor" | "read_only" = "administrator",
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [user] = await testDb
    .insert(users)
    .values({
      email: `agent-admin-${suffix}@example.test`,
      displayName: `Agent Admin ${suffix}`,
      passwordHash: `hash-secret-${suffix}`,
      passwordSalt: `salt-secret-${suffix}`,
      role,
    })
    .returning();
  return user;
}

async function createAgentDefinition(
  options: {
    active?: boolean;
    modelConfig?: Record<string, unknown>;
    permissionScope?: Record<string, unknown>;
    allowedCapabilities?: string[];
    allowedTools?: string[];
  } = {},
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [agent] = await testDb
    .insert(agentDefinitions)
    .values({
      agentKey: `admin-test-agent-${suffix}`,
      name: `Admin Test Agent ${suffix}`,
      description: "Test-only agent definition",
      role: "test",
      version: "1.0.0",
      active: options.active ?? false,
      autonomyLevel: "propose",
      allowedCapabilities: options.allowedCapabilities ?? [],
      allowedTools: options.allowedTools ?? [],
      permissionScope: options.permissionScope ?? {},
      modelConfig: options.modelConfig ?? {},
    })
    .returning();
  return agent;
}

async function cleanup(input: {
  userIds?: string[];
  agentIds?: string[];
  usageIds?: string[];
}) {
  if (!testDb) return;
  const userIds = input.userIds ?? [];
  const agentIds = input.agentIds ?? [];
  if (userIds.length > 0 || agentIds.length > 0) {
    await testDb
      .delete(auditEvents)
      .where(
        or(
          userIds.length > 0
            ? inArray(auditEvents.actorUserId, userIds)
            : undefined,
          agentIds.length > 0
            ? inArray(auditEvents.targetId, agentIds)
            : undefined,
        ),
      );
  }
  if (input.usageIds && input.usageIds.length > 0) {
    await testDb
      .delete(agentUsageRecords)
      .where(inArray(agentUsageRecords.id, input.usageIds));
  }
  if (agentIds.length > 0) {
    await testDb
      .delete(agentTasks)
      .where(inArray(agentTasks.agentId, agentIds));
    await testDb
      .delete(agentDefinitions)
      .where(inArray(agentDefinitions.id, agentIds));
  }
  if (userIds.length > 0) {
    await testDb.delete(users).where(inArray(users.id, userIds));
  }
}

integrationDescribe("agent administration", () => {
  it("summarizes definitions, tasks, attempts, usage, and queues with named sources", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const before = await getAgentAdministrationSummary();
    const agent = await createAgentDefinition({ active: true });
    const [task] = await testDb
      .insert(agentTasks)
      .values({
        taskType: "structured_summary",
        agentId: agent.id,
        input: { text: "Summary test" },
        status: "queued",
        correlationId: `summary-${randomUUID()}`,
      })
      .returning();
    await testDb.insert(agentTaskAttempts).values([
      {
        taskId: task.id,
        agentId: agent.id,
        attemptNumber: 1,
        modelProvider: "fake",
        modelIdentifier: "fake-gemma",
        resultStatus: "failed",
      },
    ]);
    const [usage] = await testDb
      .insert(agentUsageRecords)
      .values({
        provider: "fake",
        modelIdentifier: "fake-gemma",
        taskId: task.id,
        inputTokens: 4,
        outputTokens: 3,
        totalTokens: 7,
        requestCount: 1,
      })
      .returning();
    try {
      const after = await getAgentAdministrationSummary();
      expect(
        after.definitionsByActiveState.active -
          before.definitionsByActiveState.active,
      ).toBe(1);
      expect(
        after.tasksByStatus.byStatus.queued -
          before.tasksByStatus.byStatus.queued,
      ).toBe(1);
      expect(
        after.attemptsLast24Hours.count - before.attemptsLast24Hours.count,
      ).toBe(1);
      expect(after.usageToday.requests - before.usageToday.requests).toBe(1);
      expect(after.usageToday.tokens - before.usageToday.tokens).toBe(7);
      expect(after.queuedTaskCount.queued - before.queuedTaskCount.queued).toBe(
        1,
      );
      expect(
        Object.values(after.tasksByStatus.byStatus).reduce(
          (sum, value) => sum + value,
          0,
        ),
      ).toBe(after.tasksByStatus.total);
      expect(after.tasksByStatus.source).toBe("agent_tasks.status");
      expect(after.usageToday.source).toBe("agent_usage_records.recorded_at");
      expect(after.attemptsLast24Hours.timeWindow).toBe("last 24 hours");
    } finally {
      await cleanup({
        agentIds: [agent.id],
        usageIds: [usage.id],
      });
    }
  });

  it("lists definitions with summarized permission scope", async () => {
    const agent = await createAgentDefinition({
      permissionScope: { secretScope: "raw-value" },
      modelConfig: { taskCategory: "article_framing", extra: "value" },
      allowedCapabilities: ["model.invoke"],
      allowedTools: ["evidence_ledger"],
    });
    try {
      const rows = await listAgentDefinitionsForAdministration();
      const entry = rows.find((row) => row.id === agent.id);
      expect(entry).toMatchObject({
        agentKey: agent.agentKey,
        autonomyLevel: "propose",
        allowedCapabilities: ["model.invoke"],
        modelConfigSummary: {
          taskCategory: "article_framing",
          keys: expect.arrayContaining(["taskCategory", "extra"]),
        },
        permissionScopeSummary: {
          entryCount: 1,
          keys: ["secretScope"],
        },
      });
      expect(entry).not.toHaveProperty("permissionScope");
      expect(JSON.stringify(rows)).not.toContain("raw-value");
    } finally {
      await cleanup({ agentIds: [agent.id] });
    }
  });

  it("lists tasks with attempt counts but without lease hashes or payloads", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const agent = await createAgentDefinition();
    const [task] = await testDb
      .insert(agentTasks)
      .values({
        taskType: "structured_summary",
        agentId: agent.id,
        input: { secret: "task-secret-value" },
        status: "failed",
        errorCategory: "rate_limited",
        leaseTokenHash: "lease-hash-secret-value",
        correlationId: `projection-${randomUUID()}`,
      })
      .returning();
    await testDb.insert(agentTaskAttempts).values([
      {
        taskId: task.id,
        agentId: agent.id,
        attemptNumber: 1,
        modelProvider: "fake",
        modelIdentifier: "fake-gemma",
        resultStatus: "failed",
      },
      {
        taskId: task.id,
        agentId: agent.id,
        attemptNumber: 2,
        modelProvider: "fake",
        modelIdentifier: "fake-gemma",
        resultStatus: "succeeded",
      },
    ]);
    try {
      const list = await listAgentTasksForAdministration({
        agentKey: agent.agentKey,
        page: 1,
        pageSize: 10,
      });
      expect(list.total).toBe(1);
      expect(list.rows[0]).toMatchObject({
        id: task.id,
        attemptCount: 2,
        lastErrorCategory: "rate_limited",
        maxAttempts: 3,
      });
      expect(list.rows[0]).not.toHaveProperty("leaseTokenHash");
      expect(list.rows[0]).not.toHaveProperty("input");
      expect(list.rows[0]).not.toHaveProperty("output");
      const serialized = JSON.stringify(list);
      expect(serialized).not.toContain("task-secret-value");
      expect(serialized).not.toContain("lease-hash-secret-value");
    } finally {
      await cleanup({ agentIds: [agent.id] });
    }
  });

  it("requires an administrator actor and validates capabilities", async () => {
    const administrator = await createUser("administrator");
    const editor = await createUser("editor");
    const agent = await createAgentDefinition();
    try {
      await expect(
        applyAgentDefinitionSettings({
          agentId: agent.id,
          active: false,
          autonomyLevel: "propose",
          allowedCapabilities: [],
          allowedTools: [],
          actorUserId: editor.id,
          rationale: "A non-administrator must be refused.",
        }),
      ).rejects.toMatchObject({ code: "actor_not_administrator" });
      await expect(
        applyAgentDefinitionSettings({
          agentId: agent.id,
          active: false,
          autonomyLevel: "propose",
          allowedCapabilities: ["not.a.real.capability"],
          allowedTools: [],
          actorUserId: administrator.id,
          rationale: "Unknown capabilities must be refused.",
        }),
      ).rejects.toThrow();
      await expect(
        applyAgentDefinitionSettings({
          agentId: agent.id,
          active: false,
          autonomyLevel: "propose",
          allowedCapabilities: ["model.invoke", "model.invoke"],
          allowedTools: [],
          actorUserId: administrator.id,
          rationale: "Duplicate capabilities must be refused.",
        }),
      ).rejects.toThrow();
    } finally {
      await cleanup({
        userIds: [administrator.id, editor.id],
        agentIds: [agent.id],
      });
    }
  });

  it("refuses activation without a supported model assignment and audits old/new values", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createUser("administrator");
    const agent = await createAgentDefinition();
    const entryIds: string[] = [];
    try {
      await expect(
        resumeAgentDefinition({
          agentId: agent.id,
          actorUserId: administrator.id,
          rationale: "Activating an agent for the first time.",
        }),
      ).rejects.toMatchObject({ code: "model_assignment_required" });

      await testDb
        .update(agentDefinitions)
        .set({ modelConfig: { taskCategory: "article_framing" } })
        .where(eq(agentDefinitions.id, agent.id));
      const activated = await applyAgentDefinitionSettings({
        agentId: agent.id,
        active: true,
        autonomyLevel: "act_with_audit",
        allowedCapabilities: ["model.invoke"],
        allowedTools: ["evidence_ledger"],
        actorUserId: administrator.id,
        rationale: "Activating with a supported routing assignment.",
      });
      expect(activated).toMatchObject({
        previous: { active: false, autonomyLevel: "propose" },
        next: {
          active: true,
          autonomyLevel: "act_with_audit",
          allowedCapabilities: ["model.invoke"],
        },
        changed: true,
      });
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, agent.id));
      expect(audit?.metadata).toMatchObject({
        previousActive: false,
        active: true,
        previousAutonomyLevel: "propose",
        autonomyLevel: "act_with_audit",
      });

      const paused = await pauseAgentDefinition({
        agentId: agent.id,
        actorUserId: administrator.id,
        rationale: "Pausing while the routing review is pending.",
      });
      expect(paused.next.active).toBe(false);

      const configured = await setConfigurationValue({
        path: "ai.routing",
        value: {
          defaultProvider: "openai",
          defaultModel: "gpt-4o",
          tasks: {},
        },
        changeReason: "Agent activation routing refusal test",
      });
      entryIds.push(configured.entry.id);
      await expect(
        resumeAgentDefinition({
          agentId: agent.id,
          actorUserId: administrator.id,
          rationale: "Activation must fail for an unimplemented provider.",
        }),
      ).rejects.toMatchObject({ code: "model_assignment_unsupported" });
    } finally {
      for (const entryId of entryIds) {
        await testDb
          .delete(auditEvents)
          .where(eq(auditEvents.targetId, entryId));
        await testDb
          .delete(configurationHistory)
          .where(eq(configurationHistory.entryId, entryId));
        await testDb
          .delete(configurationEntries)
          .where(eq(configurationEntries.id, entryId));
      }
      await cleanup({
        userIds: [administrator.id],
        agentIds: [agent.id],
      });
    }
  });
});

afterAll(async () => {
  await client?.end();
});
