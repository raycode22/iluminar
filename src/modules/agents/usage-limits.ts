export type AgentUsageLimits = {
  maxTokensPerRequest: number;
  maxOutputTokens: number;
  maxRequestsPerTask: number;
  maxRequestsPerDay: number;
  maxTokensPerDay: number;
  maxConcurrentCalls: number;
};

export type AgentUsageSnapshot = {
  requestsForTask: number;
  requestsToday: number;
  tokensToday: number;
  concurrentCalls: number;
};

export function evaluateUsageLimits(
  limits: AgentUsageLimits,
  usage: AgentUsageSnapshot,
  requested: { tokens: number; outputTokens?: number },
): { allowed: true } | { allowed: false; reason: string } {
  if (usage.concurrentCalls >= limits.maxConcurrentCalls) {
    return { allowed: false, reason: "Concurrent model call limit reached" };
  }
  if (usage.requestsForTask >= limits.maxRequestsPerTask) {
    return { allowed: false, reason: "Per-task request limit reached" };
  }
  if (usage.requestsToday >= limits.maxRequestsPerDay) {
    return { allowed: false, reason: "Daily request limit reached" };
  }
  if (usage.tokensToday + requested.tokens > limits.maxTokensPerDay) {
    return { allowed: false, reason: "Daily token limit reached" };
  }
  if (requested.tokens > limits.maxTokensPerRequest) {
    return { allowed: false, reason: "Request token limit exceeded" };
  }
  if ((requested.outputTokens ?? 0) > limits.maxOutputTokens) {
    return { allowed: false, reason: "Output token limit exceeded" };
  }
  return { allowed: true };
}

export function agentUsageLimitsFromEnvironment(env: {
  AGENT_MAX_TOKENS_PER_REQUEST: number;
  AGENT_MAX_OUTPUT_TOKENS: number;
  AGENT_MAX_REQUESTS_PER_TASK: number;
  AGENT_MAX_REQUESTS_PER_DAY: number;
  AGENT_MAX_TOKENS_PER_DAY: number;
  AGENT_MAX_CONCURRENT_CALLS: number;
}): AgentUsageLimits {
  return {
    maxTokensPerRequest: env.AGENT_MAX_TOKENS_PER_REQUEST,
    maxOutputTokens: env.AGENT_MAX_OUTPUT_TOKENS,
    maxRequestsPerTask: env.AGENT_MAX_REQUESTS_PER_TASK,
    maxRequestsPerDay: env.AGENT_MAX_REQUESTS_PER_DAY,
    maxTokensPerDay: env.AGENT_MAX_TOKENS_PER_DAY,
    maxConcurrentCalls: env.AGENT_MAX_CONCURRENT_CALLS,
  };
}
