export type CircuitState = "closed" | "open" | "half_open";

export type ProviderRuntimeState = {
  providerKey: string;
  enabled: boolean;
  eligibility: "development_only" | "production_eligible";
  circuitState: CircuitState;
  consecutiveFailures: number;
  cooldownUntil: Date | null;
  remainingQuota: number | null;
  quotaLimit: number | null;
  /** When the reported quota resets; a passed reset makes it non-blocking. */
  quotaResetAt?: Date | null;
};

export type ProviderBlockReason =
  "disabled" | "circuit_open" | "quota_exhausted" | "quota_reserved";

export function providerBlockReason(
  state: ProviderRuntimeState,
  now = new Date(),
  options: { reservedQuotaPortion?: number; production?: boolean } = {},
): ProviderBlockReason | null {
  if (!state.enabled) return "disabled";
  if (options.production && state.eligibility !== "production_eligible") {
    return "disabled";
  }
  if (
    state.circuitState === "open" &&
    (!state.cooldownUntil || state.cooldownUntil > now)
  ) {
    return "circuit_open";
  }
  // A quota snapshot is only evidence for its own reset period. Once the
  // reported reset time has passed, retrying once is correct: the provider
  // has replenished the allowance even though no newer snapshot exists yet.
  const quotaCurrent =
    state.quotaResetAt == null || state.quotaResetAt.getTime() > now.getTime();
  if (quotaCurrent && state.remainingQuota !== null) {
    if (state.remainingQuota <= 0) return "quota_exhausted";
    const reserved =
      state.quotaLimit === null
        ? 0
        : Math.floor(state.quotaLimit * (options.reservedQuotaPortion ?? 0.1));
    if (reserved > 0 && state.remainingQuota <= reserved) {
      return "quota_reserved";
    }
  }
  return null;
}

export type FailureAction = "rotate" | "retry" | "fatal";

export function classifyProviderFailure(input: {
  httpStatus?: number;
  errorCode?: string;
}): FailureAction {
  if (
    input.errorCode === "AUTHENTICATION_FAILED" ||
    input.httpStatus === 401 ||
    input.httpStatus === 403
  ) {
    return "fatal";
  }
  if (
    input.errorCode === "INVALID_PROVIDER_RESPONSE" ||
    input.errorCode === "CONFIGURATION_REQUIRED" ||
    input.errorCode === "UNSUPPORTED_PARAMETER" ||
    input.httpStatus === 400 ||
    input.httpStatus === 422 ||
    input.httpStatus === 426
  ) {
    return "fatal";
  }
  if (
    input.httpStatus === 429 ||
    input.errorCode === "RATE_LIMITED" ||
    input.errorCode === "QUOTA_EXHAUSTED" ||
    input.errorCode === "CIRCUIT_OPEN"
  ) {
    return "rotate";
  }
  if (
    input.httpStatus === undefined ||
    input.httpStatus === 408 ||
    input.httpStatus === 425 ||
    input.httpStatus >= 500
  ) {
    return "rotate";
  }
  return "retry";
}

export function backoffWithJitter(
  consecutiveFailures: number,
  random = Math.random(),
  options: { baseMs?: number; maxMs?: number } = {},
): number {
  const base = options.baseMs ?? 1_000;
  const max = options.maxMs ?? 300_000;
  const exponential = Math.min(
    max,
    base * 2 ** Math.max(0, consecutiveFailures - 1),
  );
  return Math.round(exponential * (0.5 + random * 0.5));
}

export function nextCircuit(
  state: ProviderRuntimeState,
  outcome: "success" | "failure",
  now = new Date(),
  options: { failureThreshold?: number; cooldownMs?: number } = {},
): ProviderRuntimeState {
  const threshold = options.failureThreshold ?? 5;
  const cooldown = options.cooldownMs ?? 60_000;
  if (outcome === "success") {
    return {
      ...state,
      circuitState: "closed",
      consecutiveFailures: 0,
      cooldownUntil: null,
    };
  }
  const consecutiveFailures = state.consecutiveFailures + 1;
  if (state.circuitState === "half_open" || consecutiveFailures >= threshold) {
    const multiplier =
      state.circuitState === "half_open"
        ? 2 ** Math.min(6, consecutiveFailures - threshold + 1)
        : 1;
    return {
      ...state,
      circuitState: "open",
      consecutiveFailures,
      cooldownUntil: new Date(now.getTime() + cooldown * multiplier),
    };
  }
  return { ...state, consecutiveFailures };
}

export function circuitForAttempt(
  state: ProviderRuntimeState,
  now = new Date(),
): CircuitState {
  if (
    state.circuitState === "open" &&
    state.cooldownUntil &&
    state.cooldownUntil <= now
  ) {
    return "half_open";
  }
  return state.circuitState;
}
