import { createHash } from "node:crypto";

export function createContentFingerprint(
  canonicalUrl: string,
  title: string,
  publishedAt?: string,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        canonicalUrl,
        title.trim().toLowerCase().replace(/\s+/g, " "),
        publishedAt ?? "",
      ]),
    )
    .digest("hex");
}
