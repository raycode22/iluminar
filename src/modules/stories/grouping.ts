import { z } from "zod";

export const storyGroupingCandidateSchema = z.object({
  contentItemId: z.string().uuid(),
  title: z.string().min(1).max(500),
  publishedAt: z.string().datetime().optional(),
});

export type StoryGroupingCandidate = z.infer<
  typeof storyGroupingCandidateSchema
>;

export function normalizeGroupingTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\b(the|a|an|of|for|and|in|on|to|at|by)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function nearDuplicateScore(
  leftTitle: string,
  rightTitle: string,
): number {
  const left = normalizeGroupingTitle(leftTitle).split(" ").filter(Boolean);
  const right = normalizeGroupingTitle(rightTitle).split(" ").filter(Boolean);
  if (left.length === 0 || right.length === 0) return 0;
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  const intersection = [...leftSet].filter((word) => rightSet.has(word)).length;
  const union = new Set([...left, ...right]).size;
  return union === 0 ? 0 : intersection / union;
}
