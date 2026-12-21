import { describe, expect, it } from "vitest";
import {
  assertOutboundHostAllowed,
  checkOutboundHost,
  deniedCollectionHosts,
  isDeniedCollectionHost,
  normalizeOutboundHostname,
  OutboundHostDeniedError,
} from "@/modules/ingestion/outbound-host-policy";

describe("outbound collection host policy", () => {
  it("denies the configured host and every subdomain", () => {
    for (const hostname of deniedCollectionHosts) {
      expect(isDeniedCollectionHost(hostname)).toBe(true);
      expect(isDeniedCollectionHost(`data.${hostname}`)).toBe(true);
      expect(isDeniedCollectionHost(`a.b.${hostname}`)).toBe(true);
    }
  });

  it("normalizes case and a trailing root dot before matching", () => {
    expect(normalizeOutboundHostname(" GSO.Phivolcs.DOST.gov.PH. ")).toBe(
      "gso.phivolcs.dost.gov.ph",
    );
    expect(isDeniedCollectionHost("GSO.Phivolcs.DOST.gov.PH.")).toBe(true);
    expect(checkOutboundHost("Data.GSO.Phivolcs.DOST.gov.PH.")).toEqual({
      allowed: false,
      code: "HOST_DENIED",
      hostname: "data.gso.phivolcs.dost.gov.ph",
    });
  });

  it("does not deny lookalike or parent domains", () => {
    for (const hostname of [
      "notgso.phivolcs.dost.gov.ph",
      "gso.phivolcs.dost.gov.ph.evil.example",
      "phivolcs.dost.gov.ph",
      "dost.gov.ph",
      "news.google.com",
      "gso.phivolcs.dost.gov.ph.example",
      "8.8.8.8",
    ]) {
      expect(isDeniedCollectionHost(hostname), hostname).toBe(false);
      expect(checkOutboundHost(hostname), hostname).toEqual({
        allowed: true,
        hostname: hostname.toLowerCase(),
      });
    }
  });

  it("throws a typed refusal instead of a generic error", () => {
    expect(() => assertOutboundHostAllowed("gso.phivolcs.dost.gov.ph")).toThrow(
      OutboundHostDeniedError,
    );
    try {
      assertOutboundHostAllowed("sub.gso.phivolcs.dost.gov.ph");
      expect.unreachable("denied host was allowed");
    } catch (error) {
      expect(error).toBeInstanceOf(OutboundHostDeniedError);
      expect(error).toMatchObject({
        name: "OutboundHostDeniedError",
        code: "HOST_DENIED",
        hostname: "sub.gso.phivolcs.dost.gov.ph",
      });
    }
    expect(() => assertOutboundHostAllowed("news.google.com")).not.toThrow();
  });
});
