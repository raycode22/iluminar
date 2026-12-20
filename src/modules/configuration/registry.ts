import { z } from "zod";

/**
 * Typed registry for the administrator Control Center. Every persisted setting
 * is addressed by a dotted path and validated by exactly one schema here.
 * Defaults are safe: nothing is enabled or exposed until an administrator
 * stores an explicit value.
 */

export const aiRoutingSchema = z.object({
  defaultProvider: z.string().trim().min(1).max(80).default("google_ai_studio"),
  defaultModel: z.string().trim().min(1).max(200).default("gemma-4-31b-it"),
  /** Task type -> explicit provider/model assignment. */
  tasks: z
    .record(
      z.string().trim().min(1).max(120),
      z.object({
        provider: z.string().trim().min(1).max(80),
        model: z.string().trim().min(1).max(200),
      }),
    )
    .default({}),
});

export const aiLimitsSchema = z.object({
  maxTokensPerRequest: z.number().int().positive().default(4096),
  maxOutputTokens: z.number().int().positive().default(2048),
  timeoutSeconds: z.number().int().min(5).max(120).default(30),
});

export const newsProvidersSchema = z.object({
  providers: z
    .record(
      z.string().trim().min(1).max(80),
      z.object({
        enabled: z.boolean().default(false),
        eligibility: z
          .enum(["development_only", "production_allowed", "blocked"])
          .default("development_only"),
      }),
    )
    .default({}),
});

export const ingestionScheduleSchema = z.object({
  pollIntervalSeconds: z.number().int().min(60).max(86_400).default(3600),
  maxRetries: z.number().int().min(0).max(10).default(3),
  retryDelaySeconds: z.number().int().min(1).max(3600).default(60),
});

const boundedThreshold = z.number().min(0).max(100);

export const analysisMethodologySchema = z.object({
  /** Method name -> active methodology version id (legacy general map). */
  activeMethodologyVersionIds: z
    .record(z.string().trim().min(1).max(200), z.string().uuid())
    .default({}),
  /** Explicit role handles; null means no version is active yet. */
  framingMethodologyVersionId: z.string().uuid().nullable().default(null),
  relevanceMethodologyVersionId: z.string().uuid().nullable().default(null),
  /** Reference to a published sensationalism lexicon version, not the lexicon itself. */
  sensationalismLexiconVersion: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .nullable()
    .default(null),
  /** All thresholds are bounded 0-100 so they cannot invert a decision range. */
  analysisThresholds: z
    .object({
      confidenceFloor: boundedThreshold.default(40),
      escalationCeiling: boundedThreshold.default(70),
      minimumStoryMatchScore: boundedThreshold.default(50),
    })
    .default({
      confidenceFloor: 40,
      escalationCeiling: 70,
      minimumStoryMatchScore: 50,
    }),
  /** Placeholder policy; null fields mean the policy is not configured. */
  coverageSufficiencyPolicy: z
    .object({
      enabled: z.boolean().default(false),
      minimumItems: z.number().int().positive().nullable().default(null),
      minimumPublishers: z.number().int().positive().nullable().default(null),
      minimumClassificationCoverage: z
        .number()
        .min(0)
        .max(1)
        .nullable()
        .default(null),
    })
    .default({
      enabled: false,
      minimumItems: null,
      minimumPublishers: null,
      minimumClassificationCoverage: null,
    }),
  reviewEscalationPolicy: z
    .object({
      confidenceThreshold: boundedThreshold.default(70),
      requireEvidence: z.boolean().default(true),
    })
    .default({ confidenceThreshold: 70, requireEvidence: true }),
});

export const systemOperationsSchema = z.object({
  maintenanceMode: z
    .object({
      enabled: z.boolean().default(false),
      message: z.string().trim().max(500).default(""),
    })
    .default({ enabled: false, message: "" }),
  featureAvailability: z
    .object({
      readerAnalysis: z.boolean().default(true),
      adminCenter: z.boolean().default(true),
      backgroundWorkers: z.boolean().default(true),
    })
    .default({
      readerAnalysis: true,
      adminCenter: true,
      backgroundWorkers: true,
    }),
  /** System-wide operational default; ui.defaults governs presentation. */
  defaultTimeZone: z.string().trim().min(1).max(80).default("Asia/Manila"),
  defaultLanguage: z.string().trim().min(2).max(40).default("en"),
  sessionRetentionDays: z.number().int().min(1).max(365).default(7),
});

export const uiDefaultsSchema = z.object({
  siteName: z.string().trim().min(1).max(120).default("Iluminar"),
  defaultLanguage: z.string().trim().min(2).max(40).default("en"),
  timeZone: z.string().trim().min(1).max(80).default("Asia/Manila"),
  theme: z.enum(["system", "light", "dark"]).default("system"),
});

export const registrationPolicySchema = z.enum([
  "open",
  "invite_only",
  "closed",
]);

export type ConfigurationDefinition = {
  namespace: string;
  key: string;
  schemaVersion: number;
  schema: z.ZodType;
  defaultValue: unknown;
};

function define<K extends string, S extends z.ZodType>(
  namespace: string,
  key: K,
  schema: S,
  defaultValue: z.infer<S>,
): ConfigurationDefinition & { schema: S } {
  return {
    namespace,
    key,
    schemaVersion: 1,
    schema,
    defaultValue: schema.parse(defaultValue),
  };
}

export const configurationRegistry = {
  "ai.routing": define(
    "ai",
    "routing",
    aiRoutingSchema,
    aiRoutingSchema.parse({}),
  ),
  "ai.limits": define("ai", "limits", aiLimitsSchema, aiLimitsSchema.parse({})),
  "news.providers": define(
    "news",
    "providers",
    newsProvidersSchema,
    newsProvidersSchema.parse({}),
  ),
  "ingestion.schedule": define(
    "ingestion",
    "schedule",
    ingestionScheduleSchema,
    ingestionScheduleSchema.parse({}),
  ),
  "analysis.methodology": define(
    "analysis",
    "methodology",
    analysisMethodologySchema,
    analysisMethodologySchema.parse({}),
  ),
  "ui.defaults": define(
    "ui",
    "defaults",
    uiDefaultsSchema,
    uiDefaultsSchema.parse({}),
  ),
  "registration.policy": define(
    "registration",
    "policy",
    registrationPolicySchema,
    "invite_only",
  ),
  "system.operations": define(
    "system",
    "operations",
    systemOperationsSchema,
    systemOperationsSchema.parse({}),
  ),
} as const satisfies Record<string, ConfigurationDefinition>;

export type ConfigurationRegistry = typeof configurationRegistry;
export type ConfigurationPath = keyof ConfigurationRegistry;

export type ConfigurationValues = {
  [Path in ConfigurationPath]: z.infer<ConfigurationRegistry[Path]["schema"]>;
};

export function configurationPath(namespace: string, key: string): string {
  return `${namespace}.${key}`;
}

export function getConfigurationDefinition(
  namespace: string,
  key: string,
): ConfigurationDefinition {
  const path = configurationPath(namespace, key);
  const definition = configurationRegistry[path as ConfigurationPath] as
    ConfigurationDefinition | undefined;
  if (!definition) {
    throw new Error(
      `Unknown configuration setting: ${namespace}.${key}. Register it in the configuration registry first.`,
    );
  }
  return definition;
}

export function getConfigurationDefinitionByPath(
  path: string,
): ConfigurationDefinition {
  const definition = configurationRegistry[path as ConfigurationPath] as
    ConfigurationDefinition | undefined;
  if (!definition) {
    throw new Error(
      `Unknown configuration setting: ${path}. Register it in the configuration registry first.`,
    );
  }
  return definition;
}

export function parseConfigurationValue(
  namespace: string,
  key: string,
  value: unknown,
): unknown {
  return getConfigurationDefinition(namespace, key).schema.parse(value);
}

export function assertRegisteredConfigurationPath(
  path: string,
): ConfigurationPath {
  getConfigurationDefinitionByPath(path);
  return path as ConfigurationPath;
}

export function listConfigurationDefinitions(): Array<{
  path: string;
  namespace: string;
  key: string;
  schemaVersion: number;
  defaultValue: unknown;
}> {
  return Object.entries(configurationRegistry).map(([path, definition]) => ({
    path,
    namespace: definition.namespace,
    key: definition.key,
    schemaVersion: definition.schemaVersion,
    defaultValue: definition.defaultValue,
  }));
}
