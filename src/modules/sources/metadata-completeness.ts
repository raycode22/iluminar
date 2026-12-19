export const sourceMetadataFields = [
  "publisherName",
  "canonicalDomain",
  "website",
  "feedEndpoint",
  "geographicFocus",
  "language",
  "platform",
  "sourceType",
  "parentOrganization",
  "ownershipEvidence",
  "publicDocumentationUrl",
  "verificationStatus",
  "lastVerificationDate",
] as const;

export type SourceMetadataField = (typeof sourceMetadataFields)[number];
export type SourceMetadataProfile = Partial<
  Record<SourceMetadataField, string | string[] | null>
>;

export type MetadataCompleteness = {
  score: number;
  present: SourceMetadataField[];
  missing: SourceMetadataField[];
  denominator: number;
  note: string;
};

function hasValue(value: string | string[] | null | undefined): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === "string" && value.trim().length > 0;
}

export function assessMetadataCompleteness(
  profile: SourceMetadataProfile,
): MetadataCompleteness {
  const present = sourceMetadataFields.filter((field) =>
    hasValue(profile[field]),
  );
  const missing = sourceMetadataFields.filter(
    (field) => !present.includes(field),
  );
  return {
    score:
      Math.round((present.length / sourceMetadataFields.length) * 1000) / 10,
    present,
    missing,
    denominator: sourceMetadataFields.length,
    note: "Completeness describes available metadata only; it is not editorial credibility.",
  };
}
