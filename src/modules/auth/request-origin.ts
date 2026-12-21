/**
 * Same-origin rule for state-changing requests. Kept free of Next.js and
 * environment imports so the decision is unit-testable.
 *
 * Browsers send `Origin` on every cross- and same-origin POST/PUT/PATCH/DELETE,
 * so an origin that is present must always match - even in development.
 * Non-browser clients (CLI, tests) omit it; that is tolerated outside
 * production only.
 */
export const MUTATION_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;

export type MutationOriginInput = {
  method: string;
  origin: string | null;
  /** Host header (or the request URL authority when it is absent). */
  host: string;
  requestUrl: string;
  forwardedProto?: string | null;
  /** Exact allowed origin from configuration, when configured. */
  allowedOrigin?: string | null;
  production: boolean;
};

export type MutationOriginDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: "missing-origin" | "opaque-origin" | "origin-mismatch";
    };

export function isMutationMethod(method: string): boolean {
  return (MUTATION_METHODS as readonly string[]).includes(method);
}

export function decideMutationOrigin(
  input: MutationOriginInput,
): MutationOriginDecision {
  if (!isMutationMethod(input.method)) return { allowed: true };

  const origin = input.origin?.trim();
  if (!origin) {
    return input.production
      ? { allowed: false, reason: "missing-origin" }
      : { allowed: true };
  }
  // Sandboxed iframes and some redirects serialize the origin as "null".
  if (origin === "null") return { allowed: false, reason: "opaque-origin" };

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return { allowed: false, reason: "origin-mismatch" };
  }
  if (!["http:", "https:"].includes(originUrl.protocol)) {
    return { allowed: false, reason: "origin-mismatch" };
  }

  if (input.allowedOrigin) {
    try {
      if (originUrl.origin !== new URL(input.allowedOrigin).origin) {
        return { allowed: false, reason: "origin-mismatch" };
      }
    } catch {
      return { allowed: false, reason: "origin-mismatch" };
    }
    return { allowed: true };
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(input.requestUrl);
  } catch {
    return { allowed: false, reason: "origin-mismatch" };
  }
  const expectedHost = input.host || requestUrl.host;
  if (!expectedHost || originUrl.host !== expectedHost) {
    return { allowed: false, reason: "origin-mismatch" };
  }
  const requestIsHttps =
    requestUrl.protocol === "https:" || input.forwardedProto === "https";
  if (requestIsHttps && originUrl.protocol !== "https:") {
    return { allowed: false, reason: "origin-mismatch" };
  }
  return { allowed: true };
}
