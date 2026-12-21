import type {
  CandidateClaimExtraction,
  ClaimExtractionProvider,
} from "@/modules/claims/extraction";

/**
 * Testable orchestration for the extract-claims operator command. The script
 * supplies database and model dependencies; this module decides what runs.
 */

export const claimExtractionOperatorDefaultLimit = 10;
export const claimExtractionOperatorMaxLimit = 50;

export type ClaimExtractionOperatorMode = "dry_run" | "preview" | "persist";

export type ClaimExtractionOperatorTarget = {
  contentItemId: string;
  title: string;
};

export type ClaimExtractionOperatorProviderResolution =
  | {
      status: "ready";
      providerKey: string;
      provider: ClaimExtractionProvider;
    }
  | {
      status: "unsupported_provider";
      providerKey: string;
      message: string;
    };

export type ClaimExtractionOperatorExtraction = {
  contentItemId: string;
  persisted: boolean;
  candidateCount: number;
  rejectedCount: number;
  recordedCount: number;
  candidates: CandidateClaimExtraction["candidates"];
  rejected: CandidateClaimExtraction["rejected"];
  recorded: CandidateClaimExtraction["recorded"];
};

export type ClaimExtractionOperatorStop = {
  reason: "unsupported_provider";
  message: string;
};

export type ClaimExtractionOperatorResult = {
  mode: ClaimExtractionOperatorMode;
  limit: number;
  targets: ClaimExtractionOperatorTarget[];
  stopped: ClaimExtractionOperatorStop | null;
  extractions: ClaimExtractionOperatorExtraction[];
};

export type RunClaimExtractionOperatorInput = {
  mode: ClaimExtractionOperatorMode;
  limit: number;
  articleId?: string;
  listTargets: (input: {
    limit: number;
    articleId?: string;
  }) => Promise<ClaimExtractionOperatorTarget[]>;
  /** Must not be called in dry-run mode. */
  resolveProvider: () => Promise<ClaimExtractionOperatorProviderResolution>;
  /** Must not be called in dry-run mode. */
  extract: (input: {
    contentItemId: string;
    provider: ClaimExtractionProvider;
    persist: boolean;
  }) => Promise<CandidateClaimExtraction>;
};

export function resolveClaimExtractionOperatorMode(input: {
  dryRun?: boolean;
  persist?: boolean;
}): ClaimExtractionOperatorMode {
  if (input.dryRun && input.persist) {
    throw new Error("--dry-run cannot be combined with --persist");
  }
  if (input.dryRun) return "dry_run";
  return input.persist ? "persist" : "preview";
}

export function clampClaimExtractionOperatorLimit(
  value: number | undefined,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return claimExtractionOperatorDefaultLimit;
  }
  return Math.max(
    1,
    Math.min(claimExtractionOperatorMaxLimit, Math.trunc(value)),
  );
}

/**
 * Dry-run lists targets only. Preview invokes the provider but never persists.
 * Persist writes draft claims through the extraction module. An unsupported
 * provider stops the run; no provider is ever substituted.
 */
export async function runClaimExtractionOperator(
  input: RunClaimExtractionOperatorInput,
): Promise<ClaimExtractionOperatorResult> {
  const limit = clampClaimExtractionOperatorLimit(input.limit);
  const targets = await input.listTargets({
    limit,
    articleId: input.articleId,
  });
  const base = { mode: input.mode, limit, targets };
  if (input.mode === "dry_run") {
    return { ...base, stopped: null, extractions: [] };
  }
  const resolution = await input.resolveProvider();
  if (resolution.status === "unsupported_provider") {
    return {
      ...base,
      stopped: {
        reason: "unsupported_provider",
        message: resolution.message,
      },
      extractions: [],
    };
  }
  const extractions: ClaimExtractionOperatorExtraction[] = [];
  for (const target of targets) {
    const result = await input.extract({
      contentItemId: target.contentItemId,
      provider: resolution.provider,
      persist: input.mode === "persist",
    });
    extractions.push({
      contentItemId: result.contentItemId,
      persisted: result.persisted,
      candidateCount: result.candidates.length,
      rejectedCount: result.rejected.length,
      recordedCount: result.recorded.length,
      candidates: result.candidates,
      rejected: result.rejected,
      recorded: result.recorded,
    });
  }
  return { ...base, stopped: null, extractions };
}
