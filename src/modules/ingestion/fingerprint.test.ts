import { describe, expect, it } from "vitest";
import { createContentFingerprint } from "@/modules/ingestion/fingerprint";

describe("createContentFingerprint", () => {
  it("is stable for equivalent title whitespace", () => {
    const left = createContentFingerprint(
      "https://example.com/story",
      "  Manila   Story ",
      "2025-12-15T10:30:00.000Z",
    );
    const right = createContentFingerprint(
      "https://example.com/story",
      "manila story",
      "2025-12-15T10:30:00.000Z",
    );
    expect(left).toBe(right);
  });

  it("changes for a different canonical URL", () => {
    expect(createContentFingerprint("https://example.com/a", "Story")).not.toBe(
      createContentFingerprint("https://example.com/b", "Story"),
    );
  });
});
