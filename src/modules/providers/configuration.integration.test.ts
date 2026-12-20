import { randomBytes, randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, notInArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  ingestionProviders,
  providerCredentials,
} from "@/server/db/schema";
import {
  applyNewsProviderSettings,
  checkNewsProviderCredential,
  getNewsProviderConfigurationSummary,
  NewsProviderConfigurationError,
  resolveNewsProviderCredential,
} from "@/modules/providers/configuration";
import {
  disableProviderCredential,
  storeProviderCredential,
} from "@/modules/configuration/secrets";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const providerKey = "newsapi_org" as const;
const originalEnvironmentKey = process.env.NEWSAPIORG_KEY;
const originalEncryptionKey = process.env.CONFIG_ENCRYPTION_KEY;

async function snapshotProviderRow() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [row] = await testDb
    .select()
    .from(ingestionProviders)
    .where(eq(ingestionProviders.providerKey, providerKey));
  return row ?? null;
}

async function restoreProviderRow(
  row: Awaited<ReturnType<typeof snapshotProviderRow>>,
) {
  if (!testDb) return;
  if (row) {
    await testDb
      .update(ingestionProviders)
      .set(row)
      .where(eq(ingestionProviders.providerKey, providerKey));
  } else {
    await testDb
      .delete(ingestionProviders)
      .where(eq(ingestionProviders.providerKey, providerKey));
  }
}

async function auditIdsForProvider() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  return (
    await testDb
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(eq(auditEvents.targetId, providerKey))
  ).map((row) => row.id);
}

async function cleanupCredential(credentialId: string) {
  if (!testDb) return;
  await testDb
    .delete(auditEvents)
    .where(eq(auditEvents.targetId, credentialId));
  await testDb
    .delete(providerCredentials)
    .where(eq(providerCredentials.id, credentialId));
}

integrationDescribe("news provider configuration", () => {
  it("prefers an active encrypted credential, then the environment, then reports missing", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    process.env.CONFIG_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    process.env.NEWSAPIORG_KEY = "environment-newsapi-key-1234";
    const credential = await storeProviderCredential({
      providerType: "news_api",
      providerKey,
      label: `News credential test ${randomUUID()}`,
      secret: "encrypted-newsapi-secret-9876",
    });
    try {
      expect(await resolveNewsProviderCredential(providerKey)).toMatchObject({
        available: true,
        origin: "encrypted_credential",
        maskedHint: "••••9876",
        credentialId: credential.id,
      });
      await disableProviderCredential({
        credentialId: credential.id,
        status: "disabled",
      });
      expect(await resolveNewsProviderCredential(providerKey)).toMatchObject({
        available: true,
        origin: "environment",
        maskedHint: "••••1234",
      });
      delete process.env.NEWSAPIORG_KEY;
      expect(await resolveNewsProviderCredential(providerKey)).toEqual({
        providerKey,
        available: false,
        origin: "missing",
      });
    } finally {
      process.env.NEWSAPIORG_KEY = originalEnvironmentKey;
      await cleanupCredential(credential.id);
    }
  });

  it("never includes secrets in provider summaries", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    process.env.CONFIG_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    process.env.NEWSAPIORG_KEY = "environment-newsapi-key-1234";
    const credential = await storeProviderCredential({
      providerType: "news_api",
      providerKey,
      label: `News credential summary ${randomUUID()}`,
      secret: "super-secret-news-key-9876",
    });
    try {
      const overview = await getNewsProviderConfigurationSummary();
      const serialized = JSON.stringify(overview);
      expect(serialized).not.toContain("super-secret-news-key");
      expect(serialized).not.toContain("environment-newsapi-key");
      const entry = overview.providers.find(
        (provider) => provider.providerKey === providerKey,
      );
      expect(entry?.credential).toMatchObject({
        available: true,
        origin: "encrypted_credential",
        maskedHint: "••••9876",
      });
      expect(overview.precedence).toContain("ingestion_providers row");
      expect(entry?.productionEligibilityNotes.length).toBeGreaterThan(0);
    } finally {
      process.env.NEWSAPIORG_KEY = originalEnvironmentKey;
      await cleanupCredential(credential.id);
    }
  });

  it("refuses production eligibility the adapter does not declare", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const before = await snapshotProviderRow();
    try {
      await expect(
        applyNewsProviderSettings({
          providerKey,
          enabled: true,
          eligibility: "production_eligible",
        }),
      ).rejects.toThrow(NewsProviderConfigurationError);
      expect(await snapshotProviderRow()).toEqual(before);
    } finally {
      await restoreProviderRow(before);
    }
  });

  it("writes the operational row and audits setting changes", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const before = await snapshotProviderRow();
    const auditBefore = await auditIdsForProvider();
    try {
      const result = await applyNewsProviderSettings({
        providerKey,
        enabled: true,
        eligibility: "development_only",
      });
      expect(result).toMatchObject({
        providerKey,
        enabled: true,
        eligibility: "development_only",
      });
      const [row] = await testDb
        .select()
        .from(ingestionProviders)
        .where(eq(ingestionProviders.providerKey, providerKey));
      expect(row).toMatchObject({
        enabled: true,
        eligibility: "development_only",
      });
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, providerKey),
            auditBefore.length > 0
              ? notInArray(auditEvents.id, auditBefore)
              : undefined,
          ),
        );
      expect(
        audits.filter(
          (audit) => audit.action === "news_provider.settings_updated",
        ),
      ).toHaveLength(1);
      const summary = await getNewsProviderConfigurationSummary();
      const entry = summary.providers.find(
        (provider) => provider.providerKey === providerKey,
      );
      expect(entry).toMatchObject({
        enabled: true,
        eligibility: "development_only",
        eligibilitySource: "ingestion_providers",
        operationalRowPresent: true,
      });
    } finally {
      await restoreProviderRow(before);
      await testDb
        .delete(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, providerKey),
            auditBefore.length > 0
              ? notInArray(auditEvents.id, auditBefore)
              : undefined,
          ),
        );
    }
  });

  it("reports missing credentials honestly without a live request", async () => {
    delete process.env.NEWSAPIORG_KEY;
    const check = await checkNewsProviderCredential(providerKey);
    expect(check).toMatchObject({
      providerKey,
      checkScope: "presence_and_format_only",
      liveRequest: false,
      available: false,
      readable: false,
      formatValid: false,
      origin: "missing",
    });
    expect(check.notes.join(" ")).toContain("does not contact the provider");
  });
});

afterAll(async () => {
  process.env.NEWSAPIORG_KEY = originalEnvironmentKey;
  if (originalEncryptionKey === undefined) {
    delete process.env.CONFIG_ENCRYPTION_KEY;
  } else {
    process.env.CONFIG_ENCRYPTION_KEY = originalEncryptionKey;
  }
  await client?.end();
});
