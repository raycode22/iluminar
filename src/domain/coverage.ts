import { z } from "zod";
import {
  coverageBucketSchema,
  editorialOrientationCategorySchema,
  orientationBucketMap,
  orientationStateSchema,
  type CoverageBucket,
  type EditorialOrientationCategory,
} from "@/domain/media-intelligence";
import {
  contentRoleSchema,
  isIndependentNewsroomCoverage,
  sourceRoleAssignmentSchema,
} from "@/modules/sources/taxonomy";

export const coverageRecordSchema = z
  .object({
    articleId: z.string().min(1),
    storyId: z.string().min(1),
    sourceId: z.string().min(1),
    publisherId: z.string().min(1),
    sourceRoles: sourceRoleAssignmentSchema.array().min(1),
    contentRole: contentRoleSchema,
    orientationState: orientationStateSchema,
    orientationCategory: editorialOrientationCategorySchema.nullable(),
    publishedAt: z.string().datetime(),
    eligible: z.boolean().default(true),
    exclusionReason: z.string().trim().min(1).optional(),
  })
  .superRefine((item, context) => {
    if (
      (item.orientationState === "category_assigned") !==
      (item.orientationCategory !== null)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "Only category-assigned records may carry an editorial orientation category",
        path: ["orientationCategory"],
      });
    }
    if (!item.eligible && !item.exclusionReason) {
      context.addIssue({
        code: "custom",
        message: "Excluded items must disclose an exclusion reason",
        path: ["exclusionReason"],
      });
    }
  });

const timeWindowSchema = z
  .object({
    start: z.string().datetime(),
    end: z.string().datetime(),
  })
  .refine(({ start, end }) => new Date(end) > new Date(start), {
    message: "Window end must be later than window start",
    path: ["end"],
  });

const sufficiencyPolicySchema = z.object({
  methodologyVersion: z.string().trim().min(1),
  minimumItems: z.number().int().positive(),
  minimumPublishers: z.number().int().positive(),
  minimumClassificationCoverage: z.number().min(0).max(1),
});

export const coverageCalculationInputSchema = z.object({
  storyId: z.string().min(1),
  methodologyVersion: z.string().trim().min(1),
  items: z.array(coverageRecordSchema),
  window: timeWindowSchema,
  sufficiencyPolicy: sufficiencyPolicySchema.optional(),
});

export type CoverageCalculationInput = z.infer<
  typeof coverageCalculationInputSchema
>;
export type CoverageRecord = z.infer<typeof coverageRecordSchema>;

const bucketNames = coverageBucketSchema.options;
const categoryNames = editorialOrientationCategorySchema.options;

function emptyCounts<T extends string>(keys: readonly T[]): Record<T, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<T, number>;
}

export function calculateObservedCoverage(input: CoverageCalculationInput) {
  const parsed = coverageCalculationInputSchema.parse(input);
  const windowStart = new Date(parsed.window.start).getTime();
  const windowEnd = new Date(parsed.window.end).getTime();
  const seenArticleIds = new Set<string>();
  const included: CoverageRecord[] = [];
  const exclusions = new Map<string, number>();

  const exclude = (reason: string) => {
    exclusions.set(reason, (exclusions.get(reason) ?? 0) + 1);
  };

  for (const item of parsed.items) {
    if (item.storyId !== parsed.storyId) continue;
    const publishedAt = new Date(item.publishedAt).getTime();
    if (publishedAt < windowStart || publishedAt > windowEnd) {
      exclude("outside_time_window");
      continue;
    }
    if (!item.eligible) {
      exclude(item.exclusionReason ?? "ineligible");
      continue;
    }
    if (
      !isIndependentNewsroomCoverage({
        sourceRoles: item.sourceRoles,
        contentRole: item.contentRole,
      })
    ) {
      exclude("not_independent_newsroom_coverage");
      continue;
    }
    if (seenArticleIds.has(item.articleId)) {
      exclude("duplicate_record");
      continue;
    }
    seenArticleIds.add(item.articleId);
    included.push(item);
  }

  const bucketCounts = emptyCounts(bucketNames);
  const categoryCounts = emptyCounts(categoryNames);
  const stateCounts: Record<z.infer<typeof orientationStateSchema>, number> = {
    category_assigned: 0,
    unclassified: 0,
    insufficient_evidence: 0,
    under_review: 0,
  };
  const sourceMap = new Map<
    string,
    {
      sourceId: string;
      publisherId: string;
      articleCount: number;
      categories: Set<EditorialOrientationCategory>;
      buckets: Set<CoverageBucket>;
      orientationStates: Set<CoverageRecord["orientationState"]>;
    }
  >();

  for (const item of included) {
    stateCounts[item.orientationState] += 1;

    let bucket: CoverageBucket | null = null;
    if (item.orientationState === "category_assigned") {
      const category = item.orientationCategory;
      if (category === null) continue;
      categoryCounts[category] += 1;
      bucket = orientationBucketMap[category];
      if (bucket) bucketCounts[bucket] += 1;
    }

    const currentSource = sourceMap.get(item.sourceId);
    if (currentSource) {
      currentSource.articleCount += 1;
      if (item.orientationCategory) {
        currentSource.categories.add(item.orientationCategory);
      }
      if (bucket) currentSource.buckets.add(bucket);
      currentSource.orientationStates.add(item.orientationState);
    } else {
      sourceMap.set(item.sourceId, {
        sourceId: item.sourceId,
        publisherId: item.publisherId,
        articleCount: 1,
        categories: new Set(
          item.orientationCategory ? [item.orientationCategory] : [],
        ),
        buckets: new Set(bucket ? [bucket] : []),
        orientationStates: new Set([item.orientationState]),
      });
    }
  }

  const denominator = included.length;
  const policy = parsed.sufficiencyPolicy;
  const uniquePublisherCount = new Set(included.map((item) => item.publisherId))
    .size;
  const uniqueSourceCount = sourceMap.size;
  const classifiedCount = stateCounts.category_assigned;
  const classificationCoverage =
    denominator === 0 ? 0 : classifiedCount / denominator;
  const sufficient =
    policy !== undefined &&
    denominator >= policy.minimumItems &&
    uniquePublisherCount >= policy.minimumPublishers &&
    classificationCoverage >= policy.minimumClassificationCoverage;

  const percentages =
    sufficient && denominator > 0
      ? {
          grassroots_watchdog:
            (bucketCounts.grassroots_watchdog / denominator) * 100,
          institutional_corporate:
            (bucketCounts.institutional_corporate / denominator) * 100,
          establishment_factional:
            (bucketCounts.establishment_factional / denominator) * 100,
          mixedIssueDependent:
            (categoryCounts.mixed_issue_dependent / denominator) * 100,
          unclassified: (stateCounts.unclassified / denominator) * 100,
          insufficientEvidence:
            (stateCounts.insufficient_evidence / denominator) * 100,
          underReview: (stateCounts.under_review / denominator) * 100,
        }
      : null;

  return {
    storyId: parsed.storyId,
    window: parsed.window,
    methodologyVersion: parsed.methodologyVersion,
    sufficiencyPolicyVersion:
      parsed.sufficiencyPolicy?.methodologyVersion ?? null,
    denominator,
    numeratorByBucket: { ...bucketCounts },
    bucketCounts,
    categoryCounts,
    stateCounts,
    uniquePublisherCount,
    uniqueSourceCount,
    classifiedCount,
    classificationCoverage,
    percentages,
    sufficiency:
      policy === undefined
        ? "not_configured"
        : sufficient
          ? "sufficient"
          : "insufficient",
    exclusions: [...exclusions.entries()].map(([reason, count]) => ({
      reason,
      count,
    })),
    sourceBreakdown: [...sourceMap.values()]
      .map((source) => ({
        ...source,
        categories: [...source.categories],
        buckets: [...source.buckets],
        orientationStates: [...source.orientationStates],
      }))
      .sort((left, right) => right.articleCount - left.articleCount),
  };
}

const coverageGapPolicySchema = z
  .object({
    gapType: z.enum(["establishment", "mainstream", "cross_spectrum"]),
    methodologyVersion: z.string().trim().min(1),
    window: timeWindowSchema,
    referenceSourceIds: z.array(z.string().min(1)).min(1),
    comparisonSourceIds: z.array(z.string().min(1)).min(1),
    baseline: z.object({
      referenceArticleCount: z.number().int().positive(),
      comparisonArticleCount: z.number().int().positive(),
      description: z.string().trim().min(1),
      sourceReferences: z.array(z.string().min(1)).min(1),
    }),
    thresholdPolicy: z.object({
      minimumObservedReferenceArticles: z.number().int().positive(),
      maximumObservedToBaselineRatio: z.number().positive(),
    }),
    sourceSetComplete: z.boolean(),
  })
  .superRefine((policy, context) => {
    const allSourceIds = [
      ...policy.referenceSourceIds,
      ...policy.comparisonSourceIds,
    ];
    if (new Set(allSourceIds).size !== allSourceIds.length) {
      context.addIssue({
        code: "custom",
        message: "Comparison source sets must not overlap",
        path: ["comparisonSourceIds"],
      });
    }
  });

export type CoverageGapPolicy = z.infer<typeof coverageGapPolicySchema>;

export function evaluateCoverageGap(input: {
  storyId: string;
  items: CoverageRecord[];
  policy?: CoverageGapPolicy;
}) {
  if (!input.policy) {
    return {
      status: "not_configured" as const,
      storyId: input.storyId,
      gapType: null,
      reason:
        "No reviewed baseline, monitored source sets, threshold, or methodology version is configured.",
    };
  }

  const policy = coverageGapPolicySchema.parse(input.policy);
  const seenArticleIds = new Set<string>();
  let excludedNonIndependentCount = 0;
  const records = input.items
    .map((item) => coverageRecordSchema.parse(item))
    .filter((item) => item.storyId === input.storyId && item.eligible)
    .filter((item) => {
      const timestamp = new Date(item.publishedAt).getTime();
      return (
        timestamp >= new Date(policy.window.start).getTime() &&
        timestamp <= new Date(policy.window.end).getTime()
      );
    })
    .filter((item) => {
      const independent = isIndependentNewsroomCoverage({
        sourceRoles: item.sourceRoles,
        contentRole: item.contentRole,
      });
      if (!independent) excludedNonIndependentCount += 1;
      return independent;
    })
    .filter((item) => {
      if (seenArticleIds.has(item.articleId)) return false;
      seenArticleIds.add(item.articleId);
      return true;
    });

  const referenceSourceIds = new Set(policy.referenceSourceIds);
  const comparisonSourceIds = new Set(policy.comparisonSourceIds);
  const observedReferenceCount = records.filter((item) =>
    referenceSourceIds.has(item.sourceId),
  ).length;
  const observedComparisonCount = records.filter((item) =>
    comparisonSourceIds.has(item.sourceId),
  ).length;

  const baselineRatio =
    policy.baseline.comparisonArticleCount /
    policy.baseline.referenceArticleCount;
  const observedRatio =
    observedReferenceCount === 0
      ? null
      : observedComparisonCount / observedReferenceCount;

  if (
    observedReferenceCount <
      policy.thresholdPolicy.minimumObservedReferenceArticles ||
    observedRatio === null
  ) {
    return {
      status: "not_evaluable" as const,
      storyId: input.storyId,
      gapType: policy.gapType,
      methodologyVersion: policy.methodologyVersion,
      window: policy.window,
      observedReferenceCount,
      observedComparisonCount,
      excludedNonIndependentCount,
      baselineRatio,
      observedRatio,
      reason:
        "Observed reference coverage does not meet the configured minimum evidence requirement.",
    };
  }

  const ratioToBaseline = observedRatio / baselineRatio;
  const candidate =
    ratioToBaseline <= policy.thresholdPolicy.maximumObservedToBaselineRatio;

  return {
    status: !candidate
      ? ("no_gap_observed" as const)
      : policy.sourceSetComplete
        ? ("candidate" as const)
        : ("provisional_candidate" as const),
    storyId: input.storyId,
    gapType: policy.gapType,
    methodologyVersion: policy.methodologyVersion,
    window: policy.window,
    observedReferenceCount,
    observedComparisonCount,
    excludedNonIndependentCount,
    baselineRatio,
    observedRatio,
    ratioToBaseline,
    baseline: policy.baseline,
    thresholdPolicy: policy.thresholdPolicy,
    sourceSetComplete: policy.sourceSetComplete,
    caveat:
      "A candidate describes only this monitored sample and is not evidence of suppression, coordination, or intent.",
  };
}
