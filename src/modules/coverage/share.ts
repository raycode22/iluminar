import { z } from "zod";

/**
 * Deterministic Coverage Share calculation over an observed article sample.
 * Everything here is descriptive: shares describe only the observations that
 * were supplied, never audience reach, influence, or total media attention.
 */
export const coverageShareObservationSchema = z.object({
  articleId: z.string().trim().min(1),
  publisherId: z.string().trim().min(1).nullish(),
  publisherName: z.string().max(300).nullish(),
  storyId: z.string().trim().min(1).nullish(),
  storyTitle: z.string().max(300).nullish(),
  publishedAt: z.coerce.date(),
});

export type CoverageShareObservation = z.infer<
  typeof coverageShareObservationSchema
>;

export const coverageShareInputSchema = z.object({
  observations: z.array(coverageShareObservationSchema),
  window: z
    .object({ start: z.coerce.date(), end: z.coerce.date() })
    .refine(({ start, end }) => end.getTime() > start.getTime(), {
      message: "Window end must be later than window start",
      path: ["end"],
    })
    .optional(),
});

export type CoverageShareInput = z.infer<typeof coverageShareInputSchema>;

export type CoverageShareWindow = { start: Date; end: Date };

export type PublisherShare = {
  publisherKey: string;
  publisherName: string;
  count: number;
  /** Fraction of the disclosed denominator, or null when it is zero. */
  share: number | null;
};

export type CoverageConcentration = {
  topPublisher: PublisherShare | null;
  topPublisherShare: number | null;
  top3Share: number | null;
  /** Fewest publishers whose counts reach half of the sample, or null. */
  publishersNeededFor50: number | null;
};

export type StoryCoverageDisparity = {
  storyId: string;
  storyTitle: string;
  observationCount: number;
  publisherCount: number;
  publishers: PublisherShare[];
  publishersElsewhereCount: number;
  absentPublishersElsewhere: Array<{
    publisherKey: string;
    publisherName: string;
  }>;
  observedDisparity: boolean;
  disparityLabel: string;
  disparityNote: string;
};

export type CoverageShareSummary = {
  sampleLabel: "Observed sample";
  denominator: number;
  window: CoverageShareWindow | null;
  uniquePublishers: number;
  publisherCounts: PublisherShare[];
  unknownPublisher: { observations: number; share: number | null };
  concentration: CoverageConcentration;
  stories: StoryCoverageDisparity[];
  unassignedObservations: number;
  excluded: { duplicateObservations: number; outsideWindow: number };
  disclosure: {
    denominator: string;
    gaps: string;
  };
};

const sampleLabel = "Observed sample" as const;
const gapDisclaimer =
  "Observed sample disparity only. Publishers active elsewhere in the sample are absent from this story. This is not evidence of suppression, censorship, coordination, or editorial intent.";

function normalizeLabel(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function publisherIdentity(observation: CoverageShareObservation): {
  key: string;
  name: string;
} | null {
  const name = normalizeLabel(observation.publisherName);
  const id = normalizeLabel(observation.publisherId);
  if (id) return { key: `id:${id}`, name: name || id };
  if (name) return { key: `name:${name.toLowerCase()}`, name };
  return null;
}

function sortedShares(
  entries: Iterable<{ key: string; name: string; count: number }>,
  denominator: number,
): PublisherShare[] {
  return [...entries]
    .sort(
      (left, right) =>
        right.count - left.count || left.name.localeCompare(right.name),
    )
    .map((entry) => ({
      publisherKey: entry.key,
      publisherName: entry.name,
      count: entry.count,
      share: denominator > 0 ? entry.count / denominator : null,
    }));
}

export function calculateCoverageShare(
  input: CoverageShareInput,
): CoverageShareSummary {
  const parsed = coverageShareInputSchema.parse(input);
  const windowStart = parsed.window?.start.getTime() ?? null;
  const windowEnd = parsed.window?.end.getTime() ?? null;
  const seenArticleIds = new Set<string>();
  const included: CoverageShareObservation[] = [];
  let duplicateObservations = 0;
  let outsideWindow = 0;

  for (const observation of parsed.observations) {
    const time = observation.publishedAt.getTime();
    if (
      (windowStart !== null && time < windowStart) ||
      (windowEnd !== null && time > windowEnd)
    ) {
      outsideWindow += 1;
      continue;
    }
    if (seenArticleIds.has(observation.articleId)) {
      duplicateObservations += 1;
      continue;
    }
    seenArticleIds.add(observation.articleId);
    included.push(observation);
  }

  const denominator = included.length;
  const publisherMap = new Map<
    string,
    { key: string; name: string; count: number }
  >();
  let unknownObservations = 0;
  let unassignedObservations = 0;
  const storyMap = new Map<
    string,
    {
      storyId: string;
      storyTitle: string;
      observationCount: number;
      publishers: Map<string, { key: string; name: string; count: number }>;
    }
  >();

  for (const observation of included) {
    const publisher = publisherIdentity(observation);
    if (publisher) {
      const current = publisherMap.get(publisher.key);
      if (current) current.count += 1;
      else publisherMap.set(publisher.key, { ...publisher, count: 1 });
    } else {
      unknownObservations += 1;
    }
    if (!observation.storyId) {
      unassignedObservations += 1;
      continue;
    }
    const story = storyMap.get(observation.storyId) ?? {
      storyId: observation.storyId,
      storyTitle:
        normalizeLabel(observation.storyTitle) || "Untitled story cluster",
      observationCount: 0,
      publishers: new Map<
        string,
        { key: string; name: string; count: number }
      >(),
    };
    story.observationCount += 1;
    if (publisher) {
      const current = story.publishers.get(publisher.key);
      if (current) current.count += 1;
      else story.publishers.set(publisher.key, { ...publisher, count: 1 });
    }
    storyMap.set(observation.storyId, story);
  }

  const publisherCounts = sortedShares(publisherMap.values(), denominator);
  const orderedPublishers = [...publisherMap.values()].sort(
    (left, right) =>
      right.count - left.count || left.name.localeCompare(right.name),
  );
  const top = orderedPublishers[0] ?? null;
  const topThreeCount = orderedPublishers
    .slice(0, 3)
    .reduce((sum, publisher) => sum + publisher.count, 0);
  let publishersNeededFor50: number | null = null;
  if (denominator > 0 && orderedPublishers.length > 0) {
    let cumulative = 0;
    publishersNeededFor50 = 0;
    for (const publisher of orderedPublishers) {
      publishersNeededFor50 += 1;
      cumulative += publisher.count;
      if (cumulative / denominator >= 0.5) break;
    }
  }

  const window: CoverageShareWindow | null = parsed.window
    ? { start: parsed.window.start, end: parsed.window.end }
    : included.length > 0
      ? {
          start: new Date(
            Math.min(...included.map((item) => item.publishedAt.getTime())),
          ),
          end: new Date(
            Math.max(...included.map((item) => item.publishedAt.getTime())),
          ),
        }
      : null;

  const stories: StoryCoverageDisparity[] = [...storyMap.values()]
    .map((story) => {
      const publishers = sortedShares(
        story.publishers.values(),
        story.observationCount,
      );
      let publishersElsewhereCount = 0;
      const absent: Array<{ publisherKey: string; publisherName: string }> = [];
      for (const publisher of orderedPublishers) {
        const inStory = story.publishers.get(publisher.key)?.count ?? 0;
        if (publisher.count <= inStory) continue;
        publishersElsewhereCount += 1;
        if (inStory === 0) {
          absent.push({
            publisherKey: publisher.key,
            publisherName: publisher.name,
          });
        }
      }
      absent.sort(
        (left, right) =>
          (publisherMap.get(right.publisherKey)?.count ?? 0) -
            (publisherMap.get(left.publisherKey)?.count ?? 0) ||
          left.publisherName.localeCompare(right.publisherName),
      );
      return {
        storyId: story.storyId,
        storyTitle: story.storyTitle,
        observationCount: story.observationCount,
        publisherCount: story.publishers.size,
        publishers,
        publishersElsewhereCount,
        absentPublishersElsewhere: absent,
        observedDisparity: absent.length > 0,
        disparityLabel: "Observed sample disparity",
        disparityNote: gapDisclaimer,
      };
    })
    .sort(
      (left, right) =>
        right.absentPublishersElsewhere.length -
          left.absentPublishersElsewhere.length ||
        left.storyId.localeCompare(right.storyId),
    );

  return {
    sampleLabel,
    denominator,
    window,
    uniquePublishers: publisherMap.size,
    publisherCounts,
    unknownPublisher: {
      observations: unknownObservations,
      share: denominator > 0 ? unknownObservations / denominator : null,
    },
    concentration: {
      topPublisher:
        top === null
          ? null
          : (publisherCounts.find(
              (publisher) => publisher.publisherKey === top.key,
            ) ?? null),
      topPublisherShare:
        top && denominator > 0 ? top.count / denominator : null,
      top3Share: denominator > 0 ? topThreeCount / denominator : null,
      publishersNeededFor50,
    },
    stories,
    unassignedObservations,
    excluded: { duplicateObservations, outsideWindow },
    disclosure: {
      denominator:
        denominator > 0
          ? `Shares describe the observed sample of ${denominator} unique article observation(s) from ${publisherMap.size} unique publisher(s) in the stated time window. They are not audience reach, influence, or total media attention. Unclassified publisher observations are reported separately and remain inside the denominator.`
          : "The observed sample contains no article observations in the stated time window. No shares are reported; absence of observations is not proof that no coverage exists.",
      gaps: gapDisclaimer,
    },
  };
}
