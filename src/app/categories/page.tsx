import Link from "next/link";
import { listReaderCategoryFacets } from "@/modules/reader/queries";
import { PageIntro } from "@/components/analysis-components";
import { DataDisclosure, EmptyState } from "@/components/reader";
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
            </Link>
          ))}
        </div>
      )}
      <DataDisclosure>
        Labels are shown verbatim apart from capitalization. Some are topic
        names, some are site sections, and some are provider buckets such as
        “Top”. Counts describe stored records only.
      </DataDisclosure>
    </div>
  );
}
