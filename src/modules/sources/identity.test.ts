import { describe, expect, it } from "vitest";
import {
  comparePublisherIdentity,
  normalizePublisherDomain,
  normalizePublisherName,
  publisherNamesAreSimilar,
  sourceIdentityRoles,
  summarizeAttributionIdentity,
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

describe("publisher identity resolution", () => {
  it("normalizes scheme, path, www, case, port, and trailing dots", () => {
    expect(normalizePublisherDomain("HTTPS://WWW.Example.com.ph/Path")).toBe(
      "example.com.ph",
    );
    expect(normalizePublisherDomain("example.com.ph:8080")).toBe(
      "example.com.ph",
    );
    expect(normalizePublisherDomain("https://example.com.ph.")).toBe(
      "example.com.ph",
    );
    expect(normalizePublisherDomain("https://exa_mple.com")).toBeNull();
    expect(normalizePublisherDomain("https://")).toBeNull();
  });

  it("treats lexical similarity as a lead, never as identity", () => {
    expect(
      publisherNamesAreSimilar("Example News", "Example News Network"),
    ).toBe(true);
    expect(
      publisherNamesAreSimilar("Inquirer", "Philippine Daily Inquirer"),
    ).toBe(true);
    expect(publisherNamesAreSimilar("Manila Bulletin", "Manila Times")).toBe(
      false,
    );
    expect(publisherNamesAreSimilar("", "Example News")).toBe(false);
  });

  it("maps observed names only on exact registered matches", () => {
    const summary = summarizeAttributionIdentity(
      [
        { name: "Example News", count: 3 },
        { name: "  example   news ", count: 2 },
        { name: "Example Daily", count: 4 },
        { name: "Example News Network", count: 1 },
        { name: "Unregistered Outlet", count: 5 },
      ],
      [
        { entityId: "entity-a", name: "Example News" },
        {
          entityId: "entity-b",
          name: "Example Broadcaster",
          aliases: ["Example Daily"],
        },
      ],
    );
    expect(summary.totalObservations).toBe(15);
    expect(summary.registeredObservations).toBe(9);
    expect(summary.attributionOnlyObservations).toBe(6);
    const news = summary.entries.find(
      (entry) =>
        entry.observedName.toLowerCase().includes("news") && entry.count === 5,
    );
    expect(news).toMatchObject({
      disposition: "registered",
      registeredEntityId: "entity-a",
      registeredEntityName: "Example News",
    });
    const daily = summary.entries.find((entry) => entry.count === 4);
    expect(daily).toMatchObject({
      disposition: "registered",
      registeredEntityId: "entity-b",
    });
    const network = summary.entries.find((entry) => entry.count === 1);
    expect(network).toMatchObject({
      disposition: "attribution_only",
      registeredEntityId: null,
      ambiguous: false,
    });
    expect(network?.similarRegisteredNames).toContain("Example News");
    expect(summary.rule).toContain("never establish common ownership");
  });

  it("keeps ambiguous exact matches attribution-only", () => {
    const summary = summarizeAttributionIdentity(
      [{ name: "Shared Name", count: 2 }],
      [
        { entityId: "entity-a", name: "Shared Name" },
        { entityId: "entity-b", name: "Other", aliases: ["Shared Name"] },
      ],
    );
    expect(summary.entries[0]).toMatchObject({
      disposition: "attribution_only",
      ambiguous: true,
      registeredEntityId: null,
    });
    expect(summary.attributionOnlyObservations).toBe(2);
  });
});
