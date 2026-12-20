import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { GET as listAgents } from "@/app/api/admin/agents/route";
import { GET as listAgentTasks } from "@/app/api/admin/agents/tasks/route";
import { PATCH as changeAgent } from "@/app/api/admin/agents/[agentId]/route";
import { POST as pauseAgent } from "@/app/api/admin/agents/[agentId]/pause/route";
import { POST as resumeAgent } from "@/app/api/admin/agents/[agentId]/resume/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  agentDefinitions,
  agentTasks,
  auditEvents,
  sessions,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

function jsonRequest(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: unknown,
): Request {
  return new Request(url, {
    method,
    headers: {
      ...headers,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createAdministratorSession() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `agent-admin-${randomUUID()}@example.test`,
      displayName: "Synthetic agent admin",
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role: "administrator",
    })
    .returning({ id: users.id });
  const token = createSessionToken();
  await testDb.insert(sessions).values({
    tokenHash: hashToken(token),
    userId: user.id,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return {
    userId: user.id,
    headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` },
  };
}

async function createAgent(input: {
  capabilities: string[];
  active?: boolean;
}) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [agent] = await testDb
    .insert(agentDefinitions)
    .values({
      agentKey: `agent-${randomUUID()}`,
      name: "Synthetic agent",
      description: "Integration test agent",
      role: "research",
      active: input.active ?? false,
      autonomyLevel: "propose",
      allowedCapabilities: input.capabilities,
      allowedTools: ["read_articles"],
    })
    .returning({ id: agentDefinitions.id });
  return agent.id;
}

integrationDescribe("agent administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("changes settings, pauses, resumes, and audits transitions", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const agentId = await createAgent({ capabilities: ["structured_output"] });
    const uncapableAgentId = await createAgent({ capabilities: [] });
    try {
      const updated = await changeAgent(
        jsonRequest(
          `http://localhost/api/admin/agents/${agentId}`,
          "PATCH",
          administrator.headers,
          {
            active: true,
            autonomyLevel: "act_with_audit",
            rationale: "Integration test activation",
          },
        ),
        { params: Promise.resolve({ agentId }) },
      );
      expect(updated.status).toBe(200);
      expect(await updated.json()).toMatchObject({
        data: { id: agentId, active: true, autonomyLevel: "act_with_audit" },
      });

      const paused = await pauseAgent(
        jsonRequest(
          `http://localhost/api/admin/agents/${agentId}/pause`,
          "POST",
          administrator.headers,
          { rationale: "Integration test pause" },
        ),
        { params: Promise.resolve({ agentId }) },
      );
      expect(paused.status).toBe(200);
      expect(await paused.json()).toMatchObject({ data: { active: false } });

      const repeatedPause = await pauseAgent(
        jsonRequest(
          `http://localhost/api/admin/agents/${agentId}/pause`,
          "POST",
          administrator.headers,
          { rationale: "Integration test repeated pause" },
        ),
        { params: Promise.resolve({ agentId }) },
      );
      expect(repeatedPause.status).toBe(409);

      const resumed = await resumeAgent(
        jsonRequest(
          `http://localhost/api/admin/agents/${agentId}/resume`,
          "POST",
          administrator.headers,
          { rationale: "Integration test resume" },
        ),
        { params: Promise.resolve({ agentId }) },
      );
      expect(resumed.status).toBe(200);

      const uncapable = await resumeAgent(
        jsonRequest(
          `http://localhost/api/admin/agents/${uncapableAgentId}/resume`,
          "POST",
          administrator.headers,
          { rationale: "Integration test capability check" },
        ),
        { params: Promise.resolve({ agentId: uncapableAgentId }) },
      );
      expect(uncapable.status).toBe(409);
      expect(await uncapable.json()).toMatchObject({
        error: { code: "AGENT_HAS_NO_CAPABILITIES" },
      });

      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, agentId))
        .orderBy(auditEvents.createdAt);
      expect(audit?.metadata).toMatchObject({
        previousActive: false,
        nextActive: true,
      });
    } finally {
      await cleanupAgents([agentId, uncapableAgentId], administrator.userId);
    }
  });

  it("lists definitions and tasks without leases or raw payloads", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const agentId = await createAgent({
      capabilities: ["structured_output"],
      active: true,
    });
    const secret = `sk-task-${randomUUID()}`;
    const [task] = await testDb
      .insert(agentTasks)
      .values({
        taskType: "structured_summary",
        agentId,
        input: { apiKey: secret, text: "Readable task text" },
        correlationId: `correlation-${randomUUID()}`,
      })
      .returning({ id: agentTasks.id });
    try {
      const agentsResponse = await listAgents(
        new Request("http://localhost/api/admin/agents", {
          headers: administrator.headers,
        }),
      );
      expect(agentsResponse.status).toBe(200);
      const agentsText = await agentsResponse.text();
      expect(agentsText).toContain(agentId);
      expect(agentsText).not.toContain("permissionScope");
      expect(agentsText).not.toContain("leaseTokenHash");

      const tasksResponse = await listAgentTasks(
        new Request(
          `http://localhost/api/admin/agents/tasks?agentId=${agentId}`,
          { headers: administrator.headers },
        ),
      );
      expect(tasksResponse.status).toBe(200);
      const tasksText = await tasksResponse.text();
      expect(tasksText).toContain(task.id);
      expect(tasksText).not.toContain(secret);
      expect(tasksText).not.toContain("leaseTokenHash");

      const payloadResponse = await listAgentTasks(
        new Request(
          `http://localhost/api/admin/agents/tasks?agentId=${agentId}&includePayload=true`,
          { headers: administrator.headers },
        ),
      );
      expect(payloadResponse.status).toBe(200);
      const payloadText = await payloadResponse.text();
      expect(payloadText).not.toContain(secret);
      expect(payloadText).toContain("[redacted]");
      expect(payloadText).toContain("Readable task text");
    } finally {
      await cleanupAgents([agentId], administrator.userId);
    }
  });
});

async function cleanupAgents(agentIds: string[], administratorId: string) {
  if (!testDb) return;
  await testDb.delete(agentTasks).where(inArray(agentTasks.agentId, agentIds));
  await testDb
    .delete(auditEvents)
    .where(inArray(auditEvents.targetId, agentIds));
  await testDb
    .delete(agentDefinitions)
    .where(inArray(agentDefinitions.id, agentIds));
  await testDb.delete(users).where(inArray(users.id, [administratorId]));
}
