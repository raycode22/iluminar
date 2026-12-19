import { describe, expect, it } from "vitest";
import {
  comparePublisherIdentity,
  normalizePublisherDomain,
  normalizePublisherName,
  sourceIdentityRoles,
} from "@/modules/sources/identity";

const base = {
  entityId: "a",
  name: "Example News",
  aliases: ["Example Daily"],
  domain: "https://www.Example.com.ph",
};

describe("publisher identity", () => {
  it("separates identity roles rather than collapsing them", () => {
    expect(sourceIdentityRoles).toEqual(
      expect.arrayContaining([
        "publisher",
        "parent_organization",
        "newsroom",
        "distribution_channel",
        "content_syndicator",
        "api_provider",
        "feed_endpoint",
        "social_account",
      ]),
    );
  });

  it("normalizes domains without inventing one", () => {
    expect(normalizePublisherDomain("https://www.Example.com.ph/path")).toBe(
      "example.com.ph",
    );
    expect(normalizePublisherDomain("not a domain")).toBeNull();
    expect(normalizePublisherDomain(null)).toBeNull();
  });

  it("normalizes names for comparison only", () => {
    expect(normalizePublisherName("  Example   NEWS ")).toBe("example news");
  });

  it("matches only exact domains or exact names and aliases", () => {
    expect(
      comparePublisherIdentity(base, {
        entityId: "b",
        name: "Different Brand",
        aliases: [],
        domain: "example.com.ph",
      }),
    ).toMatchObject({ sameIdentity: true, basis: "domain" });
    expect(
      comparePublisherIdentity(base, {
        entityId: "c",
        name: "Example Daily",
        aliases: [],
        domain: "example.net",
      }),
    ).toMatchObject({ sameIdentity: true, basis: "name" });
    expect(
      comparePublisherIdentity(base, {
        entityId: "d",
        name: "Example News Network",
        aliases: [],
        domain: "example-network.com",
      }),
    ).toMatchObject({ sameIdentity: false, basis: "none" });
  });
});
