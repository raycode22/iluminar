import { describe, expect, it, vi } from "vitest";
import type {
  CandidateClaimExtraction,
  ClaimExtractionProvider,
} from "@/modules/claims/extraction";
import {
  clampClaimExtractionOperatorLimit,
  claimExtractionOperatorDefaultLimit,
  claimExtractionOperatorMaxLimit,
  resolveClaimExtractionOperatorMode,
  runClaimExtractionOperator,
  type ClaimExtractionOperatorTarget,
} from "@/modules/claims/extraction-operator";

const provider: ClaimExtractionProvider = {
  extract: async () => ({ claims: [] }),
};

type ExtractInput = {
  contentItemId: string;
  provider: ClaimExtractionProvider;
  persist: boolean;
};

const targets: ClaimExtractionOperatorTarget[] = [
  {
    contentItemId: "00000000-0000-4000-8000-000000000001",
    title: "First article",
  },
  {
    contentItemId: "00000000-0000-4000-8000-000000000002",
    title: "Second article",
  },
];

function extraction(
  contentItemId: string,
  persisted: boolean,
): CandidateClaimExtraction {
  return {
    contentItemId,
    methodVersion: "claim-extraction-v1",
    maxClaims: 8,
    sourceMaterial: { title: "First article", excerpt: null, language: null },
    candidates: [],
    rejected: [],
    persisted,
    recorded: [],
  };
}

describe("claim extraction operator mode", () => {
  it("resolves preview, persist, and dry-run", () => {
    expect(resolveClaimExtractionOperatorMode({})).toBe("preview");
    expect(resolveClaimExtractionOperatorMode({ persist: true })).toBe(
      "persist",
    );
    expect(resolveClaimExtractionOperatorMode({ dryRun: true })).toBe(
      "dry_run",
    );
    expect(() =>
      resolveClaimExtractionOperatorMode({ dryRun: true, persist: true }),
    ).toThrow("--dry-run cannot be combined with --persist");
  });

  it("bounds the article limit", () => {
    expect(clampClaimExtractionOperatorLimit(undefined)).toBe(
      claimExtractionOperatorDefaultLimit,
    );
    expect(clampClaimExtractionOperatorLimit(0)).toBe(1);
    expect(clampClaimExtractionOperatorLimit(1_000)).toBe(
      claimExtractionOperatorMaxLimit,
    );
    expect(clampClaimExtractionOperatorLimit(7.9)).toBe(7);
  });
});

describe("claim extraction operator run", () => {
  it("makes no model call in dry-run mode", async () => {
    const listTargets = vi.fn(async () => targets);
    const resolveProvider = vi.fn(async () => ({
      status: "ready" as const,
      providerKey: "subq",
      provider,
    }));
    const extract = vi.fn(async () =>
      extraction(targets[0]!.contentItemId, false),
    );
    const result = await runClaimExtractionOperator({
      mode: "dry_run",
      limit: 5,
      listTargets,
      resolveProvider,
      extract,
    });
    expect(listTargets).toHaveBeenCalledWith({
      limit: 5,
      articleId: undefined,
    });
    expect(resolveProvider).not.toHaveBeenCalled();
    expect(extract).not.toHaveBeenCalled();
    expect(result.targets).toEqual(targets);
    expect(result.extractions).toEqual([]);
  });

  it("previews without persisting", async () => {
    const extract = vi.fn(async (input: ExtractInput) =>
      extraction(input.contentItemId, false),
    );
    const result = await runClaimExtractionOperator({
      mode: "preview",
      limit: 2,
      listTargets: async () => targets,
      resolveProvider: async () => ({
        status: "ready",
        providerKey: "subq",
        provider,
      }),
      extract,
    });
    expect(extract).toHaveBeenCalledTimes(2);
    expect(extract.mock.calls.map(([input]) => input.persist)).toEqual([
      false,
      false,
    ]);
    expect(result.extractions.map((entry) => entry.persisted)).toEqual([
      false,
      false,
    ]);
  });

  it("persists when requested", async () => {
    const extract = vi.fn(async (input: ExtractInput) =>
      extraction(input.contentItemId, true),
    );
    const result = await runClaimExtractionOperator({
      mode: "persist",
      limit: 1,
      articleId: targets[0]!.contentItemId,
      listTargets: async () => [targets[0]!],
      resolveProvider: async () => ({
        status: "ready",
        providerKey: "subq",
        provider,
      }),
      extract,
    });
    expect(extract).toHaveBeenCalledTimes(1);
    expect(extract.mock.calls[0]?.[0].persist).toBe(true);
    expect(result.extractions[0]?.persisted).toBe(true);
  });

  it("stops without extracting when the assignment is not SubQ", async () => {
    const extract = vi.fn(async () =>
      extraction(targets[0]!.contentItemId, false),
    );
    const result = await runClaimExtractionOperator({
      mode: "preview",
      limit: 2,
      listTargets: async () => targets,
      resolveProvider: async () => ({
        status: "unsupported_provider",
        providerKey: "google_ai_studio",
        message: "claim_extraction is assigned to google_ai_studio.",
      }),
      extract,
    });
    expect(extract).not.toHaveBeenCalled();
    expect(result.extractions).toEqual([]);
    expect(result.stopped).toEqual({
      reason: "unsupported_provider",
      message: "claim_extraction is assigned to google_ai_studio.",
    });
  });
});
