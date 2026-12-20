import { RealArticles } from "@/components/real-articles";
import { PageIntro } from "@/components/analysis-components";
import { listReaderCategoryFacets } from "@/modules/reader/queries";
import { displayCategory } from "@/lib/presentation";

export const dynamic = "force-dynamic";

async function loadCategories() {
  try {
    return (await listReaderCategoryFacets()).map((entry) => entry.category);
  } catch {
    return [];
  }
}

export default async function ArticlesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string }>;
}) {
  const params = await searchParams;
  const category =
    typeof params.category === "string" ? params.category.slice(0, 200) : "";
  const search = typeof params.q === "string" ? params.q.slice(0, 200) : "";
  const categories = await loadCategories();

  return (
    <div className="reader-page">
      <PageIntro
        eyebrow="Archive"
        title={category ? displayCategory(category) : "Latest articles"}
        description={
          category
            ? "Stored article metadata and permitted excerpts in this feed category. The label is shown as the source supplied it."
            : "Stored article metadata and permitted short excerpts from authorized publisher feeds and providers. Each record keeps its original link, attribution, retrieval time, and story association."
        }
      />
      <RealArticles
        initialSearch={search}
        initialCategory={category}
        categories={categories}
      />
    </div>
  );
}
