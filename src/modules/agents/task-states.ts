export const agentTaskStatuses = [
  "pending",
  "queued",
  "running",
  "succeeded",
  "failed",
  "retry_wait",
  "cancelled",
  "quota_exhausted",
] as const;

export type AgentTaskStatus = (typeof agentTaskStatuses)[number];

const transitions: Record<AgentTaskStatus, AgentTaskStatus[]> = {
  pending: ["queued", "cancelled"],
  queued: ["running", "cancelled", "quota_exhausted"],
  running: [
    "succeeded",
    "failed",
    "retry_wait",
    "quota_exhausted",
    "cancelled",
  ],
  retry_wait: ["running", "queued", "cancelled", "failed"],
  quota_exhausted: ["queued", "cancelled"],
  succeeded: [],
  failed: ["queued"],
  cancelled: [],
};

export function canTransition(
  from: AgentTaskStatus,
  to: AgentTaskStatus,
): boolean {
  return transitions[from].includes(to);
}

export function assertTransition(
  from: AgentTaskStatus,
  to: AgentTaskStatus,
): void {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid agent task transition: ${from} -> ${to}`);
  }
}

/**
 * A status is terminal when no automatic progression remains. `failed` and
 * `quota_exhausted` are terminal until an operator explicitly requeues or
 * cancels them; `retry_wait` is not terminal because a worker will claim it.
 */
export function isTerminal(status: AgentTaskStatus): boolean {
  return (
    status === "succeeded" ||
    status === "cancelled" ||
    status === "failed" ||
    status === "quota_exhausted"
  );
}

export type AgentErrorCategory =
  | "rate_limited"
  | "quota_exhausted"
  | "unavailable"
  | "authentication"
  | "invalid_response"
  | "validation_failed"
  | "timeout"
  | "cancelled"
  | "configuration"
  | "unknown";

export function classifyAgentError(input: {
  category?: AgentErrorCategory;
  httpStatus?: number;
  errorCode?: string;
}): AgentErrorCategory {
  if (input.category) return input.category;
  if (
    input.errorCode === "AUTHENTICATION_FAILED" ||
    [401, 403].includes(input.httpStatus ?? 0)
  ) {
    return "authentication";
  }
  if (input.errorCode === "QUOTA_EXHAUSTED") return "quota_exhausted";
  if (input.httpStatus === 429 || input.errorCode === "RATE_LIMITED") {
    return "rate_limited";
  }
  if (input.httpStatus === 400 || input.httpStatus === 422) {
    return "configuration";
  }
  if (input.httpStatus !== undefined && input.httpStatus >= 500) {
    return "unavailable";
  }
  if (input.errorCode === "INVALID_PROVIDER_RESPONSE")
    return "invalid_response";
  if (input.errorCode === "TIMEOUT") return "timeout";
  if (input.errorCode === "CANCELLED") return "cancelled";
  return "unknown";
}

export function isRetryable(category: AgentErrorCategory): boolean {
  return ["rate_limited", "unavailable", "timeout"].includes(category);
}

export function retryDelayMs(
  attempt: number,
  random = Math.random(),
  options: { baseMs?: number; maxMs?: number; retryAfterSeconds?: number } = {},
): number {
  if (options.retryAfterSeconds !== undefined) {
    return Math.min(options.maxMs ?? 300_000, options.retryAfterSeconds * 1000);
  }
  const base = options.baseMs ?? 1_000;
  const max = options.maxMs ?? 300_000;
  const exponential = Math.min(max, base * 2 ** Math.max(0, attempt - 1));
  return Math.round(exponential * (0.5 + random * 0.5));
}
