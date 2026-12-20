import { describe, expect, it } from "vitest";
import {
  AUTH_CLEANUP_MARKER_INTERVAL_MS,
  LOGIN_ATTEMPT_RETENTION_MS,
  RATE_WINDOW_RETENTION_MS,
  SESSION_RETENTION_MS,
  authRetentionCutoffs,
  shouldRunAuthCleanup,
} from "@/modules/auth/retention";
import { LOGIN_THROTTLE_WINDOW_MS } from "@/modules/auth/login-throttle";

const now = new Date("2026-12-20T08:00:00.000Z");

describe("auth retention policy", () => {
  it("keeps login attempts for exactly the throttle window", () => {
    expect(LOGIN_ATTEMPT_RETENTION_MS).toBe(LOGIN_THROTTLE_WINDOW_MS);
  });

  it("retains rate windows and sessions for documented periods", () => {
    expect(RATE_WINDOW_RETENTION_MS).toBe(60 * 60 * 1000);
    expect(SESSION_RETENTION_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("computes exact cutoffs from now", () => {
    expect(authRetentionCutoffs(now)).toEqual({
      loginAttemptsBefore: new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_MS),
      rateWindowsBefore: new Date(now.getTime() - RATE_WINDOW_RETENTION_MS),
      sessionsBefore: new Date(now.getTime() - SESSION_RETENTION_MS),
    });
  });
});

describe("cleanup marker", () => {
  it("runs when no cleanup has happened", () => {
    expect(shouldRunAuthCleanup(now, undefined)).toBe(true);
  });

  it("skips while the marker is recent", () => {
    expect(
      shouldRunAuthCleanup(
        now,
        now.getTime() - (AUTH_CLEANUP_MARKER_INTERVAL_MS - 1),
      ),
    ).toBe(false);
  });

  it("runs once the marker interval has elapsed", () => {
    expect(
      shouldRunAuthCleanup(
        now,
        now.getTime() - AUTH_CLEANUP_MARKER_INTERVAL_MS,
      ),
    ).toBe(true);
  });
});
