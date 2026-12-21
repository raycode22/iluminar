import { describe, expect, it } from "vitest";
import {
  decideMutationOrigin,
  isMutationMethod,
  type MutationOriginInput,
} from "@/modules/auth/request-origin";

const base: MutationOriginInput = {
  method: "POST",
  origin: "http://localhost:3000",
  host: "localhost:3000",
  requestUrl: "http://localhost:3000/api/account/profile",
  production: true,
};

function decide(overrides: Partial<MutationOriginInput>) {
  return decideMutationOrigin({ ...base, ...overrides });
}

describe("mutation origin rule", () => {
  it("exempts safe methods", () => {
    expect(isMutationMethod("GET")).toBe(false);
    expect(isMutationMethod("HEAD")).toBe(false);
    expect(decide({ method: "GET", origin: null }).allowed).toBe(true);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(isMutationMethod(method)).toBe(true);
    }
  });

  it("requires an origin for browser mutations in production", () => {
    expect(decide({ origin: null })).toEqual({
      allowed: false,
      reason: "missing-origin",
    });
    expect(decide({ production: false, origin: null })).toEqual({
      allowed: true,
    });
  });

  it("rejects opaque origins even in development", () => {
    for (const production of [true, false]) {
      expect(decide({ origin: "null", production })).toEqual({
        allowed: false,
        reason: "opaque-origin",
      });
    }
  });

  it("accepts a same-host origin and rejects cross-origin mutations", () => {
    expect(decide({})).toEqual({ allowed: true });
    expect(decide({ origin: "https://evil.example" })).toEqual({
      allowed: false,
      reason: "origin-mismatch",
    });
    // A matching host but a non-HTTP scheme is never a browser origin.
    expect(decide({ origin: "file://localhost" })).toEqual({
      allowed: false,
      reason: "origin-mismatch",
    });
    expect(decide({ origin: "not a url" })).toEqual({
      allowed: false,
      reason: "origin-mismatch",
    });
  });

  it("rejects cross-origin browser mutations outside production too", () => {
    expect(
      decide({ production: false, origin: "https://evil.example" }),
    ).toEqual({ allowed: false, reason: "origin-mismatch" });
  });

  it("prefers an explicitly configured allowed origin", () => {
    const allowedOrigin = "https://iluminar.example";
    expect(
      decide({
        allowedOrigin,
        origin: allowedOrigin,
        host: "internal.local:3000",
      }),
    ).toEqual({ allowed: true });
    expect(
      decide({
        allowedOrigin,
        origin: "https://iluminar.example.evil.test",
      }),
    ).toEqual({ allowed: false, reason: "origin-mismatch" });
    expect(
      decide({ allowedOrigin, origin: "http://iluminar.example" }),
    ).toEqual({ allowed: false, reason: "origin-mismatch" });
  });

  it("rejects a plaintext origin when the request arrived over TLS", () => {
    expect(
      decide({
        origin: "http://app.example",
        host: "app.example",
        requestUrl: "https://app.example/api/account/profile",
      }),
    ).toEqual({ allowed: false, reason: "origin-mismatch" });
    expect(
      decide({
        origin: "http://app.example",
        host: "app.example",
        requestUrl: "http://app.example/api/account/profile",
        forwardedProto: "https",
      }),
    ).toEqual({ allowed: false, reason: "origin-mismatch" });
    expect(
      decide({
        origin: "https://app.example",
        host: "app.example",
        requestUrl: "https://app.example/api/account/profile",
      }),
    ).toEqual({ allowed: true });
  });

  it("falls back to the request URL authority when Host is absent", () => {
    expect(
      decide({
        host: "",
        requestUrl: "http://127.0.0.1:3000/api/account/profile",
        origin: "http://127.0.0.1:3000",
      }),
    ).toEqual({ allowed: true });
  });
});
