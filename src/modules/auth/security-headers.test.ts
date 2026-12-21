import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "../../../next.config";

function headerMap(production: boolean): Map<string, string> {
  return new Map(
    securityHeaders(production).map(({ key, value }) => [key, value]),
  );
}

describe("application security headers", () => {
  it("sends baseline browser hardening headers", () => {
    const headers = headerMap(false);
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers.get("Permissions-Policy")).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(headers.get("X-Permitted-Cross-Domain-Policies")).toBe("none");
  });

  it("only sends HSTS in production", () => {
    expect(headerMap(false).has("Strict-Transport-Security")).toBe(false);
    expect(headerMap(true).get("Strict-Transport-Security")).toBe(
      "max-age=31536000",
    );
  });

  it("locks down the content security policy", () => {
    const policy = contentSecurityPolicy(false);
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("frame-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(policy).toContain("form-action 'self'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toContain("'unsafe-eval'");
    // Inline scripts remain a documented gap until a nonce is available.
    expect(policy).toContain("script-src 'self' 'unsafe-inline'");
    expect(contentSecurityPolicy(true)).toContain("'unsafe-eval'");
  });
});
