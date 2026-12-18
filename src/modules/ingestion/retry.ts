export type RetryResult<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; error: Error; attempts: number };

export function getRetryDelayMs(
  attemptCount: number,
  baseDelayMs = 30_000,
  maxDelayMs = 3_600_000,
): number {
  const exponent = Math.max(0, attemptCount - 1);
  return Math.min(maxDelayMs, baseDelayMs * 2 ** exponent);
}

export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  options: { attempts?: number; baseDelayMs?: number } = {},
): Promise<RetryResult<T>> {
  const attempts = options.attempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 250;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return { ok: true, value: await operation(), attempts: attempt };
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) =>
          setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1)),
        );
      }
    }
  }

  return {
    ok: false,
    error:
      lastError instanceof Error
        ? lastError
        : new Error("Unknown retry failure"),
    attempts,
  };
}
