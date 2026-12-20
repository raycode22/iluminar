const sensitiveKey =
  /(token|secret|password|credential|api[-_]?key|authorization)/i;

/**
 * Recursively removes credential-bearing values from agent task payloads
 * before they are returned through the API. Token *counts* such as
 * `inputTokens` are not secrets and remain visible.
 */
export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[truncated]";
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((entry) => redactSensitive(entry, depth + 1));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        sensitiveKey.test(key) && !/tokens$/i.test(key)
          ? "[redacted]"
          : redactSensitive(entry, depth + 1),
      ]),
    );
  }
  return value;
}
