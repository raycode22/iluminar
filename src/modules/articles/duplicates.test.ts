import { describe, expect, it } from "vitest";
import {
  assessDuplicate,
  changedArticleFields,
  type ExistingArticleSnapshot,
} from "@/modules/articles/duplicates";

const existing: ExistingArticleSnapshot = {
  id: "00000000-0000-4000-8000-000000000001",
  canonicalUrl: "https://news.example/story",
  fingerprint: "a".repeat(64),
  title: "Ferry terminal closes after inspection",
  permittedExcerpt: "First excerpt",
  author: "Jane Reporter",
  publishedAt: new Date("2026-04-03T08:00:00.000Z"),
};

describe("article duplicate assessment", () => {
  it("detects an exact duplicate by canonical URL and unchanged metadata", () => {
    expect(
      assessDuplicate({
        incoming: {
          canonicalUrl: existing.canonicalUrl,
          fingerprint: existing.fingerprint,
          title: existing.title,
          permittedExcerpt: existing.permittedExcerpt ?? undefined,
          author: existing.author ?? undefined,
          publishedAt: existing.publishedAt?.toISOString(),
        },
        byCanonicalUrl: existing,
        byExternalGuid: null,
        recent: [existing],
      }),
    ).toMatchObject({ decision: "exact_duplicate", existingId: existing.id });
  });

  it("detects a changed feed entry as an update and names the changed fields", () => {
    const incoming = {
      canonicalUrl: existing.canonicalUrl,
      fingerprint: "b".repeat(64),
      title: "Ferry terminal closes after structural inspection",
      permittedExcerpt: "Updated excerpt",
      author: "Jane Reporter",
      publishedAt: existing.publishedAt?.toISOString(),
    };
    expect(changedArticleFields(existing, incoming)).toEqual([
      "title",
      "permittedExcerpt",
    ]);
    expect(
      assessDuplicate({
        incoming,
        byCanonicalUrl: existing,
        byExternalGuid: null,
        recent: [existing],
      }),
    ).toMatchObject({ decision: "updated_article" });
  });

  it("preserves the original record when another channel returns the same URL", () => {
    const result = assessDuplicate({
      incoming: {
        canonicalUrl: existing.canonicalUrl,
        fingerprint: "f".repeat(64),
        title: "A syndicated copy with a different headline",
      },
      incomingEndpointId: "00000000-0000-4000-8000-000000000002",
      byCanonicalUrl: {
        ...existing,
        endpointId: "00000000-0000-4000-8000-000000000003",
      },
      byExternalGuid: null,
      recent: [],
    });
    expect(result).toMatchObject({
      decision: "same_canonical_article",
      existingId: existing.id,
    });
    expect(result.rationale).toContain("another ingestion channel");
  });

  it("matches by external feed identifier when the URL differs", () => {
    expect(
      assessDuplicate({
        incoming: {
          canonicalUrl: "https://news.example/alternative-url",
          fingerprint: "c".repeat(64),
          title: existing.title,
          permittedExcerpt: existing.permittedExcerpt ?? undefined,
          author: existing.author ?? undefined,
          publishedAt: existing.publishedAt?.toISOString(),
        },
        byCanonicalUrl: null,
        byExternalGuid: existing,
        recent: [],
      }),
    ).toMatchObject({ decision: "same_canonical_article" });
  });

  it("records an untrusted near-duplicate without merging it", () => {
    const result = assessDuplicate({
      incoming: {
        canonicalUrl: "https://other.example/copy",
        fingerprint: "d".repeat(64),
        title: "Ferry terminal closes after inspection",
      },
      byCanonicalUrl: null,
      byExternalGuid: null,
      recent: [existing],
    });
    expect(result).toMatchObject({
      decision: "near_duplicate",
      existingId: existing.id,
    });
  });

  it("keeps similarly themed but distinct reporting separate", () => {
    expect(
      assessDuplicate({
        incoming: {
          canonicalUrl: "https://other.example/waterworks",
          fingerprint: "e".repeat(64),
          title: "Provincial waterworks budget hearing scheduled",
        },
        byCanonicalUrl: null,
        byExternalGuid: null,
        recent: [existing],
      }).decision,
    ).toBe("separate_reporting");
  });
});
