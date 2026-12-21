import { describe, expect, it } from "vitest";
import {
  addFollow,
  parseLibrary,
  removeEntry,
  type LibraryPayload,
} from "./library-api";

const validPayload = {
  data: {
    articles: [
      {
        contentItemId: "a1",
        title: "Ferry service resumes",
        publisherName: "Fictional Publisher",
        publishedAt: "2026-01-02T08:00:00.000Z",
        savedAt: "2026-01-03T08:00:00.000Z",
        storyId: "s1",
      },
      { contentItemId: 42, title: "Broken entry" },
    ],
    stories: [
      {
        storyClusterId: "s1",
        title: "Ferry coverage",
        publisherCount: 2,
        savedAt: "2026-01-03T08:00:00.000Z",
      },
    ],
    categories: [
      {
        category: "Politics",
        followedAt: "2026-01-01T08:00:00.000Z",
        matchingArticles: 3,
      },
    ],
    publishers: [
      {
        publisherName: "Fictional Publisher",
        followedAt: "2026-01-01T08:00:00.000Z",
        matchingArticles: 4,
      },
    ],
    summary: {
      articleCount: 2,
      storyCount: 1,
      categoryCount: 1,
      publisherCount: 1,
    },
  },
};

describe("parseLibrary", () => {
  it("keeps valid entries and drops malformed ones", () => {
    const parsed = parseLibrary(validPayload);
    expect(parsed).not.toBeNull();
    expect(parsed?.articles).toHaveLength(1);
    expect(parsed?.articles[0]?.contentItemId).toBe("a1");
    expect(parsed?.stories[0]?.publisherCount).toBe(2);
    expect(parsed?.categories[0]?.matchingArticles).toBe(3);
    expect(parsed?.publishers[0]?.publisherName).toBe("Fictional Publisher");
  });

  it("derives summary counts when the summary is missing", () => {
    const parsed = parseLibrary({
      data: { ...validPayload.data, summary: undefined },
    });
    expect(parsed?.summary).toEqual({
      articleCount: 1,
      storyCount: 1,
      categoryCount: 1,
      publisherCount: 1,
    });
  });

  it("rejects a payload without the data envelope", () => {
    expect(parseLibrary({ articles: [] })).toBeNull();
    expect(parseLibrary(null)).toBeNull();
  });

  it("bounds long display text", () => {
    const parsed = parseLibrary({
      data: {
        ...validPayload.data,
        articles: [
          {
            ...validPayload.data.articles[0],
            title: "x".repeat(900),
          },
        ],
      },
    });
    expect(parsed?.articles[0]?.title).toHaveLength(400);
  });
});

function library(): LibraryPayload {
  const parsed = parseLibrary(validPayload);
  if (!parsed) throw new Error("fixture must parse");
  return parsed;
}

describe("optimistic library updates", () => {
  it("removes an article and decrements its count", () => {
    const next = removeEntry(library(), {
      kind: "articles",
      contentItemId: "a1",
    });
    expect(next.articles).toHaveLength(0);
    expect(next.summary.articleCount).toBe(1);
  });

  it("leaves the payload unchanged when the entry is unknown", () => {
    const before = library();
    const after = removeEntry(before, {
      kind: "categories",
      category: "Not followed",
    });
    expect(after).toBe(before);
  });

  it("adds a follow once and ignores a duplicate", () => {
    const first = addFollow(
      library(),
      { kind: "publishers", publisherName: "Another Publisher" },
      "2026-02-01T00:00:00.000Z",
    );
    expect(first.publishers).toHaveLength(2);
    expect(first.summary.publisherCount).toBe(2);
    const second = addFollow(
      first,
      { kind: "publishers", publisherName: "Another Publisher" },
      "2026-02-01T00:00:00.000Z",
    );
    expect(second).toBe(first);
  });
});
