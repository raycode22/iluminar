import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  configurationRegistry,
  getConfigurationDefinitionByPath,
} from "@/modules/configuration/registry";
import {
  getConfigurationSetting,
  setConfigurationValue,
} from "@/modules/configuration/settings";

export type ConfigurationIssue = {
  code: string;
  path: (string | number)[];
  message: string;
};

export class ConfigurationValidationError extends Error {
  readonly issues: ConfigurationIssue[];
  constructor(issues: ConfigurationIssue[]) {
    super("Configuration validation failed");
    this.name = "ConfigurationValidationError";
    this.issues = issues;
  }
}

export class ConfigurationNamespaceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ConfigurationNamespaceError";
    this.code = code;
  }
}

export function isRegisteredConfigurationPath(path: string): boolean {
  return path in configurationRegistry;
}

export function namespaceConfigurationPaths(namespace: string): string[] {
  return Object.keys(configurationRegistry).filter((path) =>
    path.startsWith(`${namespace}.`),
  );
}

function formatIssue(issue: z.core.$ZodIssue): string {
  const path = issue.path.length ? issue.path.join(".") : "(root)";
  return `${path}: ${issue.message}`;
}

export type NamespaceConfiguration = {
  values: unknown;
  definitions: Array<{
    namespace: string;
    key: string;
    description: string;
    source: "database" | "default";
    valid: boolean;
    error: string | null;
  }>;
};

/**
 * Reads a namespace from the configuration registry. Core's
 * resolveEffectiveConfiguration is not available in this workspace, so the
 * registry entry is read directly and the source is marked.
 */
export async function readNamespaceConfiguration(
  namespace: string,
  description: string,
): Promise<NamespaceConfiguration> {
  const paths = namespaceConfigurationPaths(namespace);
  if (paths.length !== 1) {
    throw new ConfigurationNamespaceError(
      "NAMESPACE_NOT_SUPPORTED",
      `Namespace ${namespace} must have exactly one registered configuration path`,
    );
  }
  const path = paths[0];
  const definition = getConfigurationDefinitionByPath(path);
  const setting = await getConfigurationSetting(path);
  const parsed = definition.schema.safeParse(setting.value);
  return {
    values: parsed.success ? parsed.data : setting.value,
    definitions: [
      {
        namespace: definition.namespace,
        key: definition.key,
        description,
        source: setting.source === "stored" ? "database" : "default",
        valid: parsed.success,
        error: parsed.success
          ? null
          : parsed.error.issues.map(formatIssue).join("; "),
      },
    ],
  };
}

/**
 * Validates every supplied field against the registry schema, rejects unknown
 * keys, and only then writes. Core's validateConfigurationChange is not
 * available, so the registry schema is the validator. A namespace with one
 * path is written atomically by setConfigurationValue.
 */
export async function updateNamespaceConfiguration(input: {
  namespace: string;
  values: Record<string, unknown>;
  rationale: string;
  actorUserId: string;
}): Promise<{
  changedKeys: string[];
  historyId: string | null;
  value: unknown;
}> {
  const paths = namespaceConfigurationPaths(input.namespace);
  if (paths.length !== 1) {
    throw new ConfigurationNamespaceError(
      "NAMESPACE_NOT_SUPPORTED",
      `Namespace ${input.namespace} must have exactly one registered configuration path`,
    );
  }
  const path = paths[0];
  const definition = getConfigurationDefinitionByPath(path);
  const current = await getConfigurationSetting(path);
  const currentValue =
    current.value && typeof current.value === "object"
      ? (current.value as Record<string, unknown>)
      : {};
  const merged = { ...currentValue, ...input.values };
  const parsed = definition.schema.parse(merged) as Record<string, unknown>;

  const unknownKeys = Object.keys(input.values).filter(
    (key) => !(key in parsed),
  );
  if (unknownKeys.length > 0) {
    throw new ConfigurationValidationError(
      unknownKeys.map((key) => ({
        code: "custom",
        path: [key],
        message: "Unknown configuration key",
      })),
    );
  }

  const changedKeys = Object.keys(input.values).filter(
    (key) => !isDeepStrictEqual(currentValue[key], parsed[key]),
  );
  if (changedKeys.length === 0) {
    return { changedKeys: [], historyId: null, value: parsed };
  }

  const result = await setConfigurationValue({
    path,
    value: parsed,
    changeReason: input.rationale,
    actorUserId: input.actorUserId,
  });
  return {
    changedKeys,
    historyId: result.history.id,
    value: result.entry.value,
  };
}
