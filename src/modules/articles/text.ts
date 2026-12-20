const namedEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
};

/**
 * Decodes the numeric and common named character references that appear in
 * publisher feed titles. Unknown references are preserved verbatim.
 */
export function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g,
    (match, entity: string) => {
      if (entity.startsWith("#")) {
        const hexadecimal = entity[1]?.toLowerCase() === "x";
        const digits = entity.slice(hexadecimal ? 2 : 1);
        const codePoint = Number.parseInt(digits, hexadecimal ? 16 : 10);
        return Number.isFinite(codePoint) &&
          codePoint > 0 &&
          codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : match;
      }
      return namedEntities[entity.toLowerCase()] ?? match;
    },
  );
}

/**
 * Creates a plain-text display value from publisher-supplied feed text.
 * Markup is removed, character references are decoded, and runs of
 * whitespace are collapsed. The result is always rendered as text, never
 * as HTML.
 */
export function cleanDisplayText(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

const placeholderExcerpts = new Set([
  "only available in paid plans",
  "this article is for subscribers only",
  "subscribe to continue reading",
  "please subscribe to continue reading",
]);

/**
 * Some providers return a paywall notice in the description field. It is not
 * an excerpt of the article, so it is treated as absent rather than shown as
 * a summary.
 */
export function cleanPermittedExcerpt(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const cleaned = cleanDisplayText(value)
    .replace(/\s*The post .+? appeared first on .+?\.\s*$/i, "")
    .trim();
  if (!cleaned) return null;
  return placeholderExcerpts.has(cleaned.toLowerCase()) ? null : cleaned;
}
