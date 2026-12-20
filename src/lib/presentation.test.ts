import { describe, expect, it } from "vitest";
import {
  displayCategory,
  headlineSignals,
  isGenericSection,
  publisherInitial,
  renderableImageUrl,
  safeHttpUrl,
  sharedHeadlineTerms,
} from "@/lib/presentation";

describe("safeHttpUrl", () => {
  it("accepts HTTP and HTTPS and rejects other schemes", () => {
    expect(safeHttpUrl("https://example.ph/story")).toBe(
      "https://example.ph/story",
    );
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,hello")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});

describe("renderableImageUrl", () => {
  it("allows only same-origin paths and policy-approved hosts", () => {
    expect(renderableImageUrl("/iluminar-icon.png")).toBe("/iluminar-icon.png");
    expect(
      renderableImageUrl(
        "https://cdn.jsdelivr.net/npm/@fluentui/svg-icons@1.1.348/icons/home_24_regular.svg",
      ),
    ).toContain("cdn.jsdelivr.net");
    expect(
      renderableImageUrl("https://publisher.example/image.jpg"),
    ).toBeNull();
    expect(renderableImageUrl("//publisher.example/image.jpg")).toBeNull();
  });
});

describe("publisherInitial", () => {
  it("uses one or two word initials", () => {
    expect(publisherInitial("Official Gazette of the Philippines")).toBe("OG");
    expect(publisherInitial("tribune.net.ph")).toBe("T");
    expect(publisherInitial("Bulatlat")).toBe("B");
    expect(publisherInitial("")).toBe("I");
  });
});

describe("category helpers", () => {
  it("capitalizes lowercase feed labels without changing mixed-case ones", () => {
    expect(displayCategory("sports")).toBe("Sports");
    expect(displayCategory("Labor & Trade Union")).toBe("Labor & Trade Union");
  });

  it("recognizes generic bucket labels", () => {
    expect(isGenericSection("Top")).toBe(true);
    expect(isGenericSection("Latest Stories")).toBe(true);
    expect(isGenericSection("Executive Issuances")).toBe(false);
  });
});

describe("headlineSignals", () => {
  it("extracts deterministic headline observations", () => {
    const signals = headlineSignals(
      'Sara Duterte: "I will not resign" as 57% poll shows?',
    );
    expect(signals.wordCount).toBeGreaterThan(5);
    expect(signals.firstWords).toBe('Sara Duterte: "I will not resign"');
    expect(signals.isQuestion).toBe(true);
    expect(signals.isExclamation).toBe(false);
    expect(signals.quotedPhrases).toContain("I will not resign");
    expect(signals.numbers).toContain("57%");
  });
});

describe("sharedHeadlineTerms", () => {
  it("returns distinctive terms repeated across headlines", () => {
    const terms = sharedHeadlineTerms([
      "Senate panel reviews transport budget",
      "Transport budget faces Senate scrutiny",
      "Unrelated headline about weather",
    ]);
    expect(terms).toContain("transport");
    expect(terms).toContain("budget");
    expect(terms).toContain("senate");
    expect(terms).not.toContain("weather");
  });
});
