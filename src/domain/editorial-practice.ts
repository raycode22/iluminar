/**
 * Editorial-practice vocabulary. Practice is assessed on three independent
 * dimensions and is never collapsed into one score or into political
 * orientation, ownership, framing, claims, or credibility.
 */
export const editorialPracticeDimensions = [
  "verification_transparency",
  "reporting_opinion_separation",
  "advocacy_partisanship",
] as const;

export type EditorialPracticeDimension =
  (typeof editorialPracticeDimensions)[number];

export const editorialPracticeDimensionLabels: Record<
  EditorialPracticeDimension,
  string
> = {
  verification_transparency: "Verification / Transparency",
  reporting_opinion_separation: "Reporting / Opinion Separation",
  advocacy_partisanship: "Advocacy / Partisanship",
};

/**
 * Controlled per-dimension ratings. They reuse the documented profile
 * language but stay independent: a source can be rigorous and partisan, or
 * opinion-heavy while still verifying facts.
 */
export const editorialPracticeRatings = {
  verification_transparency: [
    "verified_rigorous",
    "standard_editorial",
    "unverified",
    "insufficient_evidence",
  ],
  reporting_opinion_separation: [
    "clear_separation",
    "partial_separation",
    "opinion_heavy",
    "insufficient_evidence",
  ],
  advocacy_partisanship: [
    "no_advocacy_evident",
    "advocacy_disclosed",
    "partisan",
    "insufficient_evidence",
  ],
} as const satisfies Record<EditorialPracticeDimension, readonly string[]>;

export type EditorialPracticeRating =
  (typeof editorialPracticeRatings)[EditorialPracticeDimension][number];

export const editorialPracticeRatingLabels: Record<
  EditorialPracticeDimension,
  Record<string, string>
> = {
  verification_transparency: {
    verified_rigorous: "Verified Rigorous",
    standard_editorial: "Standard Editorial",
    unverified: "Unverified",
    insufficient_evidence: "Insufficient Evidence",
  },
  reporting_opinion_separation: {
    clear_separation: "Clear Separation",
    partial_separation: "Partial Separation",
    opinion_heavy: "Opinion-Heavy",
    insufficient_evidence: "Insufficient Evidence",
  },
  advocacy_partisanship: {
    no_advocacy_evident: "No Advocacy Evident",
    advocacy_disclosed: "Advocacy Disclosed",
    partisan: "Partisan",
    insufficient_evidence: "Insufficient Evidence",
  },
};

export function isEditorialPracticeRating(
  dimension: EditorialPracticeDimension,
  rating: string,
): boolean {
  return (editorialPracticeRatings[dimension] as readonly string[]).includes(
    rating,
  );
}

export function editorialPracticeRatingLabel(
  dimension: EditorialPracticeDimension,
  rating: string,
): string | null {
  return editorialPracticeRatingLabels[dimension][rating] ?? null;
}

export const editorialPracticeSeparationStatement =
  "Editorial practice is recorded per dimension and kept separate from orientation, ownership, article framing, claim assessment, and credibility. It is never a single combined score.";
