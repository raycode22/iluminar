import type { ProviderQuota } from "@/modules/providers/types";

function numeric(headers: Headers, names: string[]): number | undefined {
  for (const name of names) {
    const value = headers.get(name);
    if (value === null) continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function resetAt(headers: Headers): Date | null {
  const value = numeric(headers, [
    "x-ratelimit-reset",
    "ratelimit-reset",
    "x-rate-limit-reset",
  ]);
  if (value === undefined) return null;
  // Small values are seconds-until-reset; large ones are epoch seconds.
  return new Date(
    value > 1_000_000_000 ? value * 1000 : Date.now() + value * 1000,
  );
}

function retryAfterSeconds(headers: Headers): number | undefined {
  const raw = headers.get("retry-after");
  if (raw === null) return undefined;
  const numeric = Number(raw);
  if (Number.isFinite(numeric)) return numeric;
  const date = Date.parse(raw);
  return Number.isNaN(date)
    ? undefined
    : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

export function parseGenericQuota(headers: Headers): ProviderQuota {
  const remaining = numeric(headers, [
    "x-ratelimit-remaining",
    "ratelimit-remaining",
    "x-rate-limit-remaining",
  ]);
  const limit = numeric(headers, [
    "x-ratelimit-limit",
    "ratelimit-limit",
    "x-rate-limit-limit",
  ]);
  const retryAfter = retryAfterSeconds(headers);
  return {
    dailyUsed:
      remaining !== undefined && limit !== undefined
        ? Math.max(0, limit - remaining)
        : undefined,
    remaining,
    limit,
    resetAt: resetAt(headers),
    rateLimited:
      headers.get("x-ratelimit-remaining") === "0" || retryAfter !== undefined,
    retryAfterSeconds: retryAfter,
  };
}
