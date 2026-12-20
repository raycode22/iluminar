import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_DIRECTORY_LIMIT_PER_MINUTE,
  PUBLIC_DIRECTORY_WINDOW_SECONDS,
  PUBLIC_READER_LIMIT_PER_MINUTE,
  publicClientKey,
  rateLimitRetryAfterSeconds,
  rateLimitWindowStart,
} from "@/modules/auth/request-rate-limit";

describe("public read rate limit", () => {
  it("uses a conservative one-minute budget", () => {
    expect(PUBLIC_DIRECTORY_WINDOW_SECONDS).toBe(60);
    expect(PUBLIC_DIRECTORY_LIMIT_PER_MINUTE).toBeLessThanOrEqual(60);
    expect(PUBLIC_READER_LIMIT_PER_MINUTE).toBe(120);
  });

  it("hashes the client address and never returns it raw", () => {
    const headerless = new Request("http://localhost/api/articles");
    expect(publicClientKey(headerless)).toBeNull();

    const forwarded = new Request("http://localhost/api/articles", {
      headers: { "x-forwarded-for": "203.0.113.9" },
    });
    const forwardedKey = publicClientKey(forwarded);
    expect(forwardedKey).toMatch(/^[0-9a-f]{64}$/);
    expect(forwardedKey).not.toContain("203.0.113.9");

    const realIp = new Request("http://localhost/api/articles", {
      headers: { "x-real-ip": "203.0.113.9" },
    });
    expect(publicClientKey(realIp)).toBe(forwardedKey);
  });

  it("aligns the window to the start of the minute", () => {
    expect(
      rateLimitWindowStart(new Date("2026-12-20T08:00:42.500Z"), 60),
    ).toEqual(new Date("2026-12-20T08:00:00.000Z"));
  });

  it("reports the remaining window as Retry-After", () => {
    const windowStart = new Date("2026-12-20T08:00:00.000Z");
    expect(
      rateLimitRetryAfterSeconds(
        windowStart,
        60,
        new Date("2026-12-20T08:00:42.500Z"),
      ),
    ).toBe(18);
    expect(
      rateLimitRetryAfterSeconds(
        windowStart,
        60,
        new Date("2026-12-20T08:01:00.000Z"),
      ),
    ).toBe(1);
  });

  it("wires the shared limiter into both public directory routes", () => {
    for (const file of [
      "src/app/api/source-directory/route.ts",
      "src/app/api/source-directory/[entryId]/route.ts",
    ]) {
      const source = readFileSync(path.join(process.cwd(), file), "utf8");
      expect(source, file).toContain("enforcePublicReadLimit(");
      expect(source, file).toContain('"public-directory"');
      expect(source, file).toContain("PUBLIC_DIRECTORY_LIMIT_PER_MINUTE");
      expect(source, file).not.toContain("reservePublicRead(");
    }
  });
});
