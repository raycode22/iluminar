import { z } from "zod";

export const coverageCategorySchema = z.enum([
  "grassroots_watchdog",
  "institutional_corporate",
  "establishment_factional",
  "unclassified",
]);

export type CoverageCategory = z.infer<typeof coverageCategorySchema>;

export type CoverageItem = {
  category: CoverageCategory;
};

export function calculateObservedCoverage(items: CoverageItem[]) {
  const counts: Record<CoverageCategory, number> = {
    grassroots_watchdog: 0,
    institutional_corporate: 0,
    establishment_factional: 0,
    unclassified: 0,
  };

  for (const item of items) {
    counts[item.category] += 1;
  }

  const denominator = items.length;
  if (denominator === 0) {
    return {
      denominator,
      counts,
      percentages: null,
      lowSample: null,
    };
  }

  return {
    denominator,
    counts,
    percentages: {
      grassroots_watchdog: (counts.grassroots_watchdog / denominator) * 100,
      institutional_corporate:
        (counts.institutional_corporate / denominator) * 100,
      establishment_factional:
        (counts.establishment_factional / denominator) * 100,
      unclassified: (counts.unclassified / denominator) * 100,
    },
    lowSample: null,
  };
}
