import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  configurationEntries,
  configurationHistory,
} from "@/server/db/schema";
import {
  configurationPath,
  getConfigurationDefinitionByPath,
  listConfigurationDefinitions,
  type ConfigurationPath,
  type ConfigurationValues,
} from "@/modules/configuration/registry";

export type ConfigurationEntrySummary = {
  id: string;
  namespace: string;
  key: string;
  path: string;
  value: unknown;
  schemaVersion: number;
  updatedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ConfigurationSetting = {
  path: string;
  value: unknown;
  source: "stored" | "default";
  entry: ConfigurationEntrySummary | null;
};

export type ConfigurationHistoryEntry = {
  id: string;
  entryId: string;
  previousValue: unknown;
  nextValue: unknown;
  changeReason: string;
  actorUserId: string | null;
  createdAt: Date;
};

export type ConfigurationChangeResult = {
  entry: ConfigurationEntrySummary;
  history: ConfigurationHistoryEntry;
  changed: boolean;
};

const changeReasonSchema = z.string().trim().min(3).max(500);

function toStoredValue(value: unknown): Record<string, unknown> | string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  throw new Error("Configuration values must be JSON objects or strings");
}

function summarizeEntry(
  row: typeof configurationEntries.$inferSelect,
): ConfigurationEntrySummary {
  return {
    id: row.id,
    namespace: row.namespace,
    key: row.key,
    path: configurationPath(row.namespace, row.key),
    value: row.value,
    schemaVersion: row.schemaVersion,
    updatedByUserId: row.updatedByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function summarizeHistory(
  row: typeof configurationHistory.$inferSelect,
): ConfigurationHistoryEntry {
  return {
    id: row.id,
    entryId: row.entryId,
    previousValue: row.previousValue,
    nextValue: row.nextValue,
    changeReason: row.changeReason,
    actorUserId: row.actorUserId,
    createdAt: row.createdAt,
  };
}

async function lockSetting(
  transaction: Parameters<Parameters<typeof db.transaction>[0]>[0],
  path: string,
) {
  await transaction.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${path}, 0))`,
  );
}

export async function getConfigurationValue<K extends ConfigurationPath>(
  path: K,
): Promise<ConfigurationValues[K]> {
  const setting = await getConfigurationSetting(path);
  return setting.value as ConfigurationValues[K];
}

export async function getConfigurationSetting(
  path: string,
): Promise<ConfigurationSetting> {
  const definition = getConfigurationDefinitionByPath(path);
  const [entry] = await db
    .select()
    .from(configurationEntries)
    .where(
      and(
        eq(configurationEntries.namespace, definition.namespace),
        eq(configurationEntries.key, definition.key),
      ),
    )
    .limit(1);
  if (!entry) {
    return {
      path,
      value: definition.defaultValue,
      source: "default",
      entry: null,
    };
  }
  return {
    path,
    value: definition.schema.parse(entry.value),
    source: "stored",
    entry: summarizeEntry(entry),
  };
}

export async function listConfigurationEntries(): Promise<
  ConfigurationEntrySummary[]
> {
  const rows = await db
    .select()
    .from(configurationEntries)
    .orderBy(
      desc(configurationEntries.updatedAt),
      desc(configurationEntries.id),
    );
  return rows.map(summarizeEntry);
}

/**
 * Validates before touching the database, so an invalid value writes nothing.
 * Every successful write appends a history snapshot and an audit event.
 */
export async function setConfigurationValue(input: {
  path: string;
  value: unknown;
  changeReason: string;
  actorUserId?: string | null;
}): Promise<ConfigurationChangeResult> {
  const definition = getConfigurationDefinitionByPath(input.path);
  const value = definition.schema.parse(input.value);
  const changeReason = changeReasonSchema.parse(input.changeReason);
  const storedValue = toStoredValue(value);
  return db.transaction(async (transaction) => {
    await lockSetting(transaction, input.path);
    const [existing] = await transaction
      .select()
      .from(configurationEntries)
      .where(
        and(
          eq(configurationEntries.namespace, definition.namespace),
          eq(configurationEntries.key, definition.key),
        ),
      )
      .limit(1)
      .for("update");
    const now = new Date();
    let entry: typeof configurationEntries.$inferSelect | undefined;
    if (existing) {
      [entry] = await transaction
        .update(configurationEntries)
        .set({
          value: storedValue,
          schemaVersion: definition.schemaVersion,
          updatedByUserId: input.actorUserId ?? null,
          updatedAt: now,
        })
        .where(eq(configurationEntries.id, existing.id))
        .returning();
    } else {
      [entry] = await transaction
        .insert(configurationEntries)
        .values({
          namespace: definition.namespace,
          key: definition.key,
          value: storedValue,
          schemaVersion: definition.schemaVersion,
          updatedByUserId: input.actorUserId ?? null,
          updatedAt: now,
        })
        .returning();
    }
    if (!entry) throw new Error("Configuration entry could not be stored");
    const [history] = await transaction
      .insert(configurationHistory)
      .values({
        entryId: entry.id,
        previousValue: existing?.value ?? null,
        nextValue: storedValue,
        changeReason,
        actorUserId: input.actorUserId ?? null,
      })
      .returning();
    if (!history) throw new Error("Configuration history could not be stored");
    await transaction.insert(auditEvents).values({
      actorUserId: input.actorUserId ?? null,
      action: "configuration.entry_updated",
      targetType: "configuration_entry",
      targetId: entry.id,
      metadata: {
        namespace: definition.namespace,
        key: definition.key,
        schemaVersion: definition.schemaVersion,
        changeReason,
        historyId: history.id,
      },
    });
    return {
      entry: summarizeEntry(entry),
      history: summarizeHistory(history),
      changed: !isDeepStrictEqual(existing?.value ?? null, storedValue),
    };
  });
}

/** Restores the value recorded as `nextValue` by a prior history entry. */
export async function rollbackConfiguration(input: {
  path: string;
  historyId: string;
  actorUserId?: string | null;
  changeReason?: string;
}): Promise<ConfigurationChangeResult> {
  const definition = getConfigurationDefinitionByPath(input.path);
  const historyId = z.string().uuid().parse(input.historyId);
  return db.transaction(async (transaction) => {
    await lockSetting(transaction, input.path);
    const [entry] = await transaction
      .select()
      .from(configurationEntries)
      .where(
        and(
          eq(configurationEntries.namespace, definition.namespace),
          eq(configurationEntries.key, definition.key),
        ),
      )
      .limit(1)
      .for("update");
    if (!entry) {
      throw new Error("Configuration setting has no stored value to roll back");
    }
    const [target] = await transaction
      .select()
      .from(configurationHistory)
      .where(
        and(
          eq(configurationHistory.id, historyId),
          eq(configurationHistory.entryId, entry.id),
        ),
      )
      .limit(1);
    if (!target) {
      throw new Error(
        "Configuration history entry was not found for this setting",
      );
    }
    const restored = definition.schema.parse(target.nextValue);
    const storedValue = toStoredValue(restored);
    const now = new Date();
    const [updated] = await transaction
      .update(configurationEntries)
      .set({
        value: storedValue,
        schemaVersion: definition.schemaVersion,
        updatedByUserId: input.actorUserId ?? null,
        updatedAt: now,
      })
      .where(eq(configurationEntries.id, entry.id))
      .returning();
    if (!updated) throw new Error("Configuration entry could not be updated");
    const changeReason =
      input.changeReason ??
      `Rollback to configuration history entry ${historyId}`;
    const [history] = await transaction
      .insert(configurationHistory)
      .values({
        entryId: entry.id,
        previousValue: entry.value,
        nextValue: storedValue,
        changeReason: changeReasonSchema.parse(changeReason),
        actorUserId: input.actorUserId ?? null,
      })
      .returning();
    if (!history) throw new Error("Configuration history could not be stored");
    await transaction.insert(auditEvents).values({
      actorUserId: input.actorUserId ?? null,
      action: "configuration.entry_rolled_back",
      targetType: "configuration_entry",
      targetId: entry.id,
      metadata: {
        namespace: definition.namespace,
        key: definition.key,
        restoredHistoryId: historyId,
        historyId: history.id,
      },
    });
    return {
      entry: summarizeEntry(updated),
      history: summarizeHistory(history),
      changed: !isDeepStrictEqual(entry.value, storedValue),
    };
  });
}

export async function listConfigurationHistory(
  path: string,
  limit = 50,
): Promise<ConfigurationHistoryEntry[]> {
  const definition = getConfigurationDefinitionByPath(path);
  const bounded = Math.max(1, Math.min(200, Math.trunc(limit)));
  const rows = await db
    .select({ history: configurationHistory })
    .from(configurationHistory)
    .innerJoin(
      configurationEntries,
      eq(configurationHistory.entryId, configurationEntries.id),
    )
    .where(
      and(
        eq(configurationEntries.namespace, definition.namespace),
        eq(configurationEntries.key, definition.key),
      ),
    )
    .orderBy(
      desc(configurationHistory.createdAt),
      desc(configurationHistory.id),
    )
    .limit(bounded);
  return rows.map((row) => summarizeHistory(row.history));
}

export type EffectiveConfigurationEntry = {
  namespace: string;
  key: string;
  path: string;
  value: unknown;
  source: "database" | "default";
  valid: boolean;
  validationError: string | null;
  schemaVersion: number;
  storedSchemaVersion: number | null;
  updatedAt: Date | null;
};

export type EffectiveConfigurationNamespace = {
  namespace: string;
  entries: EffectiveConfigurationEntry[];
  invalidCount: number;
};

/**
 * Resolves every registered key in a namespace. A stored value that no longer
 * matches its schema falls back to the safe default and is reported instead of
 * crashing the caller.
 */
export async function resolveEffectiveConfiguration(
  namespace: string,
): Promise<EffectiveConfigurationNamespace> {
  const definitions = listConfigurationDefinitions()
    .filter((definition) => definition.namespace === namespace)
    .sort((left, right) => left.path.localeCompare(right.path));
  if (definitions.length === 0) {
    throw new Error(`Unknown configuration namespace: ${namespace}`);
  }
  const storedRows = await db
    .select()
    .from(configurationEntries)
    .where(eq(configurationEntries.namespace, namespace));
  const storedByKey = new Map(storedRows.map((row) => [row.key, row]));
  const entries: EffectiveConfigurationEntry[] = definitions.map(
    (definition) => {
      const row = storedByKey.get(definition.key);
      const base = {
        namespace: definition.namespace,
        key: definition.key,
        path: definition.path,
        schemaVersion: definition.schemaVersion,
      };
      if (!row) {
        return {
          ...base,
          value: definition.defaultValue,
          source: "default",
          valid: true,
          validationError: null,
          storedSchemaVersion: null,
          updatedAt: null,
        };
      }
      const parsed = getConfigurationDefinitionByPath(
        definition.path,
      ).schema.safeParse(row.value);
      if (!parsed.success) {
        return {
          ...base,
          value: definition.defaultValue,
          source: "default",
          valid: false,
          validationError: parsed.error.issues
            .map(
              (issue) => `${issue.path.join(".") || "value"}: ${issue.message}`,
            )
            .join("; "),
          storedSchemaVersion: row.schemaVersion,
          updatedAt: row.updatedAt,
        };
      }
      return {
        ...base,
        value: parsed.data,
        source: "database",
        valid: true,
        validationError: null,
        storedSchemaVersion: row.schemaVersion,
        updatedAt: row.updatedAt,
      };
    },
  );
  return {
    namespace,
    entries,
    invalidCount: entries.filter((entry) => !entry.valid).length,
  };
}

export type ConfigurationChangeValidation = {
  namespace: string;
  key: string;
  path: string;
  valid: boolean;
  normalizedValue: unknown | null;
  issues: Array<{ path: string; message: string }>;
};

/**
 * Dry-run validation of a configuration change. It performs no database
 * access and writes nothing; the normalized value is the parsed form that
 * would be stored.
 */
export function validateConfigurationChange(input: {
  namespace: string;
  key: string;
  value: unknown;
  actorUserId?: string | null;
  rationale?: string;
}): ConfigurationChangeValidation {
  const namespace = z.string().trim().min(1).max(120).parse(input.namespace);
  const key = z.string().trim().min(1).max(160).parse(input.key);
  const path = configurationPath(namespace, key);
  if (input.actorUserId !== undefined && input.actorUserId !== null) {
    z.string().uuid().parse(input.actorUserId);
  }
  if (input.rationale !== undefined) {
    changeReasonSchema.parse(input.rationale);
  }
  const definition = listConfigurationDefinitions().find(
    (candidate) => candidate.path === path,
  );
  if (!definition) {
    return {
      namespace,
      key,
      path,
      valid: false,
      normalizedValue: null,
      issues: [
        {
          path: "",
          message: `Unknown configuration setting: ${path}. Register it in the configuration registry first.`,
        },
      ],
    };
  }
  const parsed = getConfigurationDefinitionByPath(path).schema.safeParse(
    input.value,
  );
  if (!parsed.success) {
    return {
      namespace,
      key,
      path,
      valid: false,
      normalizedValue: null,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    };
  }
  return {
    namespace,
    key,
    path,
    valid: true,
    normalizedValue: parsed.data,
    issues: [],
  };
}
