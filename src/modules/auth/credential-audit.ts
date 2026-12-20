import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema";
import { hashRequestContext } from "@/modules/auth/session";

/**
 * Audit convention for the Control Center credentials surface. Actions are
 * namespaced `secrets.*`; `secrets.read` is recorded whenever a stored secret
 * is decrypted (for example a connectivity test). Metadata always carries the
 * provider key, label, masked hint, and action - never the secret.
 */
export const SECRETS_READ_AUDIT_ACTION = "secrets.read";

export type CredentialAuditAction =
  | typeof SECRETS_READ_AUDIT_ACTION
  | "secrets.created"
  | "secrets.status_changed";

export async function recordCredentialAuditEvent(
  request: Request,
  input: {
    actorUserId: string | null;
    action: CredentialAuditAction;
    providerKey: string;
    label: string;
    maskedHint: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await db.insert(auditEvents).values({
    actorUserId: input.actorUserId,
    action: input.action,
    targetType: "provider_credential",
    targetId: input.targetId ?? null,
    metadata: {
      providerKey: input.providerKey,
      label: input.label,
      maskedHint: input.maskedHint,
      action: input.action,
      ...input.metadata,
    },
    ipHash: hashRequestContext(request.headers.get("x-forwarded-for")),
  });
}
