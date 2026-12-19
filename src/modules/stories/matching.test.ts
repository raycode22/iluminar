import { describe, expect, it } from "vitest";
import {
  compareArticleToStory,
  distinctiveTitleTokens,
} from "@/modules/stories/matching";

const firstTyphoon = {
  title: "Typhoon Malaya hits Kalawit coast; thousands evacuate as floods rise",
  publishedAt: new Date("2026-04-03T08:00:00.000Z"),
};

describe("explainable story matching", () => {
  it("normalizes and stems distinctive title tokens", () => {
    expect(
      distinctiveTitleTokens("Floods rising: residents evacuating homes"),
    ).toEqual(expect.arrayContaining(["flood", "resident", "evacuat", "home"]));
  });

  it("auto-assigns clear cross-publisher reporting on the same event", () => {
    const result = compareArticleToStory(
      {
        title:
          "Typhoon Malaya slams Kalawit coast as thousands evacuate from rising floods",
        publishedAt: new Date("2026-04-03T09:30:00.000Z"),
      },
      [firstTyphoon],
    );
    expect(result.score).toBeGreaterThanOrEqual(75);
    expect(result.decision).toBe("auto_assigned");
    expect(result.sharedTokens).toEqual(
      expect.arrayContaining([
        "typhoon",
        "malaya",
        "kalawit",
        "coast",
        "evacuate",
      ]),
    );
  });

  it("requests review instead of assigning a weaker but plausible match", () => {
    const result = compareArticleToStory(
      {
        title: "Typhoon Malaya: evacuating coast residents as floods rise",
        publishedAt: new Date("2026-04-03T12:00:00.000Z"),
      },
      [firstTyphoon],
    );
    expect(result.score).toBeGreaterThanOrEqual(55);
    expect(result.score).toBeLessThan(75);
    expect(result.decision).toBe("needs_review");
  });

  it("does not merge separate typhoons with conflicting names or numbers", () => {
    const result = compareArticleToStory(
      {
        title:
          "Typhoon Bituin hits Kalawit coast; thousands evacuate as floods rise",
        publishedAt: new Date("2026-04-03T10:00:00.000Z"),
      },
      [firstTyphoon],
    );
    expect(result.score).toBe(0);
    expect(result.rationale).toContain("different subjects");
    expect(result.decision).toBeNull();
  });

  it("does not merge reports from separate legislative hearings", () => {
    const result = compareArticleToStory(
      {
        title: "Senate committee hearing on education budget",
        publishedAt: new Date("2026-04-03T10:00:00.000Z"),
      },
      [
        {
          title: "Senate committee hearing on health budget",
          publishedAt: new Date("2026-04-03T11:00:00.000Z"),
        },
      ],
    );
    expect(result.decision).toBe("needs_review");
  });

  it("rejects matches outside the comparison window", () => {
    const result = compareArticleToStory(
      {
        title:
          "Typhoon Malaya hits Kalawit coast; thousands evacuate as floods rise",
        publishedAt: new Date("2026-04-10T08:00:00.000Z"),
      },
      [firstTyphoon],
    );
    expect(result.score).toBe(0);
  });
});
