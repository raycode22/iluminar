import Link from "next/link";
import { listReaderCategoryFacets } from "@/modules/reader/queries";
import { PageIntro } from "@/components/analysis-components";
import { DataDisclosure, EmptyState } from "@/components/reader";
import { MeterBar } from "@/components/reader-charts";
import {
  categoryHref,
  displayCategory,
  isGenericSection,
} from "@/lib/presentation";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  let facets: Awaited<ReturnType<typeof listReaderCategoryFacets>>;
  try {
    facets = await listReaderCategoryFacets();
  } catch {
    return (
      <div className="reader-page">
        <PageIntro
          eyebrow="Browse"
          title="Categories"
          description="Feed-supplied categories across the collected sample."
        />
        <EmptyState title="Categories are temporarily unavailable">
          The article records could not be read. Nothing is being estimated.
        </EmptyState>
      </div>
    );
  }

  const totalCategorized = facets.reduce(
    (sum, facet) => sum + facet.articleCount,
    0,
  );
  const largestCategory = facets[0]?.articleCount ?? 0;

  return (
    <div className="reader-page">
      <PageIntro
        eyebrow="Browse"
        title="Categories"
        description="Categories exactly as supplied by each publisher feed or API provider. Iluminar does not silently relabel them, and a category is not an editorial assessment."
      />
      {facets.length === 0 ? (
        <EmptyState title="No categorized articles yet">
          Categories appear when collected records carry a publisher-supplied
          label.
        </EmptyState>
      ) : (
        <div className="category-grid">
          {facets.map((facet) => (
            <Link
              className="category-card"
              href={categoryHref(facet.category)}
              key={facet.category}
            >
              <strong>{displayCategory(facet.category)}</strong>
              <span>
                {facet.articleCount} article
                {facet.articleCount === 1 ? "" : "s"}
              </span>
              {isGenericSection(facet.category) ? (
                <em>Provider bucket label</em>
              ) : null}
              <MeterBar
                share={
                  largestCategory > 0
                    ? (facet.articleCount / largestCategory) * 100
                    : 0
                }
              />
              <span className="distribution-share">
                {totalCategorized > 0
                  ? `${Math.round(
                      (facet.articleCount / totalCategorized) * 100,
                    )}% of categorized records`
                  : "No categorized records"}
              </span>
            </Link>
          ))}
        </div>
      )}
      <DataDisclosure>
        Labels are shown verbatim apart from capitalization. Some are topic
        names, some are site sections, and some are provider buckets such as
        “Top”. Bars scale to the largest category count in this list. Counts
        describe stored records only.
      </DataDisclosure>
    </div>
  );
}
