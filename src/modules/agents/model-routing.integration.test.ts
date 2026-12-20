import { randomBytes, randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  agentUsageRecords,
  auditEvents,
  configurationEntries,
  configurationHistory,
  providerCredentials,
} from "@/server/db/schema";
import {
  missingTaskCapabilities,
  ModelConfigurationError,
  modelProviderRegistry,
  taskCategoryDefinitions,
} from "@/modules/agents/model";
import {
  ModelCredentialUnavailableError,
  resolveGoogleAiStudioCredential,
  resolveModelAssignment,
  testModelConnectivity,
} from "@/modules/agents/model-routing";
import {
  ModelInvocationError,
  type ModelProvider,
} from "@/modules/agents/model";
import type { SubqHttpClient } from "@/modules/agents/subq-snap";
import { setConfigurationValue } from "@/modules/configuration/settings";
import {
  disableProviderCredential,
  storeProviderCredential,
} from "@/modules/configuration/secrets";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const originalGeminiKey = process.env.GEMINI_API_KEY;
const originalEncryptionKey = process.env.CONFIG_ENCRYPTION_KEY;

async function cleanup(input: {
  configurationEntryIds: string[];
  credentialIds: string[];
  modelIdentifiers: string[];
}) {
  if (!testDb) return;
  if (input.configurationEntryIds.length > 0) {
    await testDb
      .delete(auditEvents)
      .where(inArray(auditEvents.targetId, input.configurationEntryIds));
    await testDb
      .delete(configurationHistory)
      .where(
        inArray(configurationHistory.entryId, input.configurationEntryIds),
      );
    await testDb
      .delete(configurationEntries)
      .where(inArray(configurationEntries.id, input.configurationEntryIds));
  }
  for (const credentialId of input.credentialIds) {
    await testDb
      .delete(auditEvents)
      .where(eq(auditEvents.targetId, credentialId));
    await testDb
      .delete(providerCredentials)
      .where(eq(providerCredentials.id, credentialId));
  }
  for (const identifier of input.modelIdentifiers) {
    await testDb
      .delete(agentUsageRecords)
      .where(eq(agentUsageRecords.modelIdentifier, identifier));
  }
}

integrationDescribe("model routing and connectivity", () => {
  it("declares capabilities and reports unimplemented providers as unavailable", () => {
    expect(modelProviderRegistry.google_ai_studio).toMatchObject({
      implemented: true,
      available: true,
      capabilities: expect.objectContaining({
        structuredOutput: true,
        systemInstruction: true,
        streaming: false,
      }),
    });
    expect(
      modelProviderRegistry.google_ai_studio.capabilities?.capabilities,
    ).toEqual(["structured_output", "system_instruction"]);
    expect(modelProviderRegistry.subq).toMatchObject({
      providerKind: "decision",
      implemented: true,
      available: true,
      capabilities: expect.objectContaining({
        structuredOutput: true,
        decisionQuestions: true,
        systemInstruction: false,
        streaming: false,
      }),
    });
    expect(modelProviderRegistry.subq.capabilities?.capabilities).toEqual([
      "structured_output",
      "decision_questions",
    ]);
    expect(modelProviderRegistry.google_ai_studio.providerKind).toBe(
      "text_generation",
    );
    for (const providerKey of ["openai", "anthropic"] as const) {
      expect(modelProviderRegistry[providerKey]).toMatchObject({
        implemented: false,
        available: false,
        capabilities: null,
      });
    }
    const gemma = modelProviderRegistry.google_ai_studio.capabilities!;
    expect(missingTaskCapabilities(gemma, "article_framing")).toEqual([]);
    expect(
      missingTaskCapabilities(
        { ...gemma, capabilities: ["system_instruction"] },
        "article_framing",
      ),
    ).toEqual(["structured_output"]);
    const subq = modelProviderRegistry.subq.capabilities!;
    expect(missingTaskCapabilities(subq, "article_framing")).toEqual([]);
    expect(
      missingTaskCapabilities(
        { ...subq, capabilities: ["structured_output"] },
        "article_framing",
      ),
    ).toEqual(["system_instruction", "decision_questions"]);
    expect(
      taskCategoryDefinitions.story_analysis.requiredCapabilities,
    ).toContain("structured_output");
  });

  it("resolves a supported assignment and rejects unsupported ones without fallback", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const entryIds: string[] = [];
    try {
      const supported = await resolveModelAssignment("article_framing");
      expect(supported).toMatchObject({
        taskCategory: "article_framing",
        providerKey: "google_ai_studio",
        modelIdentifier: "gemma-4-31b-it",
      });

      const subqConfigured = await setConfigurationValue({
        path: "ai.routing",
        value: {
          defaultProvider: "google_ai_studio",
          defaultModel: "gemma-4-31b-it",
          tasks: {
            article_framing: { provider: "subq", model: "subq-snap-1.3" },
          },
        },
        changeReason: "SubQ framing routing test",
      });
      entryIds.push(subqConfigured.entry.id);
      expect(await resolveModelAssignment("article_framing")).toMatchObject({
        taskCategory: "article_framing",
        providerKey: "subq",
        modelIdentifier: "subq-snap-1.3",
      });

      const configured = await setConfigurationValue({
        path: "ai.routing",
        value: {
          defaultProvider: "google_ai_studio",
          defaultModel: "gemma-4-31b-it",
          tasks: {
            article_framing: { provider: "openai", model: "gpt-4o" },
          },
        },
        changeReason: "Routing rejection test",
      });
      entryIds.push(configured.entry.id);
      await expect(resolveModelAssignment("article_framing")).rejects.toThrow(
        ModelConfigurationError,
      );
      await expect(resolveModelAssignment("article_framing")).rejects.toThrow(
        /not implemented/i,
      );

      await setConfigurationValue({
        path: "ai.routing",
        value: {
          defaultProvider: "anthropic",
          defaultModel: "claude-test",
          tasks: {},
        },
        changeReason: "No implicit fallback test",
      });
      await expect(resolveModelAssignment("article_summary")).rejects.toThrow(
        /not implemented/i,
      );

      await setConfigurationValue({
        path: "ai.routing",
        value: {
          defaultProvider: "unknown_provider",
          defaultModel: "unknown-model",
          tasks: {},
        },
        changeReason: "Unknown provider test",
      });
      await expect(resolveModelAssignment("article_summary")).rejects.toThrow(
        /Unknown model provider/,
      );
    } finally {
      await cleanup({
        configurationEntryIds: entryIds,
        credentialIds: [],
        modelIdentifiers: [],
      });
    }
  });

  it("prefers an active encrypted credential over the environment key", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    process.env.CONFIG_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    process.env.GEMINI_API_KEY = "environment-key-value";
    const credentialIds: string[] = [];
    try {
      const stored = await storeProviderCredential({
        providerType: "ai_model",
        providerKey: "google_ai_studio",
        label: `Routing test ${randomUUID()}`,
        secret: "encrypted-credential-secret",
      });
      credentialIds.push(stored.id);
      const resolved = await resolveGoogleAiStudioCredential();
      expect(resolved).toMatchObject({
        providerKey: "google_ai_studio",
        apiKey: "encrypted-credential-secret",
        source: "encrypted_credential",
        credentialId: stored.id,
      });
      expect(JSON.stringify(resolved)).not.toContain("environment-key-value");

      await disableProviderCredential({
        credentialId: stored.id,
        status: "disabled",
      });
      const fromEnvironment = await resolveGoogleAiStudioCredential();
      expect(fromEnvironment).toMatchObject({
        apiKey: "environment-key-value",
        source: "environment",
        credentialId: null,
      });

      delete process.env.GEMINI_API_KEY;
      await expect(resolveGoogleAiStudioCredential()).rejects.toThrow(
        ModelCredentialUnavailableError,
      );
      await expect(resolveGoogleAiStudioCredential()).rejects.toThrow(
        /No active encrypted credential/,
      );
    } finally {
      process.env.GEMINI_API_KEY = originalGeminiKey;
      await cleanup({
        configurationEntryIds: [],
        credentialIds,
        modelIdentifiers: [],
      });
    }
  });

  it("normalizes connectivity results with a fake model and records real requests", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    process.env.GEMINI_API_KEY = "environment-key-value";
    const suffix = randomUUID();
    const modelIdentifier = `fake-connectivity-model-${suffix}`;
    const calls: Array<{ providerKey: string; modelIdentifier: string }> = [];
    try {
      const unsupported = await testModelConnectivity({
        providerKey: "openai",
        model: "gpt-4o",
      });
      expect(unsupported).toMatchObject({
        status: "unsupported_provider",
        usageRecorded: false,
        modelIdentifier: null,
      });

      const ok = await testModelConnectivity({
        providerKey: "google_ai_studio",
        model: modelIdentifier,
        providerFactory: (input) => {
          calls.push(input);
          return {
            provider: `fake-connectivity-${suffix}`,
            modelIdentifier: input.modelIdentifier,
            async generate() {
              return {
                provider: `fake-connectivity-${suffix}`,
                modelIdentifier: input.modelIdentifier,
                text: "OK",
                usage: { inputTokens: 3, outputTokens: 1, totalTokens: 4 },
                metadata: {},
              };
            },
          } satisfies ModelProvider;
        },
      });
      expect(ok).toMatchObject({
        status: "ok",
        modelIdentifier,
        usageRecorded: true,
      });
      expect(calls).toEqual([
        {
          providerKey: "google_ai_studio",
          modelIdentifier,
          apiKey: "environment-key-value",
        },
      ]);
      const usage = await testDb
        .select()
        .from(agentUsageRecords)
        .where(
          and(
            eq(agentUsageRecords.modelIdentifier, modelIdentifier),
            eq(agentUsageRecords.requestCount, 1),
          ),
        );
      expect(usage.length).toBeGreaterThanOrEqual(1);

      const unavailable = await testModelConnectivity({
        providerKey: "google_ai_studio",
        model: `${modelIdentifier}-unavailable`,
        providerFactory: (input) => ({
          provider: "fake",
          modelIdentifier: input.modelIdentifier,
          async generate() {
            throw new ModelInvocationError(
              "Model service is unavailable",
              "unavailable",
              503,
            );
          },
        }),
      });
      expect(unavailable).toMatchObject({
        status: "unavailable",
        usageRecorded: true,
      });

      const notConfigured = await testModelConnectivity({
        providerKey: "google_ai_studio",
        model: `${modelIdentifier}-auth`,
        providerFactory: (input) => ({
          provider: "fake",
          modelIdentifier: input.modelIdentifier,
          async generate() {
            throw new ModelInvocationError(
              "Model authentication failed",
              "authentication",
              401,
            );
          },
        }),
      });
      expect(notConfigured).toMatchObject({
        status: "not_configured",
        usageRecorded: true,
      });
    } finally {
      process.env.GEMINI_API_KEY = originalGeminiKey;
      await cleanup({
        configurationEntryIds: [],
        credentialIds: [],
        modelIdentifiers: [
          modelIdentifier,
          `${modelIdentifier}-unavailable`,
          `${modelIdentifier}-auth`,
        ],
      });
    }
  });

  it("probes SubQ connectivity through the model listing without usage records", async () => {
    const paths: string[] = [];
    const subqClient: SubqHttpClient = {
      async request(input) {
        paths.push(`${input.method} ${input.path}`);
        return { status: 200, body: { data: [{ id: "subq-snap-1.3" }] } };
      },
    };
    const result = await testModelConnectivity({
      providerKey: "subq",
      model: "subq-snap-1.3",
      subqClient,
      timeoutSeconds: 5,
    });
    expect(result).toMatchObject({
      providerKey: "subq",
      modelIdentifier: "subq-snap-1.3",
      status: "ok",
      usageRecorded: false,
    });
    expect(paths).toEqual(["GET /v1/models"]);

    const rejecting: SubqHttpClient = {
      async request() {
        return {
          status: 401,
          body: {
            detail: {
              error_type: "authentication_error",
              message: "invalid key",
            },
          },
        };
      },
    };
    expect(
      await testModelConnectivity({
        providerKey: "subq",
        model: "subq-snap-1.3",
        subqClient: rejecting,
      }),
    ).toMatchObject({ status: "not_configured", usageRecorded: false });
  });
});

afterAll(async () => {
  if (originalEncryptionKey === undefined) {
    delete process.env.CONFIG_ENCRYPTION_KEY;
  } else {
    process.env.CONFIG_ENCRYPTION_KEY = originalEncryptionKey;
  }
  await client?.end();
});
