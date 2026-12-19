import { describe, expect, it } from "vitest";
import { assessPhilippineRelevance } from "@/modules/providers/philippines-relevance";

const now = new Date("2026-12-19T00:00:00.000Z");

describe("Philippine relevance validation", () => {
  it("confirms a Philippine government policy story from multiple signals", () => {
    const result = assessPhilippineRelevance({
      title: "Senate of the Philippines committee reviews budget",
      description:
        "The hearing in Manila examined the Department of Health budget.",
      url: "https://news.example/story",
      publisherDomain: "example.ph",
      providerCountry: "ph",
      now,
    });
    expect(result.classification).toBe("confirmed");
    expect(result.evidence.map((entry) => entry.signal)).toEqual(
      expect.arrayContaining(["philippine_institution", "philippine_place"]),
    );
  });

  it("does not confirm a foreign story merely because the provider filtered on country", () => {
    const result = assessPhilippineRelevance({
      title: "Election results announced in France",
      description: "Paris coalition negotiations continue after the vote.",
      url: "https://foreign.example/world/france",
      publisherDomain: "foreign.example",
      providerCountry: "ph",
      now,
    });
    expect(result.classification).not.toBe("confirmed");
    expect(result.classification).not.toBe("probable");
  });

  it("does not confirm an article merely for mentioning the Philippines", () => {
    const result = assessPhilippineRelevance({
      title: "Global markets watch the Philippines",
      url: "https://foreign.example/markets",
      publisherDomain: "foreign.example",
      now,
    });
    expect(result.classification).toBe("uncertain");
  });

  it("does not confirm an article merely because the publisher is Philippine-based", () => {
    const result = assessPhilippineRelevance({
      title: "Hollywood awards recap",
      url: "https://entertainment.example.ph/awards",
      publisherDomain: "entertainment.example.ph",
      now,
    });
    expect(result.classification).toBe("probable");
  });

  it("does not confirm a story merely for mentioning a Filipino person", () => {
    const result = assessPhilippineRelevance({
      title: "Filipino chef wins an international baking prize",
      description: "The chef works in a restaurant in Paris.",
      url: "https://foreign.example/food",
      publisherDomain: "foreign.example",
      now,
    });
    expect(result.classification).not.toBe("confirmed");
  });

  it("records a versioned assessment timestamp", () => {
    const result = assessPhilippineRelevance({
      title: "Manila court rules on a case",
      url: "https://news.example/court",
      now,
    });
    expect(result.classifierVersion).toBe("ph-relevance-v1");
    expect(result.assessedAt).toBe(now.toISOString());
  });
});
