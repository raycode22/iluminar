import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  providerCredentialStatusEnum,
  providerCredentialTypeEnum,
  providerCredentials,
} from "@/server/db/schema";

const encryptionKeyVariable = "CONFIG_ENCRYPTION_KEY";

/** Raised when the encryption key is missing or malformed. */
export class SecretUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretUnavailableError";
  }
}

/** Raised when stored ciphertext cannot be authenticated or decrypted. */
export class SecretDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretDecryptionError";
  }
}

export const providerCredentialTypes = providerCredentialTypeEnum.enumValues;
export type ProviderCredentialType = (typeof providerCredentialTypes)[number];
export const providerCredentialStatuses =
  providerCredentialStatusEnum.enumValues;
export type ProviderCredentialStatus =
  (typeof providerCredentialStatuses)[number];

export type EncryptedSecret = {
  ciphertext: Buffer;
  nonce: string;
  authTag: string;
  keyVersion: number;
};

export type ProviderCredentialSummary = {
  id: string;
  providerType: ProviderCredentialType;
  providerKey: string;
  label: string;
  keyVersion: number;
  maskedHint: string;
  status: ProviderCredentialStatus;
  createdByUserId: string | null;
  createdAt: Date;
  rotatedAt: Date | null;
  disabledAt: Date | null;
};

function encryptionKey(): Buffer {
  const raw = process.env[encryptionKeyVariable]?.trim();
  if (!raw) {
    throw new SecretUnavailableError(
      `${encryptionKeyVariable} is not configured`,
    );
  }
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, "hex");
  } else {
    key = Buffer.from(raw, "base64");
    const canonical = key.toString("base64").replace(/=+$/, "");
    if (canonical !== raw.replace(/=+$/, "") || key.length !== 32) {
      throw new SecretUnavailableError(
        `${encryptionKeyVariable} must be a 32-byte value encoded as base64 or 64 hexadecimal characters`,
      );
    }
  }
  if (key.length !== 32) {
    throw new SecretUnavailableError(
      `${encryptionKeyVariable} must decode to exactly 32 bytes`,
    );
  }
  return key;
}

export function maskProviderSecret(secret: string): string {
  const trimmed = secret.trim();
  return trimmed.length > 4 ? `••••${trimmed.slice(-4)}` : "••••";
}

export function encryptProviderSecret(
  plaintext: string,
  keyVersion = 1,
): EncryptedSecret {
  if (!plaintext) throw new Error("A provider secret is required");
  const key = encryptionKey();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return {
    ciphertext,
    nonce: nonce.toString("hex"),
    authTag: cipher.getAuthTag().toString("hex"),
    keyVersion,
  };
}

export function decryptProviderSecret(input: {
  ciphertext: Buffer;
  nonce: string;
  authTag: string;
}): string {
  const key = encryptionKey();
  const nonce = Buffer.from(input.nonce, "hex");
  const authTag = Buffer.from(input.authTag, "hex");
  if (nonce.length !== 12) {
    throw new SecretDecryptionError("Stored nonce is malformed");
  }
  if (authTag.length !== 16) {
    throw new SecretDecryptionError("Stored authentication tag is malformed");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAuthTag(authTag);
    return Buffer.concat([
      decipher.update(input.ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretDecryptionError(
      "Provider credential could not be decrypted; the encryption key may be wrong or the ciphertext was modified",
    );
  }
}

function summarize(
  row: typeof providerCredentials.$inferSelect,
): ProviderCredentialSummary {
  return {
    id: row.id,
    providerType: row.providerType,
    providerKey: row.providerKey,
    label: row.label,
    keyVersion: row.keyVersion,
    maskedHint: row.maskedHint,
    status: row.status,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    rotatedAt: row.rotatedAt,
    disabledAt: row.disabledAt,
  };
}

const secretSchema = z.string().trim().min(8).max(4000);

export async function storeProviderCredential(input: {
  providerType: ProviderCredentialType;
  providerKey: string;
  label: string;
  secret: string;
  keyVersion?: number;
  createdByUserId?: string | null;
}): Promise<ProviderCredentialSummary> {
  const providerType = z
    .enum(providerCredentialTypes)
    .parse(input.providerType);
  const providerKey = z.string().trim().min(1).max(80).parse(input.providerKey);
  const label = z.string().trim().min(1).max(200).parse(input.label);
  const secret = secretSchema.parse(input.secret);
  const keyVersion = z
    .number()
    .int()
    .positive()
    .parse(input.keyVersion ?? 1);
  const encrypted = encryptProviderSecret(secret, keyVersion);
  return db.transaction(async (transaction) => {
    const [row] = await transaction
      .insert(providerCredentials)
      .values({
        providerType,
        providerKey,
        label,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        authTag: encrypted.authTag,
        keyVersion: encrypted.keyVersion,
        maskedHint: maskProviderSecret(secret),
        createdByUserId: input.createdByUserId ?? null,
      })
      .returning();
    if (!row) throw new Error("Provider credential could not be stored");
    await transaction.insert(auditEvents).values({
      actorUserId: input.createdByUserId ?? null,
      action: "provider_credential.stored",
      targetType: "provider_credential",
      targetId: row.id,
      metadata: {
        providerType,
        providerKey,
        label,
        keyVersion: row.keyVersion,
      },
    });
    return summarize(row);
  });
}

async function rewriteCredential(input: {
  credentialId: string;
  secret: string;
  keyVersion?: number;
  incrementKeyVersion: boolean;
  actorUserId?: string | null;
}): Promise<ProviderCredentialSummary> {
  const credentialId = z.string().uuid().parse(input.credentialId);
  const secret = secretSchema.parse(input.secret);
  const [current] = await db
    .select()
    .from(providerCredentials)
    .where(eq(providerCredentials.id, credentialId))
    .limit(1);
  if (!current)
    throw new SecretUnavailableError("Provider credential was not found");
  const keyVersion = input.incrementKeyVersion
    ? current.keyVersion + 1
    : (input.keyVersion ?? current.keyVersion);
  const encrypted = encryptProviderSecret(secret, keyVersion);
  return db.transaction(async (transaction) => {
    const [row] = await transaction
      .update(providerCredentials)
      .set({
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        authTag: encrypted.authTag,
        keyVersion: encrypted.keyVersion,
        maskedHint: maskProviderSecret(secret),
        rotatedAt: new Date(),
      })
      .where(eq(providerCredentials.id, credentialId))
      .returning();
    if (!row)
      throw new SecretUnavailableError("Provider credential was not found");
    await transaction.insert(auditEvents).values({
      actorUserId: input.actorUserId ?? null,
      action: input.incrementKeyVersion
        ? "provider_credential.rotated"
        : "provider_credential.replaced",
      targetType: "provider_credential",
      targetId: row.id,
      metadata: {
        providerType: row.providerType,
        providerKey: row.providerKey,
        label: row.label,
        keyVersion: row.keyVersion,
      },
    });
    return summarize(row);
  });
}

export async function replaceProviderCredential(input: {
  credentialId: string;
  secret: string;
  keyVersion?: number;
  actorUserId?: string | null;
}): Promise<ProviderCredentialSummary> {
  return rewriteCredential({ ...input, incrementKeyVersion: false });
}

export async function rotateProviderCredential(input: {
  credentialId: string;
  secret: string;
  actorUserId?: string | null;
}): Promise<ProviderCredentialSummary> {
  return rewriteCredential({ ...input, incrementKeyVersion: true });
}

export async function disableProviderCredential(input: {
  credentialId: string;
  status?: "disabled" | "revoked";
  actorUserId?: string | null;
}): Promise<ProviderCredentialSummary> {
  const credentialId = z.string().uuid().parse(input.credentialId);
  const status = z
    .enum(["disabled", "revoked"])
    .parse(input.status ?? "disabled");
  return db.transaction(async (transaction) => {
    const [row] = await transaction
      .update(providerCredentials)
      .set({ status, disabledAt: new Date() })
      .where(eq(providerCredentials.id, credentialId))
      .returning();
    if (!row)
      throw new SecretUnavailableError("Provider credential was not found");
    await transaction.insert(auditEvents).values({
      actorUserId: input.actorUserId ?? null,
      action: "provider_credential.disabled",
      targetType: "provider_credential",
      targetId: row.id,
      metadata: {
        providerType: row.providerType,
        providerKey: row.providerKey,
        label: row.label,
        status,
      },
    });
    return summarize(row);
  });
}

/** Server-side only. Never expose the returned secret through the API or logs. */
export async function decryptProviderCredentialSecret(
  credentialId: string,
): Promise<{
  secret: string;
  providerType: ProviderCredentialType;
  providerKey: string;
  keyVersion: number;
}> {
  const id = z.string().uuid().parse(credentialId);
  const [row] = await db
    .select()
    .from(providerCredentials)
    .where(eq(providerCredentials.id, id))
    .limit(1);
  if (!row)
    throw new SecretUnavailableError("Provider credential was not found");
  if (row.status !== "active") {
    throw new SecretUnavailableError(
      `Provider credential is ${row.status} and cannot be decrypted`,
    );
  }
  return {
    secret: decryptProviderSecret({
      ciphertext: row.ciphertext,
      nonce: row.nonce,
      authTag: row.authTag,
    }),
    providerType: row.providerType,
    providerKey: row.providerKey,
    keyVersion: row.keyVersion,
  };
}

export async function listProviderCredentials(): Promise<
  ProviderCredentialSummary[]
> {
  const rows = await db
    .select()
    .from(providerCredentials)
    .orderBy(desc(providerCredentials.createdAt), desc(providerCredentials.id));
  return rows.map(summarize);
}
