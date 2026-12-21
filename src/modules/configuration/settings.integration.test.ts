import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  configurationEntries,
  configurationHistory,
} from "@/server/db/schema";
import {
  getConfigurationSetting,
  getConfigurationValue,
  listConfigurationHistory,
  resolveEffectiveConfiguration,
  rollbackConfiguration,
  setConfigurationValue,
  validateConfigurationChange,
} from "@/modules/configuration/settings";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function cleanup(entryIds: string[]) {
  if (!testDb || entryIds.length === 0) return;
  await testDb
    .delete(auditEvents)
    .where(inArray(auditEvents.targetId, entryIds));
  await testDb
    .delete(configurationHistory)
    .where(inArray(configurationHistory.entryId, entryIds));
  await testDb
    .delete(configurationEntries)
    .where(inArray(configurationEntries.id, entryIds));
}

integrationDescribe("configuration settings", () => {
  it("sets, reads, and records history for a validated value", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const entryIds: string[] = [];
    try {
      expect(await getConfigurationValue("ui.defaults")).toMatchObject({
        siteName: "Iluminar",
        theme: "system",
      });
      const result = await setConfigurationValue({
        path: "ui.defaults",
        value: { siteName: "Iluminar Control", theme: "dark" },
        changeReason: "Control Center test update",
        actorUserId: null,
      });
      entryIds.push(result.entry.id);
      expect(result.changed).toBe(true);
      expect(result.entry).toMatchObject({
        path: "ui.defaults",
        namespace: "ui",
        key: "defaults",
      });
      expect(result.history.previousValue).toBeNull();
      expect(await getConfigurationValue("ui.defaults")).toMatchObject({
        siteName: "Iluminar Control",
        theme: "dark",
        timeZone: "Asia/Manila",
      });
      const setting = await getConfigurationSetting("ui.defaults");
      expect(setting.source).toBe("stored");
      const history = await listConfigurationHistory("ui.defaults", 10);
      expect(history).toHaveLength(1);
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, result.entry.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "configuration.entry_updated",
        targetType: "configuration_entry",
      });
      expect(audits[0]?.metadata).toMatchObject({
        namespace: "ui",
        key: "defaults",
        changeReason: "Control Center test update",
      });
    } finally {
      await cleanup(entryIds);
    }
  });

  it("writes nothing when the value is invalid", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const entryIds: string[] = [];
    try {
      const baseline = await setConfigurationValue({
        path: "ui.defaults",
        value: { siteName: "Iluminar", theme: "dark" },
        changeReason: "Valid baseline",
      });
      entryIds.push(baseline.entry.id);
      const before = await testDb
        .select()
        .from(configurationEntries)
        .where(eq(configurationEntries.id, baseline.entry.id));
      const historyBefore = await testDb
        .select()
        .from(configurationHistory)
        .where(eq(configurationHistory.entryId, baseline.entry.id));
      await expect(
        setConfigurationValue({
          path: "ui.defaults",
          value: { theme: "neon" },
          changeReason: "Invalid theme",
        }),
      ).rejects.toThrow();
      await expect(
        setConfigurationValue({
          path: "ui.not-registered",
          value: { anything: true },
          changeReason: "Unknown path",
        }),
      ).rejects.toThrow(/Unknown configuration setting/);
      expect(
        await testDb
          .select()
          .from(configurationEntries)
          .where(eq(configurationEntries.id, baseline.entry.id)),
      ).toEqual(before);
      expect(
        await testDb
          .select()
          .from(configurationHistory)
          .where(eq(configurationHistory.entryId, baseline.entry.id)),
      ).toEqual(historyBefore);
    } finally {
      await cleanup(entryIds);
    }
  });

  it("rolls back to a prior history entry and audits the change", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const entryIds: string[] = [];
    // Other files share this database, so assert relative to the baseline
    // rather than assuming an empty history for the path.
    const baseline = (
      await listConfigurationHistory("registration.policy", 1000)
    ).length;
    try {
      const first = await setConfigurationValue({
        path: "registration.policy",
        value: "closed",
        changeReason: "First policy",
      });
      entryIds.push(first.entry.id);
      await setConfigurationValue({
        path: "registration.policy",
        value: "open",
        changeReason: "Second policy",
      });
      expect(await getConfigurationValue("registration.policy")).toBe("open");
      const history = await listConfigurationHistory("registration.policy", 10);
      expect(history).toHaveLength(baseline + 2);
      const firstChange = history[baseline + 1]!;
      const rollback = await rollbackConfiguration({
        path: "registration.policy",
        historyId: firstChange.id,
      });
      expect(rollback.changed).toBe(true);
      expect(await getConfigurationValue("registration.policy")).toBe("closed");
      const after = await listConfigurationHistory("registration.policy", 10);
      expect(after).toHaveLength(baseline + 3);
      expect(after[0]?.changeReason).toContain("Rollback");
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, rollback.entry.id));
      expect(
        audits.some(
          (audit) => audit.action === "configuration.entry_rolled_back",
        ),
      ).toBe(true);
      await expect(
        rollbackConfiguration({
          path: "registration.policy",
          historyId: firstChange.id,
        }),
      ).resolves.toMatchObject({ changed: false });
    } finally {
      await cleanup(entryIds);
    }
  });
});

integrationDescribe("effective configuration", () => {
  it("returns defaults when nothing is stored", async () => {
    const resolved = await resolveEffectiveConfiguration("system");
    expect(resolved.namespace).toBe("system");
    expect(resolved.invalidCount).toBe(0);
    const operations = resolved.entries.find(
      (entry) => entry.path === "system.operations",
    );
    expect(operations).toMatchObject({
      source: "default",
      valid: true,
      validationError: null,
      storedSchemaVersion: null,
      updatedAt: null,
    });
    expect(operations?.value).toMatchObject({
      maintenanceMode: { enabled: false },
      sessionRetentionDays: 7,
    });
  });

  it("prefers a database value over the default", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const entryIds: string[] = [];
    try {
      const change = await setConfigurationValue({
        path: "system.operations",
        value: { sessionRetentionDays: 30 },
        changeReason: "Effective configuration precedence test",
      });
      entryIds.push(change.entry.id);
      const resolved = await resolveEffectiveConfiguration("system");
      const operations = resolved.entries.find(
        (entry) => entry.path === "system.operations",
      );
      expect(operations).toMatchObject({
        source: "database",
        valid: true,
      });
      expect(operations?.value).toMatchObject({
        sessionRetentionDays: 30,
        defaultTimeZone: "Asia/Manila",
      });
    } finally {
      await cleanup(entryIds);
    }
  });

  it("falls back to the default and reports an invalid stored value", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const entryIds: string[] = [];
    try {
      const [row] = await testDb
        .insert(configurationEntries)
        .values({
          namespace: "system",
          key: "operations",
          value: { sessionRetentionDays: 999 },
          schemaVersion: 1,
        })
        .returning();
      entryIds.push(row.id);
      const resolved = await resolveEffectiveConfiguration("system");
      expect(resolved.invalidCount).toBe(1);
      const operations = resolved.entries.find(
        (entry) => entry.path === "system.operations",
      );
      expect(operations).toMatchObject({
        source: "default",
        valid: false,
        storedSchemaVersion: 1,
      });
      expect(operations?.validationError).toContain("sessionRetentionDays");
      expect(operations?.value).toMatchObject({ sessionRetentionDays: 7 });
      await expect(
        resolveEffectiveConfiguration("unknown_namespace"),
      ).rejects.toThrow(/Unknown configuration namespace/);
    } finally {
      await cleanup(entryIds);
    }
  });

  it("validates changes without writing and rejects bounded values", async () => {
    const before = await testDb!.select().from(configurationEntries);
    const invalid = validateConfigurationChange({
      namespace: "system",
      key: "operations",
      value: { sessionRetentionDays: 0 },
      rationale: "Bounded numeric rejection",
    });
    expect(invalid).toMatchObject({ valid: false, normalizedValue: null });
    expect(invalid.issues[0]).toMatchObject({
      path: "sessionRetentionDays",
    });
    const unknown = validateConfigurationChange({
      namespace: "system",
      key: "not_registered",
      value: {},
    });
    expect(unknown.valid).toBe(false);
    expect(unknown.issues[0]?.message).toContain("Unknown configuration");
    const valid = validateConfigurationChange({
      namespace: "system",
      key: "operations",
      value: { sessionRetentionDays: 30 },
    });
    expect(valid.valid).toBe(true);
    expect(valid.normalizedValue).toMatchObject({
      sessionRetentionDays: 30,
      maintenanceMode: { enabled: false, message: "" },
    });
    expect(await testDb!.select().from(configurationEntries)).toEqual(before);
    await expect(
      setConfigurationValue({
        path: "system.operations",
        value: { sessionRetentionDays: 0 },
        changeReason: "Invalid writes must not persist",
      }),
    ).rejects.toThrow();
    expect(await testDb!.select().from(configurationEntries)).toEqual(before);
  });
});

afterAll(async () => {
  await client?.end();
});
