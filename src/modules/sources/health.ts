export type SourceHealthInput = {
  endpointRegistered: boolean;
  feedVerificationStatus: string | null;
  active: boolean;
  latestRunStatus: string | null;
  latestRunErrorCode: string | null;
  lastSuccessfulAt: Date | null;
  now?: Date;
  staleAfterHours?: number;
};

export type SourceHealthState =
  "unavailable" | "unverified" | "inactive" | "failed" | "stale" | "healthy";

export function sourceHealthState(input: SourceHealthInput): SourceHealthState {
  if (!input.endpointRegistered) return "unavailable";
  if (
    !input.feedVerificationStatus ||
    !["live_verified"].includes(input.feedVerificationStatus)
  ) {
    return "unverified";
  }
  if (!input.active) return "inactive";
  if (input.latestRunStatus === "failed" && input.latestRunErrorCode !== null) {
    return "failed";
  }
  if (!input.lastSuccessfulAt) return "stale";
  const now = input.now ?? new Date();
  const staleAfter = (input.staleAfterHours ?? 72) * 3_600_000;
  return now.getTime() - input.lastSuccessfulAt.getTime() > staleAfter
    ? "stale"
    : "healthy";
}
