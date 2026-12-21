import { describe, expect, it } from "vitest";
import { sourceLifecycle } from "@/modules/source-operations/lifecycle";

const now = new Date("2026-12-21T00:00:00.000Z");

describe("source lifecycle", () => {
  it("starts at not checked and moves to feed discovered", () => {
    const unregistered = sourceLifecycle({
      endpointRegistered: false,
      feedVerificationStatus: null,
      authorizationStatus: null,
      now,
    });
    expect(unregistered.stage).toBe("not_checked");
    expect(unregistered.blockers).toContain("endpoint_not_registered");

    const discovered = sourceLifecycle({
      endpointRegistered: true,
      feedVerificationStatus: "third_party_listed_not_tested",
      authorizationStatus: "not_reviewed",
      activationStatus: "inactive",
      now,
    });
    expect(discovered.stage).toBe("feed_discovered");
    expect(discovered.technical).toBe("feed_discovered");
    expect(discovered.authorization).toBe("not_reviewed");
  });

  it("keeps technical verification separate from authorization", () => {
    const verifiedUnauthorized = sourceLifecycle({
      endpointRegistered: true,
      feedVerificationStatus: "live_verified",
      authorizationStatus: "not_reviewed",
      activationStatus: "inactive",
      now,
    });
    expect(verifiedUnauthorized.stage).toBe("verified");
    expect(verifiedUnauthorized.technical).toBe("verified");
    expect(verifiedUnauthorized.authorization).toBe("not_reviewed");
    expect(verifiedUnauthorized.blockers).toContain(
      "authorization:not_reviewed",
    );

    const restrictedButVerified = sourceLifecycle({
      endpointRegistered: true,
      feedVerificationStatus: "live_verified",
      authorizationStatus: "restricted",
      approvalStatus: "approved",
      activationStatus: "inactive",
      now,
    });
    expect(restrictedButVerified.stage).toBe("verified");
    expect(restrictedButVerified.authorization).toBe("restricted");
    expect(restrictedButVerified.technical).toBe("verified");
  });

  it("expires authorization even when the feed is verified and active", () => {
    const lifecycle = sourceLifecycle({
      endpointRegistered: true,
      feedVerificationStatus: "live_verified",
      authorizationStatus: "authorized_metadata",
      approvalStatus: "approved",
      authorizationExpiresAt: new Date("2026-12-20T00:00:00.000Z"),
      activationStatus: "active",
      recordsInWindow: 4,
      now,
    });
    expect(lifecycle.authorization).toBe("expired");
    expect(lifecycle.stage).toBe("verified");
    expect(lifecycle.blockers).toContain("authorization:expired");
  });

  it("reaches active only when authorized, then monitored with records", () => {
    const authorized = {
      endpointRegistered: true,
      feedVerificationStatus: "live_verified",
      authorizationStatus: "authorized_metadata",
      approvalStatus: "approved",
      now,
    };
    const inactive = sourceLifecycle({
      ...authorized,
      activationStatus: "inactive",
    });
    expect(inactive.stage).toBe("authorized");
    expect(inactive.blockers).toContain("activation:inactive");

    const active = sourceLifecycle({
      ...authorized,
      activationStatus: "active",
      recordsInWindow: 0,
    });
    expect(active.stage).toBe("active");

    const monitored = sourceLifecycle({
      ...authorized,
      activationStatus: "active",
      recordsInWindow: 3,
    });
    expect(monitored.stage).toBe("monitored");
    expect(monitored.blockers).not.toContain("no_records_in_window");
  });
});
