import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { claims, contentItems } from "@/server/db/schema";
import {
  subqQuestionsSchema,
  type SubqQuestions,
} from "@/modules/agents/subq-snap";
import {
  cleanPermittedExcerpt,
  cleanDisplayText,
} from "@/modules/articles/text";
import { recordClaim, type ClaimReviewStatus } from "@/modules/claims/record";

/**
 * Candidate claim extraction foundation.
 *
 * This module only orchestrates an injected provider. It never calls a model,
 * never reads full article text, and never treats a model answer as evidence:
 * candidates stay `draft` claims until a reviewer records an assessment.
 */

export const claimExtractionMethodVersion = "claim-extraction-v1";
export const claimExtractionDefaultMaxClaims = 8;
export const claimExtractionMaxClaims = 50;
export const claimExtractionMinTextLength = 10;
export const claimExtractionMaxTextLength = 4000;
export const claimExtractionLowConfidenceThreshold = 0.5;
export const claimExtractionProviderClaimLimit = 200;
export const claimExtractionListDefaultLimit = 25;
export const claimExtractionListMaxLimit = 200;

/** Article material a provider may see: title and permitted excerpt only. */
export type ClaimExtractionSourceMaterial = {
  title: string;
  excerpt: string | null;
  language: string | null;
};

export type ClaimExtractionProviderClaim = {
  text: string;
  span?: string;
  confidence: number;
};

export type ClaimExtractionProviderResult = {
  claims: ClaimExtractionProviderClaim[];
};

/**
 * Injection point for a SubQ/SubCheck or Gemma adapter. Implementations are
 * responsible for their own transport; this module never performs one.
 */
export interface ClaimExtractionProvider {
  extract(
    input: ClaimExtractionSourceMaterial,
  ): Promise<ClaimExtractionProviderResult>;
}

export class ClaimExtractionError extends Error {
  readonly details: string[];

  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = "ClaimExtractionError";
    this.details = details;
  }
}

export type CandidateClaimRejectionReason =
  | "invalid_shape"
  | "too_short"
  | "too_long"
  | "question_only"
  | "instruction_like"
  | "duplicate"
  | "over_cap";

/** A review flag that is deliberately not a database review status. */
export type CandidateClaimReviewFlag = "needs_review";

export type AcceptedCandidateClaim = {
  /** Stable position among accepted candidates, after dedupe and cap. */
  index: number;
  /** Original position in the provider output, for traceability. */
  providerIndex: number;
  text: string;
  normalizedText: string;
  span: string | null;
  confidence: number;
  reviewFlag: CandidateClaimReviewFlag | null;
};

export type RejectedCandidateClaim = {
  providerIndex: number;
  text: string | null;
  reason: CandidateClaimRejectionReason;
  detail: string;
};

export type CandidateClaimSelection = {
  candidates: AcceptedCandidateClaim[];
  rejected: RejectedCandidateClaim[];
};

export type CandidateClaimSelectionOptions = {
  maxClaims?: number;
  sourceMaterial?: {
    title?: string;
    excerpt?: string | null;
  };
};

export type ExtractCandidateClaimsOptions = {
  contentItemId: string;
  provider: ClaimExtractionProvider;
  maxClaims?: number;
  /** Defaults to false: preview only, nothing is written. */
  persist?: boolean;
  actorLabel?: string;
  initiatedByUserId?: string | null;
};

export type RecordedCandidateClaim = {
  candidateIndex: number;
  claimId: string;
  created: boolean;
  reviewStatus: ClaimReviewStatus;
  reviewFlag: CandidateClaimReviewFlag | null;
};

export type CandidateClaimExtraction = {
  contentItemId: string;
  methodVersion: string;
  maxClaims: number;
  sourceMaterial: ClaimExtractionSourceMaterial;
  candidates: AcceptedCandidateClaim[];
  rejected: RejectedCandidateClaim[];
  persisted: boolean;
  recorded: RecordedCandidateClaim[];
};

export type CandidateClaimListEntry = {
  id: string;
  normalizedClaim: string;
  claimSpan: string | null;
  reviewStatus: ClaimReviewStatus;
  methodVersion: string;
  createdAt: Date;
};

export type ClaimTextSpan = {
  start: number;
  end: number;
};

export type DecomposedClaimPart = {
  index: number;
  text: string;
  /** Offsets into the original claim; `text` is exactly this slice. */
  span: ClaimTextSpan;
};

export type InstructionLikeContent = {
  code: string;
  match: string;
};

const providerClaimSchema = z.object({
  text: z.string(),
  span: z.string().optional(),
  confidence: z.number().finite().min(0).max(1),
});

const providerEnvelopeSchema = z.object({
  claims: z.array(z.unknown()).max(claimExtractionProviderClaimLimit),
});

const instructionLikePatterns: Array<{ code: string; pattern: RegExp }> = [
  {
    code: "ignore_instructions",
    pattern:
      /\b(?:ignore|disregard|forget|override)\b[^.!?]{0,60}\b(?:instructions?|prompts?|rules?|directions?|guidelines?)\b/i,
  },
  {
    code: "system_prompt",
    pattern: /\b(?:system|developer)\s+(?:prompt|message|instructions?)\b/i,
  },
  {
    code: "role_override",
    pattern:
      /\byou\s+are\s+(?:now\s+)?(?:an?\s+)?(?:ai|assistant|model|chatbot|language\s+model|system)\b/i,
  },
  {
    code: "act_as",
    pattern:
      /\b(?:act|behave|respond)\s+as\s+(?:if\s+you\s+(?:are|were)\s+)?(?:an?\s+)?(?:ai|assistant|model|chatbot|language\s+model)\b/i,
  },
  {
    code: "new_instructions",
    pattern: /^\s*(?:new\s+)?(?:prompt|instructions?)\s*:/i,
  },
  {
    code: "do_not_follow",
    pattern:
      /\bdo\s+not\s+(?:follow|obey)\b[^.!?]{0,40}\b(?:instructions?|rules?)\b/i,
  },
  {
    code: "output_format",
    pattern:
      /\b(?:return|output|respond\s+with)\b[^.!?]{0,30}\b(?:only\s+)?(?:json|xml|yaml)\b/i,
  },
];

/**
 * NFKC, lowercased, whitespace-collapsed text without trailing punctuation.
 * Used only for dedupe; the stored claim keeps the provider's wording.
 */
export function normalizeClaimText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u201c\u201d\u201e\u00ab\u00bb]/g, '"')
    .replace(/[\u2018\u2019\u201a]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?;:,\s]+$/g, "")
    .toLowerCase()
    .trim();
}

/**
 * A candidate is question-only when it ends in a question mark and asserts no
 * statement before it. Mixed statement-plus-question candidates are kept.
 */
export function isQuestionOnlyFragment(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.endsWith("?")) return false;
  return !/[.!;]/.test(trimmed.slice(0, -1));
}

/** Returns the first instruction-like pattern found, if any. */
export function detectInstructionLikeContent(
  text: string,
): InstructionLikeContent | null {
  for (const { code, pattern } of instructionLikePatterns) {
    const match = pattern.exec(text);
    if (match) return { code, match: match[0] };
  }
  return null;
}

function boundLimit(
  value: number | undefined,
  fallback: number,
  maximum: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(maximum, Math.trunc(value)));
}

function boundedReportText(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 200 ? `${trimmed.slice(0, 197)}...` : trimmed;
}

function resolveSpan(
  span: string | undefined,
  sourceMaterial: CandidateClaimSelectionOptions["sourceMaterial"],
): string | null {
  if (!span) return null;
  const trimmed = span.trim();
  if (!trimmed || trimmed.length > claimExtractionMaxTextLength) return null;
  if (!sourceMaterial) return trimmed;
  const haystack = `${sourceMaterial.title ?? ""}\n${sourceMaterial.excerpt ?? ""}`;
  if (!haystack.trim()) return null;
  return haystack.toLowerCase().includes(trimmed.toLowerCase())
    ? trimmed
    : null;
}

/**
 * Deterministic validation, dedupe, and cap for provider output. Rejections
 * are reported with a reason instead of being dropped silently.
 */
export function selectCandidateClaims(
  rawClaims: readonly unknown[],
  options: CandidateClaimSelectionOptions = {},
): CandidateClaimSelection {
  const maxClaims = boundLimit(
    options.maxClaims,
    claimExtractionDefaultMaxClaims,
    claimExtractionMaxClaims,
  );
  const candidates: AcceptedCandidateClaim[] = [];
  const rejected: RejectedCandidateClaim[] = [];
  const seen = new Set<string>();

  rawClaims.forEach((raw, providerIndex) => {
    const parsed = providerClaimSchema.safeParse(raw);
    if (!parsed.success) {
      const bestEffortText =
        raw && typeof raw === "object" && "text" in raw
          ? typeof raw.text === "string"
            ? boundedReportText(raw.text)
            : null
          : null;
      rejected.push({
        providerIndex,
        text: bestEffortText,
        reason: "invalid_shape",
        detail: parsed.error.issues
          .map(
            (issue) =>
              `${issue.path.join(".") || "candidate"}: ${issue.message}`,
          )
          .join("; "),
      });
      return;
    }

    const text = parsed.data.text.trim();
    if (text.length < claimExtractionMinTextLength) {
      rejected.push({
        providerIndex,
        text: boundedReportText(text),
        reason: "too_short",
        detail: `Claim text must be at least ${claimExtractionMinTextLength} characters.`,
      });
      return;
    }
    if (text.length > claimExtractionMaxTextLength) {
      rejected.push({
        providerIndex,
        text: boundedReportText(text),
        reason: "too_long",
        detail: `Claim text must be at most ${claimExtractionMaxTextLength} characters.`,
      });
      return;
    }
    if (isQuestionOnlyFragment(text)) {
      rejected.push({
        providerIndex,
        text: boundedReportText(text),
        reason: "question_only",
        detail: "A question is not a checkable claim.",
      });
      return;
    }
    const instructionLike = detectInstructionLikeContent(text);
    if (instructionLike) {
      rejected.push({
        providerIndex,
        text: boundedReportText(text),
        reason: "instruction_like",
        detail: `${instructionLike.code}: ${instructionLike.match}`,
      });
      return;
    }
    const normalizedText = normalizeClaimText(text);
    if (seen.has(normalizedText)) {
      rejected.push({
        providerIndex,
        text: boundedReportText(text),
        reason: "duplicate",
        detail: "Another candidate normalizes to the same claim text.",
      });
      return;
    }
    seen.add(normalizedText);
    candidates.push({
      index: candidates.length,
      providerIndex,
      text,
      normalizedText,
      span: resolveSpan(parsed.data.span, options.sourceMaterial),
      confidence: parsed.data.confidence,
      reviewFlag:
        parsed.data.confidence < claimExtractionLowConfidenceThreshold
          ? "needs_review"
          : null,
    });
  });

  for (const extra of candidates.slice(maxClaims)) {
    rejected.push({
      providerIndex: extra.providerIndex,
      text: boundedReportText(extra.text),
      reason: "over_cap",
      detail: `Only ${maxClaims} candidate claims are kept per extraction.`,
    });
  }

  return { candidates: candidates.slice(0, maxClaims), rejected };
}

// Semicolons, comma-backed coordinating conjunctions, and standalone
// contrastives. A bare "and"/"or" is not split: noun-phrase coordination and
// disjunctions do not assert each part as a separate claim.
const decompositionSeparatorPattern =
  /;|,\s*(?:and|but|yet|so)\b|\s+(?:but|yet)\s+/gi;

/**
 * Splits a compound claim into atomic parts at unambiguous separators. Every
 * part is an exact substring of the input with its [start, end) span, so the
 * helper can never invent text. Short fragments are merged into a neighbour.
 */
export function decomposeClaim(text: string): DecomposedClaimPart[] {
  const original = text ?? "";
  if (!original.trim()) return [];

  const ranges: Array<ClaimTextSpan> = [];
  let cursor = 0;
  for (const match of original.matchAll(decompositionSeparatorPattern)) {
    const start = match.index ?? 0;
    if (start <= cursor) continue;
    ranges.push({ start: cursor, end: start });
    cursor = start + match[0].length;
  }
  ranges.push({ start: cursor, end: original.length });

  const merged: ClaimTextSpan[] = [];
  for (const range of ranges) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      original.slice(previous.start, previous.end).trim().length <
        claimExtractionMinTextLength
    ) {
      previous.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }
  while (merged.length > 1) {
    const last = merged[merged.length - 1];
    if (
      original.slice(last.start, last.end).trim().length >=
      claimExtractionMinTextLength
    ) {
      break;
    }
    const previous = merged[merged.length - 2];
    previous.end = last.end;
    merged.pop();
  }

  const parts: DecomposedClaimPart[] = [];
  for (const range of merged) {
    let start = range.start;
    let end = range.end;
    while (start < end && /\s/.test(original[start] ?? "")) start += 1;
    while (end > start && /\s/.test(original[end - 1] ?? "")) end -= 1;
    if (end <= start) continue;
    parts.push({
      index: parts.length,
      text: original.slice(start, end),
      span: { start, end },
    });
  }
  return parts;
}

const defaultLanguageOptions: Record<string, string | null> = {
  english: "English",
  filipino: "Filipino or Tagalog",
  mixed: "Mixed English and Filipino",
  other: "Another language",
  unknown: null,
};

export type ClaimExtractionQuestionOptions = {
  languages?: Record<string, string | null>;
};

/**
 * Named SubQ decision questions for candidate extraction. This only builds
 * the question payload; no provider call is made or wired here.
 */
export function buildClaimExtractionQuestions(
  options: ClaimExtractionQuestionOptions = {},
): { questions: SubqQuestions } {
  const questions = subqQuestionsSchema.parse({
    has_claim: {
      type: "noul",
      instructions:
        "Given the article title and permitted excerpt in the state, is at least one checkable factual claim present? A claim is a specific statement that evidence could support, contradict, or qualify. Questions, opinions, and vague characterizations are not claims.",
      criteria: {
        true: "At least one checkable factual claim is present.",
        false: "No checkable factual claim is present.",
      },
    },
    claim_count: {
      type: "score",
      instructions:
        "Count the distinct checkable factual claims in the title and permitted excerpt. Do not count repeated restatements, questions, or opinions.",
      criteria: [
        "no checkable claims",
        "one claim",
        "two to three claims",
        "four to five claims",
        "six to eight claims",
        "more than eight claims",
      ],
    },
    language: {
      type: "choice",
      instructions:
        "Identify the dominant language of the supplied title and excerpt.",
      criteria: options.languages ?? defaultLanguageOptions,
    },
  });
  return { questions };
}

/**
 * Extracts, validates, and optionally records candidate claims for one
 * content item. Only the title and permitted excerpt are sent to the provider.
 * Persistence reuses `recordClaim`, so claims stay `draft`, are deduplicated
 * per content item, and are never updated or deleted.
 */
export async function extractCandidateClaims(
  options: ExtractCandidateClaimsOptions,
): Promise<CandidateClaimExtraction> {
  const contentItemId = z.string().uuid().parse(options.contentItemId);
  const maxClaims = boundLimit(
    options.maxClaims,
    claimExtractionDefaultMaxClaims,
    claimExtractionMaxClaims,
  );
  const persist = options.persist === true;
  if (!options.provider || typeof options.provider.extract !== "function") {
    throw new ClaimExtractionError("A claim extraction provider is required.");
  }

  const [contentItem] = await db
    .select({
      id: contentItems.id,
      title: contentItems.title,
      permittedExcerpt: contentItems.permittedExcerpt,
      language: contentItems.language,
    })
    .from(contentItems)
    .where(eq(contentItems.id, contentItemId))
    .limit(1);
  if (!contentItem) {
    throw new ClaimExtractionError("Content item was not found.");
  }

  const sourceMaterial: ClaimExtractionSourceMaterial = {
    title: cleanDisplayText(contentItem.title),
    excerpt: cleanPermittedExcerpt(contentItem.permittedExcerpt),
    language: contentItem.language?.trim() || null,
  };

  let providerResult: unknown;
  try {
    providerResult = await options.provider.extract(sourceMaterial);
  } catch (error) {
    throw new ClaimExtractionError("Claim extraction provider failed.", [
      error instanceof Error ? error.message : String(error),
    ]);
  }

  const envelope = providerEnvelopeSchema.safeParse(providerResult);
  if (!envelope.success) {
    throw new ClaimExtractionError(
      "Claim extraction provider returned invalid output.",
      envelope.error.issues.map(
        (issue) => `${issue.path.join(".") || "output"}: ${issue.message}`,
      ),
    );
  }

  const selection = selectCandidateClaims(envelope.data.claims, {
    maxClaims,
    sourceMaterial,
  });

  const recorded: RecordedCandidateClaim[] = [];
  if (persist) {
    for (const candidate of selection.candidates) {
      const result = await recordClaim({
        normalizedClaim: candidate.text,
        sourceContentItemId: contentItemId,
        claimSpan: candidate.span,
        methodVersion: claimExtractionMethodVersion,
        reviewStatus: "draft",
        actorLabel: options.actorLabel,
        initiatedByUserId: options.initiatedByUserId,
      });
      recorded.push({
        candidateIndex: candidate.index,
        claimId: result.claim.id,
        created: result.created,
        reviewStatus: result.claim.reviewStatus,
        reviewFlag: candidate.reviewFlag,
      });
    }
  }

  return {
    contentItemId,
    methodVersion: claimExtractionMethodVersion,
    maxClaims,
    sourceMaterial,
    candidates: selection.candidates,
    rejected: selection.rejected,
    persisted: persist,
    recorded,
  };
}

/**
 * Bounded list of candidate claims previously recorded for an article by this
 * extraction method. Other claim methods are intentionally excluded.
 */
export async function listCandidateClaimsForArticle(
  contentItemId: string,
  limit = claimExtractionListDefaultLimit,
): Promise<CandidateClaimListEntry[]> {
  const id = z.string().uuid().parse(contentItemId);
  const bounded = boundLimit(
    limit,
    claimExtractionListDefaultLimit,
    claimExtractionListMaxLimit,
  );
  return db
    .select({
      id: claims.id,
      normalizedClaim: claims.normalizedClaim,
      claimSpan: claims.claimSpan,
      reviewStatus: claims.reviewStatus,
      methodVersion: claims.methodVersion,
      createdAt: claims.createdAt,
    })
    .from(claims)
    .where(
      and(
        eq(claims.sourceContentItemId, id),
        eq(claims.methodVersion, claimExtractionMethodVersion),
      ),
    )
    .orderBy(desc(claims.createdAt), desc(claims.id))
    .limit(bounded);
}
