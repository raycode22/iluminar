/**
 * User identifiers attached to source-directory review records. They are
 * useful for operator audit traceability but are not publisher data, so the
 * public directory API only returns them to an authenticated reader.
 */
export const reviewerIdentityKeys = [
  "reviewerUserId",
  "reviewedByUserId",
  "initiatedByUserId",
] as const;

export type ReviewerIdentityKey = (typeof reviewerIdentityKeys)[number];

export type ReviewerIdentityRedaction = "omit" | "null";

/**
 * Returns a copy of a review row with reviewer user identifiers removed when
 * the caller may not see them. `null` mode keeps the keys present for response
 * shapes that require them, while still withholding the identifier.
 */
export function redactReviewerIdentities<T extends Record<string, unknown>>(
  row: T,
  canViewReviewerIdentities: boolean,
  redaction: ReviewerIdentityRedaction = "omit",
): T {
  if (canViewReviewerIdentities) return row;
  const redacted: Record<string, unknown> = { ...row };
  for (const key of reviewerIdentityKeys) {
    if (!(key in redacted)) continue;
    if (redaction === "null") {
      redacted[key] = null;
    } else {
      delete redacted[key];
    }
  }
  return redacted as T;
}
