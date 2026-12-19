export const requiredMetadataFields = ["title", "link"] as const;

export const defaultApprovedMetadataFields = [
  "title",
  "link",
  "author",
  "publishedAt",
  "updatedAt",
  "language",
  "category",
  "imageUrl",
  "permittedExcerpt",
] as const;

const authorizedStatuses = new Set([
  "authorized_metadata",
  "authorized_licensed",
]);

export function validateApprovedScope(
  fields: readonly string[],
): { ok: true } | { ok: false; reason: string; missing: string[] } {
  const missing = requiredMetadataFields.filter(
    (field) => !fields.includes(field),
  );
  if (fields.length === 0) {
    return {
      ok: false,
      reason: "No metadata fields have been approved",
      missing: [...requiredMetadataFields],
    };
  }
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `The approved scope is missing required fields: ${missing.join(", ")}`,
      missing,
    };
  }
  return { ok: true };
}

export function authorizationBlockReason(
  policy:
    | {
        authorizationStatus: string;
        expiresAt: Date | null;
      }
    | null
    | undefined,
  now = new Date(),
): string | null {
  if (!policy) return "SOURCE_POLICY_REVIEW_REQUIRED";
  if (!authorizedStatuses.has(policy.authorizationStatus)) {
    return "SOURCE_POLICY_REVIEW_REQUIRED";
  }
  if (policy.expiresAt && policy.expiresAt <= now) {
    return "SOURCE_AUTHORIZATION_EXPIRED";
  }
  return null;
}
