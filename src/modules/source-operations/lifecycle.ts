/**
 * Source lifecycle vocabulary. Technical verification, collection
 * authorization, and activation are deliberately separate axes: a feed can be
 * technically readable without permission to collect it, and permission can be
 * granted before a feed is verified. The stage is the first unmet step of the
 * documented progression, never a replacement for the axes.
 */

export type SourceTechnicalState =
  | "not_checked"
  | "feed_discovered"
  | "verified"
  | "blocked"
  | "invalid"
  | "unavailable"
  | "under_review";

export type SourceAuthorizationState =
  | "not_reviewed"
  | "pending"
  | "authorized"
  | "restricted"
  | "expired"
  | "under_legal_review";

export type SourceActivationState = "inactive" | "active" | "suspended";

export type SourceLifecycleStage =
  | "not_checked"
  | "feed_discovered"
  | "verified"
  | "authorized"
  | "active"
  | "monitored";

export type SourceLifecycleInput = {
  endpointRegistered: boolean;
  feedVerificationStatus: string | null;
  authorizationStatus: string | null;
  approvalStatus?: string | null;
  authorizationExpiresAt?: Date | null;
  activationStatus?: string | null;
  recordsInWindow?: number;
  now?: Date;
};

export type SourceLifecycle = {
  stage: SourceLifecycleStage;
  technical: SourceTechnicalState;
  authorization: SourceAuthorizationState;
  activation: SourceActivationState;
  blockers: string[];
};

const authorizedStatuses = new Set([
  "authorized_metadata",
  "authorized_licensed",
]);
const restrictedStatuses = new Set(["restricted", "declined"]);
const pendingStatuses = new Set([
  "research_required",
  "permission_requested",
  "awaiting_response",
]);

export function sourceTechnicalState(
  status: string | null,
): SourceTechnicalState {
  switch (status) {
    case "live_verified":
      return "verified";
    case "not_checked":
    case null:
      return "not_checked";
    case "third_party_listed_not_tested":
      return "feed_discovered";
    case "blocked":
    case "robots_disallowed":
      return "blocked";
    case "invalid_feed":
    case "not_found":
      return "invalid";
    case "temporarily_unavailable":
      return "unavailable";
    case "under_review":
      return "under_review";
    default:
      return "not_checked";
  }
}

export function sourceAuthorizationState(input: {
  authorizationStatus: string | null;
  approvalStatus?: string | null;
  expiresAt?: Date | null;
  now?: Date;
}): SourceAuthorizationState {
  const status = input.authorizationStatus;
  if (!status || status === "not_reviewed") return "not_reviewed";
  if (status === "expired") return "expired";
  if (
    authorizedStatuses.has(status) &&
    input.expiresAt &&
    input.expiresAt.getTime() <= (input.now ?? new Date()).getTime()
  ) {
    return "expired";
  }
  if (status === "under_legal_review") return "under_legal_review";
  if (input.approvalStatus === "rejected") return "restricted";
  if (restrictedStatuses.has(status)) return "restricted";
  if (
    authorizedStatuses.has(status) &&
    (input.approvalStatus ?? "approved") === "approved"
  ) {
    return "authorized";
  }
  if (pendingStatuses.has(status) || status === "authorized_metadata") {
    return "pending";
  }
  return "pending";
}

export function sourceActivationState(
  status: string | null | undefined,
): SourceActivationState {
  if (status === "active") return "active";
  if (status === "suspended") return "suspended";
  return "inactive";
}

export function sourceLifecycle(input: SourceLifecycleInput): SourceLifecycle {
  const technical = input.endpointRegistered
    ? sourceTechnicalState(input.feedVerificationStatus)
    : "not_checked";
  const authorization = sourceAuthorizationState({
    authorizationStatus: input.authorizationStatus,
    approvalStatus: input.approvalStatus,
    expiresAt: input.authorizationExpiresAt,
    now: input.now,
  });
  const activation = sourceActivationState(input.activationStatus);
  const records = input.recordsInWindow ?? 0;
  const blockers: string[] = [];

  if (!input.endpointRegistered) blockers.push("endpoint_not_registered");
  if (technical !== "verified") blockers.push(`feed:${technical}`);
  if (authorization !== "authorized")
    blockers.push(`authorization:${authorization}`);
  if (activation !== "active") blockers.push(`activation:${activation}`);
  if (records === 0) blockers.push("no_records_in_window");

  let stage: SourceLifecycleStage;
  if (!input.endpointRegistered) {
    stage = "not_checked";
  } else if (technical !== "verified") {
    stage = "feed_discovered";
  } else if (authorization !== "authorized") {
    stage = "verified";
  } else if (activation !== "active") {
    stage = "authorized";
  } else if (records > 0) {
    stage = "monitored";
  } else {
    stage = "active";
  }

  return { stage, technical, authorization, activation, blockers };
}
