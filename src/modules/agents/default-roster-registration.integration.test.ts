import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import { agentDefinitions, auditEvents } from "@/server/db/schema";
import { defaultAgentRoleKeys } from "@/modules/agents/default-roster";
import {
  defaultAgentRegistrationAuditAction,
  registerDefaultAgents,
  selectDefaultAgentRoles,
} from "@/modules/agents/default-roster-registration";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function cleanup(version: string): Promise<void> {
  if (!testDb) return;
  const rows = await testDb
    .select({ id: agentDefinitions.id })
    .from(agentDefinitions)
    .where(
      and(
        inArray(agentDefinitions.agentKey, [...defaultAgentRoleKeys]),
        eq(agentDefinitions.version, version),
      ),
    );
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);
  await testDb.delete(auditEvents).where(inArray(auditEvents.targetId, ids));
  await testDb
    .delete(agentDefinitions)
    .where(inArray(agentDefinitions.id, ids));
}

async function listDefinitions(version: string) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  return testDb
    .select()
    .from(agentDefinitions)
    .where(
      and(
        inArray(agentDefinitions.agentKey, [...defaultAgentRoleKeys]),
        eq(agentDefinitions.version, version),
      ),
    );
}

async function listRegistrationAudits(version: string) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  return testDb
    .select({ id: auditEvents.id, targetId: auditEvents.targetId })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.action, defaultAgentRegistrationAuditAction),
        sql`${auditEvents.metadata}->>'version' = ${version}`,
      ),
    );
}

integrationDescribe("default agent registration", () => {
  it("registers the seven roles idempotently and audits each registration", async () => {
    const version = randomUUID();
    try {
      const first = await registerDefaultAgents({ version });
      const second = await registerDefaultAgents({ version });
      expect(first).toHaveLength(7);
      expect(second).toHaveLength(7);
      expect(first.every((row) => row.agentId !== null)).toBe(true);
      expect(second.map((row) => row.agentId)).toEqual(
        first.map((row) => row.agentId),
      );

      const definitions = await listDefinitions(version);
      expect(definitions).toHaveLength(7);
      expect(definitions.map((row) => row.agentKey).sort()).toEqual(
        [...defaultAgentRoleKeys].sort(),
      );
      for (const definition of definitions) {
        expect(definition.active).toBe(false);
        expect(definition.autonomyLevel).toBe("propose");
        expect(definition.allowedTools).toEqual([]);
        expect(definition.role).toBe("specialist");
      }

      const audits = await listRegistrationAudits(version);
      expect(audits).toHaveLength(14);
    } finally {
      await cleanup(version);
    }
  });

  it("writes nothing on a dry run", async () => {
    const version = randomUUID();
    try {
      const results = await registerDefaultAgents({ dryRun: true, version });
      expect(results).toHaveLength(7);
      expect(results.every((row) => row.agentId === null)).toBe(true);
      expect(await listDefinitions(version)).toHaveLength(0);
      expect(await listRegistrationAudits(version)).toHaveLength(0);
    } finally {
      await cleanup(version);
    }
  });

  it.each(["monitoring", "integrity"])(
    "refuses activation for %s because it has no model assignment",
    async (agentKey) => {
      const version = randomUUID();
      try {
        await expect(
          registerDefaultAgents({
            only: [agentKey],
            activate: true,
            version,
          }),
        ).rejects.toMatchObject({ code: "model_assignment_required" });
        expect(await listDefinitions(version)).toHaveLength(0);
        expect(await listRegistrationAudits(version)).toHaveLength(0);
      } finally {
        await cleanup(version);
      }
    },
  );

  it("selects only requested roles and rejects unknown keys", async () => {
    const version = randomUUID();
    try {
      expect(
        selectDefaultAgentRoles(["integrity", "monitoring"]).map(
          (role) => role.agentKey,
        ),
      ).toEqual(["monitoring", "integrity"]);
      await expect(
        registerDefaultAgents({ only: ["not-a-role"], version }),
      ).rejects.toThrow(/Unknown default agent role/);
      expect(await listDefinitions(version)).toHaveLength(0);
    } finally {
      await cleanup(version);
    }
  });
});

afterAll(async () => {
  await client?.end();
});
