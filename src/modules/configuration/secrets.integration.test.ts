import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import { auditEvents, providerCredentials } from "@/server/db/schema";
import {
  SecretDecryptionError,
  SecretUnavailableError,
  decryptProviderCredentialSecret,
  decryptProviderSecret,
  disableProviderCredential,
  encryptProviderSecret,
  listProviderCredentials,
  maskProviderSecret,
  rotateProviderCredential,
  storeProviderCredential,
} from "@/modules/configuration/secrets";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const keyA = randomBytes(32).toString("base64");
const keyB = randomBytes(32).toString("hex");
const originalKey = process.env.CONFIG_ENCRYPTION_KEY;

beforeAll(() => {
  process.env.CONFIG_ENCRYPTION_KEY = keyA;
});

afterEach(() => {
  process.env.CONFIG_ENCRYPTION_KEY = keyA;
});

describe("provider secret encryption", () => {
  it("round-trips a secret with a unique nonce", () => {
    const first = encryptProviderSecret("super-secret-provider-key-1234");
    const second = encryptProviderSecret("super-secret-provider-key-1234");
    expect(first.nonce).toHaveLength(24);
    expect(first.authTag).toHaveLength(32);
    expect(first.nonce).not.toBe(second.nonce);
    expect(first.ciphertext.equals(second.ciphertext)).toBe(false);
    expect(
      decryptProviderSecret({
        ciphertext: first.ciphertext,
        nonce: first.nonce,
        authTag: first.authTag,
      }),
    ).toBe("super-secret-provider-key-1234");
  });

  it("rejects a wrong key and tampered ciphertext", () => {
    const encrypted = encryptProviderSecret("another-provider-secret-9876");
    process.env.CONFIG_ENCRYPTION_KEY = keyB;
    expect(() =>
      decryptProviderSecret({
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        authTag: encrypted.authTag,
      }),
    ).toThrow(SecretDecryptionError);
    process.env.CONFIG_ENCRYPTION_KEY = keyA;
    const tamperedCiphertext = Buffer.from(encrypted.ciphertext);
    tamperedCiphertext[0] ^= 0xff;
    expect(() =>
      decryptProviderSecret({
        ciphertext: tamperedCiphertext,
        nonce: encrypted.nonce,
        authTag: encrypted.authTag,
      }),
    ).toThrow(SecretDecryptionError);
    const tamperedTag = Buffer.from(encrypted.authTag, "hex");
    tamperedTag[0] ^= 0xff;
    expect(() =>
      decryptProviderSecret({
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        authTag: tamperedTag.toString("hex"),
      }),
    ).toThrow(SecretDecryptionError);
  });

  it("requires a well-formed 32-byte key", () => {
    delete process.env.CONFIG_ENCRYPTION_KEY;
    expect(() => encryptProviderSecret("short-lived-secret")).toThrow(
      SecretUnavailableError,
    );
    process.env.CONFIG_ENCRYPTION_KEY = "not-a-valid-key";
    expect(() => encryptProviderSecret("short-lived-secret")).toThrow(
      SecretUnavailableError,
    );
    process.env.CONFIG_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString("base64");
    expect(() => encryptProviderSecret("short-lived-secret")).toThrow(
      /32-byte/,
    );
    process.env.CONFIG_ENCRYPTION_KEY = keyB;
    const encrypted = encryptProviderSecret("hex-key-secret-value");
    expect(
      decryptProviderSecret({
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        authTag: encrypted.authTag,
      }),
    ).toBe("hex-key-secret-value");
  });

  it("masks all but the last four characters", () => {
    expect(maskProviderSecret("abcdefghijklmnop1234")).toBe("••••1234");
    expect(maskProviderSecret("abc")).toBe("••••");
    expect(maskProviderSecret("abcdefghijklmnop1234")).not.toContain(
      "abcdefghijklmnop",
    );
  });
});

integrationDescribe("provider credential storage", () => {
  it("stores, rotates, and disables credentials without returning plaintext", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const credentialIds: string[] = [];
    try {
      const stored = await storeProviderCredential({
        providerType: "news_api",
        providerKey: "newsdataio",
        label: "Primary NewsData key",
        secret: "newsdata-secret-value-1234",
      });
      credentialIds.push(stored.id);
      expect(stored.maskedHint).toBe("••••1234");
      expect(JSON.stringify(stored)).not.toContain("newsdata-secret-value");
      const [rowBefore] = await testDb
        .select()
        .from(providerCredentials)
        .where(eq(providerCredentials.id, stored.id));
      expect(await decryptProviderCredentialSecret(stored.id)).toMatchObject({
        secret: "newsdata-secret-value-1234",
        keyVersion: 1,
      });

      const rotated = await rotateProviderCredential({
        credentialId: stored.id,
        secret: "newsdata-rotated-value-5678",
      });
      expect(rotated.keyVersion).toBe(2);
      expect(rotated.maskedHint).toBe("••••5678");
      const [rowAfter] = await testDb
        .select()
        .from(providerCredentials)
        .where(eq(providerCredentials.id, stored.id));
      expect(rowAfter?.ciphertext.equals(rowBefore!.ciphertext)).toBe(false);
      expect(rowAfter?.nonce).not.toBe(rowBefore?.nonce);
      expect(await decryptProviderCredentialSecret(stored.id)).toMatchObject({
        secret: "newsdata-rotated-value-5678",
        keyVersion: 2,
      });

      const disabled = await disableProviderCredential({
        credentialId: stored.id,
        status: "revoked",
      });
      expect(disabled.status).toBe("revoked");
      expect(disabled.disabledAt).toBeInstanceOf(Date);
      await expect(decryptProviderCredentialSecret(stored.id)).rejects.toThrow(
        SecretUnavailableError,
      );

      const listed = await listProviderCredentials();
      const listedEntry = listed.find((entry) => entry.id === stored.id);
      expect(listedEntry).toMatchObject({
        status: "revoked",
        maskedHint: "••••5678",
      });
      expect(JSON.stringify(listed)).not.toContain("newsdata-rotated-value");

      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, stored.id));
      expect(audits.map((audit) => audit.action)).toEqual(
        expect.arrayContaining([
          "provider_credential.stored",
          "provider_credential.rotated",
          "provider_credential.disabled",
        ]),
      );
      for (const audit of audits) {
        expect(JSON.stringify(audit.metadata)).not.toContain(
          "newsdata-rotated-value",
        );
      }
    } finally {
      for (const id of credentialIds) {
        await testDb.delete(auditEvents).where(eq(auditEvents.targetId, id));
        await testDb
          .delete(providerCredentials)
          .where(eq(providerCredentials.id, id));
      }
    }
  });
});

afterAll(async () => {
  if (originalKey === undefined) delete process.env.CONFIG_ENCRYPTION_KEY;
  else process.env.CONFIG_ENCRYPTION_KEY = originalKey;
  await client?.end();
});
