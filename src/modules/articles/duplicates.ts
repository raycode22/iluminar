import { nearDuplicateScore } from "@/modules/stories/grouping";

export const duplicateMethodVersion = "canonical-metadata-v1";

export type DuplicateDecision =
  | "exact_duplicate"
  | "same_canonical_article"
  | "updated_article"
  | "near_duplicate"
  | "separate_reporting";

export type ExistingArticleSnapshot = {
  id: string;
  endpointId?: string;
  canonicalUrl: string;
  fingerprint: string;
  title: string;
  permittedExcerpt: string | null;
  author: string | null;
  publishedAt: Date | null;
  language?: string | null;
  category?: string | null;
  imageUrl?: string | null;
};

export type IncomingArticleSnapshot = {
  canonicalUrl: string;
  fingerprint: string;
  title: string;
  permittedExcerpt?: string;
  author?: string;
  publishedAt?: string;
};

export type DuplicateAssessment = {
  decision: DuplicateDecision;
  existingId: string | null;
  similarity: number | null;
  rationale: string;
  changedFields: string[];
};

function normalized(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function publishedValue(value: Date | null): string {
  return value ? value.toISOString() : "";
}

export function changedArticleFields(
  existing: ExistingArticleSnapshot,
  incoming: IncomingArticleSnapshot,
): string[] {
  const changed: string[] = [];
  if (normalized(existing.title) !== normalized(incoming.title)) {
    changed.push("title");
  }
  if (
    normalized(existing.permittedExcerpt) !==
    normalized(incoming.permittedExcerpt)
  ) {
    changed.push("permittedExcerpt");
  }
  if (normalized(existing.author) !== normalized(incoming.author)) {
    changed.push("author");
  }
  if (
    publishedValue(existing.publishedAt) !==
    publishedValue(incoming.publishedAt ? new Date(incoming.publishedAt) : null)
  ) {
    changed.push("publishedAt");
  }
  return changed;
}

export function assessDuplicate(input: {
  incoming: IncomingArticleSnapshot;
  incomingEndpointId?: string;
  byCanonicalUrl: ExistingArticleSnapshot | null;
  byExternalGuid: ExistingArticleSnapshot | null;
  recent: ExistingArticleSnapshot[];
}): DuplicateAssessment {
  const existing = input.byCanonicalUrl ?? input.byExternalGuid;
  if (existing) {
    const changed = changedArticleFields(existing, input.incoming);
    if (
      changed.length > 0 &&
      input.incomingEndpointId &&
      existing.endpointId &&
      existing.endpointId !== input.incomingEndpointId
    ) {
      return {
        decision: "same_canonical_article",
        existingId: existing.id,
        similarity: 100,
        rationale:
          "Same canonical URL observed through another ingestion channel; the original record is preserved",
        changedFields: changed,
      };
    }
    if (changed.length > 0) {
      return {
        decision: "updated_article",
        existingId: existing.id,
        similarity: 100,
        rationale: `Same article identity with changed metadata: ${changed.join(", ")}`,
        changedFields: changed,
      };
    }
    return {
      decision: input.byCanonicalUrl
        ? "exact_duplicate"
        : "same_canonical_article",
      existingId: existing.id,
      similarity: 100,
      rationale: input.byCanonicalUrl
        ? "Canonical URL and preserved metadata are unchanged"
        : "External feed identifier matches a previously collected article",
      changedFields: [],
    };
  }

  let nearest: ExistingArticleSnapshot | null = null;
  let nearestScore = 0;
  for (const candidate of input.recent) {
    const score = Math.round(
      nearDuplicateScore(input.incoming.title, candidate.title) * 100,
    );
    if (score > nearestScore) {
      nearest = candidate;
      nearestScore = score;
    }
  }
  if (nearest && nearestScore >= 90) {
    return {
      decision: "near_duplicate",
      existingId: nearest.id,
      similarity: nearestScore,
      rationale:
        "Title similarity is high, but the record is retained as separate until a human confirms whether it is the same item",
      changedFields: [],
    };
  }

  return {
    decision: "separate_reporting",
    existingId: nearest?.id ?? null,
    similarity: nearest ? nearestScore : null,
    rationale: nearest
      ? "Title similarity is below the duplicate threshold"
      : "No comparable previously collected title was found",
    changedFields: [],
  };
}
