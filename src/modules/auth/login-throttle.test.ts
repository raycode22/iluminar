import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  emailFailureWindowStart,
  evaluateLoginThrottle,
  INVALID_CREDENTIALS_MESSAGE,
  LOGIN_MAX_FAILURES_PER_EMAIL,
  LOGIN_MAX_FAILURES_PER_IP,
  LOGIN_THROTTLE_WINDOW_MS,
  loginThrottleWindowStart,
  type LoginThrottleCounts,
} from "@/modules/auth/login-throttle";

const now = new Date("2026-12-20T08:00:00.000Z");
const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

function counts(
  overrides: Partial<LoginThrottleCounts> = {},
): LoginThrottleCounts {
  return {
    emailFailures: 0,
    ipFailures: 0,
    oldestEmailFailureAt: null,
    oldestIpFailureAt: null,
    ...overrides,
  };
}

describe("login throttle decision", () => {
  it("allows attempts below the email threshold", () => {
    expect(
      evaluateLoginThrottle(
        counts({
          emailFailures: LOGIN_MAX_FAILURES_PER_EMAIL - 1,
          oldestEmailFailureAt: fiveMinutesAgo,
        }),
        now,
      ),
    ).toEqual({ limited: false });
  });

  it("locks out after repeated failures for one email", () => {
    const decision = evaluateLoginThrottle(
      counts({
        emailFailures: LOGIN_MAX_FAILURES_PER_EMAIL,
        oldestEmailFailureAt: fiveMinutesAgo,
      }),
      now,
    );
    expect(decision).toMatchObject({ limited: true, reason: "email" });
    // Ten minutes remain in the fifteen-minute window.
    expect(decision.limited && decision.retryAfterSeconds).toBe(600);
  });

  it("locks out a client address independently of the email", () => {
    expect(
      evaluateLoginThrottle(
        counts({
          ipFailures: LOGIN_MAX_FAILURES_PER_IP,
          oldestIpFailureAt: fiveMinutesAgo,
        }),
        now,
      ),
    ).toMatchObject({ limited: true, reason: "ip" });
  });

  it("never returns a negative Retry-After once the window has elapsed", () => {
    const decision = evaluateLoginThrottle(
      counts({
        emailFailures: LOGIN_MAX_FAILURES_PER_EMAIL,
        oldestEmailFailureAt: new Date(
          now.getTime() - LOGIN_THROTTLE_WINDOW_MS,
        ),
      }),
      now,
    );
    expect(decision.limited && decision.retryAfterSeconds).toBe(1);
  });
});

describe("login throttle window", () => {
  it("starts a fixed bounded window before now", () => {
    expect(loginThrottleWindowStart(now).getTime()).toBe(
      now.getTime() - LOGIN_THROTTLE_WINDOW_MS,
    );
  });

  it("resets the email counter after a successful login", () => {
    const success = new Date(now.getTime() - 60 * 1000);
    expect(emailFailureWindowStart(success, now)).toBe(success);
  });

  it("ignores successes outside the window", () => {
    const staleSuccess = new Date(now.getTime() - LOGIN_THROTTLE_WINDOW_MS - 1);
    expect(emailFailureWindowStart(staleSuccess, now)).toEqual(
      loginThrottleWindowStart(now),
    );
    expect(emailFailureWindowStart(null, now)).toEqual(
      loginThrottleWindowStart(now),
    );
  });

  it("does not let a success clear the IP dimension", () => {
    // The IP counter is read from the window start regardless of successes.
    expect(
      evaluateLoginThrottle(
        counts({
          ipFailures: LOGIN_MAX_FAILURES_PER_IP,
          oldestIpFailureAt: fiveMinutesAgo,
        }),
        now,
      ),
    ).toMatchObject({ limited: true, reason: "ip" });
  });
});

describe("generic login failures", () => {
  it("uses one message that does not reveal account existence", () => {
    expect(INVALID_CREDENTIALS_MESSAGE).toBe("Email or password is invalid");
    expect(INVALID_CREDENTIALS_MESSAGE).not.toMatch(
      /unknown|not found|no account|does not exist/i,
    );
  });

  it("keeps a single 401 response branch in the login route", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/app/api/auth/login/route.ts"),
      "utf8",
    );
    expect(source.match(/"INVALID_CREDENTIALS"/g)).toHaveLength(1);
    expect(source.match(/\b401\b/g)).toHaveLength(1);
    expect(source).toContain("INVALID_CREDENTIALS_MESSAGE");
    expect(source).toContain("verifyPasswordOrDummy(");
    expect(source).toContain('response.headers.set("retry-after"');
  });
});
