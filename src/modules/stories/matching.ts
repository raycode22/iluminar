import { normalizeGroupingTitle } from "@/modules/stories/grouping";

export const storyMatchMethodVersion = "title-overlap-v1";
export const storyMatchAutoThreshold = 80;
export const storyMatchReviewThreshold = 55;
export const storyMatchWindowHours = 72;

const genericTokens = new Set([
  "amid",
  "after",
  "before",
  "could",
  "just",
  "hit",
  "hits",
  "know",
  "may",
  "new",
  "now",
  "over",
  "photo",
  "photos",
  "report",
  "reports",
  "said",
  "says",
  "slam",
  "slams",
  "should",
  "thousand",
  "thousands",
  "today",
  "update",
  "updates",
  "video",
  "week",
  "rise",
  "rising",
  "will",
  "would",
  "year",
  "yesterday",
]);

export function stemToken(token: string): string {
  let stem = token;
  if (stem.length > 4 && stem.endsWith("ies")) {
    stem = `${stem.slice(0, -3)}y`;
  } else if (/(?:ses|xes|zes|ches|shes)$/.test(stem)) {
    stem = stem.slice(0, -2);
  } else if (stem.length > 4 && stem.endsWith("s") && !stem.endsWith("ss")) {
    stem = stem.slice(0, -1);
  }
  if (stem.length >= 8 && stem.endsWith("ing")) {
    return stem.slice(0, -3);
  }
  if (stem.length >= 7 && stem.endsWith("ed")) {
    return stem.slice(0, -2);
  }
  return stem;
}

export function distinctiveTitleTokens(title: string): string[] {
  return [
    ...new Set(
      normalizeGroupingTitle(title)
        .split(" ")
        .filter((token) => token.length >= 3 && !genericTokens.has(token))
        .map(stemToken),
    ),
  ];
}

function numericTokens(tokens: string[]): string[] {
  return tokens.filter((token) => /^\d/.test(token));
}

/**
 * Finds consecutive capitalized words ("Typhoon Malaya") and records the
 * second word under the first. Two titles that fill the same slot with
 * different names describe different subjects, not the same event.
 */
export function properNameSlots(title: string): Map<string, Set<string>> {
  const slots = new Map<string, Set<string>>();
  const words = title.split(/\s+/).filter(Boolean);
  for (let index = 0; index < words.length - 1; index += 1) {
    const lead = words[index].replace(/[^\p{L}\p{N}-]/gu, "");
    const name = words[index + 1].replace(/[^\p{L}\p{N}-]/gu, "");
    if (!lead || !name) continue;
    if (!/^\p{Lu}/u.test(lead) || !/^\p{Lu}/u.test(name)) continue;
    const key = lead.toLowerCase();
    const values = slots.get(key) ?? new Set<string>();
    values.add(name.toLowerCase());
    slots.set(key, values);
  }
  return slots;
}

export function conflictingProperNameSlots(
  leftTitle: string,
  rightTitle: string,
): string[] {
  const left = properNameSlots(leftTitle);
  const right = properNameSlots(rightTitle);
  const conflicts: string[] = [];
  for (const [key, leftValues] of left) {
    const rightValues = right.get(key);
    if (!rightValues) continue;
    const shared = [...leftValues].some((value) => rightValues.has(value));
    if (!shared) conflicts.push(key);
  }
  return conflicts;
}

export type StoryMatchSignals = {
  score: number;
  decision: "auto_assigned" | "needs_review" | null;
  sharedTokens: string[];
  jaccard: number;
  containment: number;
  hoursApart: number | null;
  conflictingNumbers: boolean;
  rationale: string;
};

export function compareArticleToStory(
  article: { title: string; publishedAt?: Date | null },
  storyItems: Array<{ title: string; publishedAt?: Date | null }>,
): StoryMatchSignals {
  const articleTokens = distinctiveTitleTokens(article.title);
  let best: StoryMatchSignals | null = null;

  for (const item of storyItems) {
    const itemTokens = distinctiveTitleTokens(item.title);
    if (articleTokens.length === 0 || itemTokens.length === 0) continue;
    const itemSet = new Set(itemTokens);
    const shared = articleTokens.filter((token) => itemSet.has(token));
    const union = new Set([...articleTokens, ...itemTokens]).size;
    const jaccard = union === 0 ? 0 : shared.length / union;
    const containment =
      shared.length / Math.min(articleTokens.length, itemTokens.length);
    const hoursApart =
      article.publishedAt && item.publishedAt
        ? Math.abs(article.publishedAt.getTime() - item.publishedAt.getTime()) /
          3_600_000
        : null;
    const articleNumbers = numericTokens(articleTokens);
    const itemNumbers = numericTokens(itemTokens);
    const conflictingNumbers =
      articleNumbers.length > 0 &&
      itemNumbers.length > 0 &&
      !articleNumbers.some((token) => itemNumbers.includes(token));
    const nameConflicts = conflictingProperNameSlots(article.title, item.title);

    const divergent =
      articleTokens.filter((token) => !itemSet.has(token)).length +
      itemTokens.filter((token) => !articleTokens.includes(token)).length;
    let score = Math.round(100 * (0.6 * containment + 0.4 * jaccard));
    let rationale = `${shared.length} shared title tokens; ${divergent} divergent tokens`;
    if (shared.length < 3 || !shared.some((token) => token.length >= 5)) {
      score = 0;
      rationale = "Too few distinctive shared tokens";
    } else if (hoursApart !== null && hoursApart > storyMatchWindowHours) {
      score = 0;
      rationale = `Published more than ${storyMatchWindowHours} hours apart`;
    } else if (conflictingNumbers) {
      score = 0;
      rationale = "Titles contain conflicting numbers or named figures";
    } else if (nameConflicts.length > 0) {
      score = 0;
      rationale = `Titles name different subjects after: ${nameConflicts.join(", ")}`;
    }

    if (!best || score > best.score) {
      const strongOverlap = containment >= 0.8 && jaccard >= 0.7;
      best = {
        score,
        decision:
          score >= storyMatchAutoThreshold && strongOverlap
            ? "auto_assigned"
            : score >= storyMatchReviewThreshold
              ? "needs_review"
              : null,
        sharedTokens: shared,
        jaccard,
        containment,
        hoursApart,
        conflictingNumbers,
        rationale,
      };
    }
  }

  return (
    best ?? {
      score: 0,
      decision: null,
      sharedTokens: [],
      jaccard: 0,
      containment: 0,
      hoursApart: null,
      conflictingNumbers: false,
      rationale: "No comparable story item exists",
    }
  );
}
