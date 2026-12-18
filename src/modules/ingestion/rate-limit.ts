export type IngestionRateWindow = {
  windowStart: Date;
  requestCount: number;
};

export function getIngestionWindow(now: Date, windowSeconds: number): Date {
  const seconds = Math.floor(now.getTime() / 1000);
  const start = Math.floor(seconds / windowSeconds) * windowSeconds;
  return new Date(start * 1000);
}

export function isIngestionRateExceeded(
  window: IngestionRateWindow,
  limit: number,
): boolean {
  return limit <= 0 || window.requestCount >= limit;
}
