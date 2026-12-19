import { describe, expect, it } from "vitest";
import {
  authorizationBlockReason,
  defaultApprovedMetadataFields,
  validateApprovedScope,
} from "@/modules/onboarding/scope";

describe("collection authorization scope", () => {
  it("requires title and link", () => {
    expect(validateApprovedScope([])).toMatchObject({
      ok: false,
      missing: ["title", "link"],
    });
    expect(validateApprovedScope(["title"])).toMatchObject({
      ok: false,
      missing: ["link"],
    });
    expect(validateApprovedScope(["link"])).toMatchObject({
      ok: false,
      missing: ["title"],
    });
    expect(validateApprovedScope(["title", "link"])).toEqual({ ok: true });
    expect(validateApprovedScope(defaultApprovedMetadataFields)).toEqual({
      ok: true,
    });
  });

  it("blocks missing, unauthorized, and expired decisions", () => {
    const now = new Date("2026-12-19T00:00:00.000Z");
    expect(authorizationBlockReason(null, now)).toBe(
      "SOURCE_POLICY_REVIEW_REQUIRED",
    );
    for (const authorizationStatus of [
      "permission_requested",
      "awaiting_response",
      "restricted",
      "declined",
      "expired",
      "under_legal_review",
    ]) {
      expect(
        authorizationBlockReason({ authorizationStatus, expiresAt: null }, now),
      ).toBe("SOURCE_POLICY_REVIEW_REQUIRED");
    }
    expect(
      authorizationBlockReason(
        {
          authorizationStatus: "authorized_metadata",
          expiresAt: new Date("2026-12-18T00:00:00.000Z"),
        },
        now,
      ),
    ).toBe("SOURCE_AUTHORIZATION_EXPIRED");
    expect(
      authorizationBlockReason(
        {
          authorizationStatus: "authorized_metadata",
          expiresAt: new Date("2027-01-01T00:00:00.000Z"),
        },
        now,
      ),
    ).toBeNull();
  });
});
