import {
  sourceLifecycle,
  type SourceActivationState,
  type SourceAuthorizationState,
  type SourceLifecycleStage,
  type SourceTechnicalState,
} from "@/modules/source-operations/lifecycle";

/**
 * One registered RSS/Atom source as observed for the coverage window. Counts
 * are persisted content records, never raw feed entries or provider deliveries.
 */
export type SourceCoverageEntry = {
  endpointId: string;
  publisherName: string;
  feedUrl: string;
  feedVerificationStatus: string | null;
  authorizationStatus: string | null;
  approvalStatus: string | null;
  authorizationExpiresAt: Date | null;
  activationStatus: string | null;
  recordsInWindow: number;
  attributionConflicts: number;
  lastFeedCheckedAt: Date | null;
  lastFeedSuccessAt: Date | null;
  feedError: string | null;
  lastRun: {
    startedAt: Date;
    status: string;
    errorCode: string | null;
    errorMessage: string | null;
  } | null;
  now: Date;
};

export type SourceCoverageSource = {
  endpointId: string;
  publisherName: string;
  feedUrl: string;
  lifecycleStage: SourceLifecycleStage;
  technicalStatus: SourceTechnicalState;
  authorizationStatus: SourceAuthorizationState;
  activationStatus: SourceActivationState;
  eligible: boolean;
  operational: boolean;
  recordsInWindow: number;
  attributionConflicts: number;
  lastFeedCheckedAt: Date | null;
  lastFeedSuccessAt: Date | null;
  feedError: string | null;
  latestFailure: {
    at: Date;
    status: string;
    errorCode: string | null;
    errorMessage: string | null;
  } | null;
  blockers: string[];
};

export type SourceCoverageTotals = {
  registeredSources: number;
  /** Authorized and technically verified; the operational-rate denominator. */
  eligibleSources: number;
  operationalSources: number;
  eligibleNotOperational: number;
  notEligible: number;
  /** Operational / eligible, or null when no source is eligible. */
  operationalRate: number | null;
};

export function classifySourceCoverage(
  entry: SourceCoverageEntry,
): SourceCoverageSource {
  const lifecycle = sourceLifecycle({
    endpointRegistered: true,
    feedVerificationStatus: entry.feedVerificationStatus,
    authorizationStatus: entry.authorizationStatus,
    approvalStatus: entry.approvalStatus,
    authorizationExpiresAt: entry.authorizationExpiresAt,
    activationStatus: entry.activationStatus,
    recordsInWindow: entry.recordsInWindow,
    now: entry.now,
  });
  const eligible =
    lifecycle.technical === "verified" &&
    lifecycle.authorization === "authorized";
  const operational =
    eligible && lifecycle.activation === "active" && entry.recordsInWindow > 0;
  const blockers =
    entry.recordsInWindow > 0
      ? lifecycle.blockers.filter(
          (blocker) => blocker !== "no_records_in_window",
        )
      : [...lifecycle.blockers];
  if (entry.lastRun?.status === "failed") {
    blockers.push(
      `ingestion_failed:${entry.lastRun.errorCode ?? "unknown_error"}`,
    );
  }
  if (entry.attributionConflicts > 0) {
    blockers.push(`attribution_conflicts:${entry.attributionConflicts}`);
  }
  return {
    endpointId: entry.endpointId,
    publisherName: entry.publisherName,
    feedUrl: entry.feedUrl,
    lifecycleStage: lifecycle.stage,
    technicalStatus: lifecycle.technical,
    authorizationStatus: lifecycle.authorization,
    activationStatus: lifecycle.activation,
    eligible,
    operational,
    recordsInWindow: entry.recordsInWindow,
    attributionConflicts: entry.attributionConflicts,
    lastFeedCheckedAt: entry.lastFeedCheckedAt,
    lastFeedSuccessAt: entry.lastFeedSuccessAt,
    feedError: entry.feedError,
    latestFailure: entry.lastRun
      ? {
          at: entry.lastRun.startedAt,
          status: entry.lastRun.status,
          errorCode: entry.lastRun.errorCode,
          errorMessage: entry.lastRun.errorMessage,
        }
      : null,
    blockers,
  };
}

export function summarizeSourceCoverage(entries: SourceCoverageEntry[]): {
  totals: SourceCoverageTotals;
  sources: SourceCoverageSource[];
  unavailable: Array<{
    endpointId: string;
    publisherName: string;
    blockers: string[];
  }>;
} {
  const sources = entries
    .map(classifySourceCoverage)
    .sort((left, right) =>
      left.publisherName.localeCompare(right.publisherName),
    );
  const eligibleSources = sources.filter((source) => source.eligible).length;
  const operationalSources = sources.filter(
    (source) => source.operational,
  ).length;
  // Every eligible source stays in the denominator, including ones with no
  // records or a failed latest run. Excluding failures would inflate the rate.
  const totals: SourceCoverageTotals = {
    registeredSources: sources.length,
    eligibleSources,
    operationalSources,
    eligibleNotOperational: eligibleSources - operationalSources,
    notEligible: sources.length - eligibleSources,
    operationalRate:
      eligibleSources > 0 ? operationalSources / eligibleSources : null,
  };
  return {
    totals,
    sources,
    unavailable: sources
      .filter((source) => !source.operational)
      .map((source) => ({
        endpointId: source.endpointId,
        publisherName: source.publisherName,
        blockers: source.blockers,
      })),
  };
}
