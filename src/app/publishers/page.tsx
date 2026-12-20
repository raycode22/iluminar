import Link from "next/link";
import { listReaderPublisherFacets } from "@/modules/reader/queries";
import { PageIntro } from "@/components/analysis-components";
import {
  DataDisclosure,
  EmptyState,
  PublisherMark,
  SectionHeading,
} from "@/components/reader";

export const dynamic = "force-dynamic";

export default async function PublishersPage() {
  let facets: Awaited<ReturnType<typeof listReaderPublisherFacets>>;
  try {
    facets = await listReaderPublisherFacets(100);
  } catch {
    return (
      <div className="reader-page">
        <PageIntro
          eyebrow="Browse"
          title="Publishers"
          description="Publisher names represented in the collected sample."
        />
        <EmptyState title="The publisher index is temporarily unavailable">
          The stored article records could not be read. No publisher names or
          counts are estimated or substituted.
        </EmptyState>
      </div>
    );
  }

  const totalArticles = facets.reduce(
    (sum, publisher) => sum + publisher.articleCount,
    0,
  );
  const largestCount = facets[0]?.articleCount ?? 0;

  return (
    <div className="reader-page">
      <PageIntro
        eyebrow="Browse"
        title="Publishers"
        description="Publisher names attributed to stored articles, with the size of each presence in this sample. A name here is a provider-supplied attribution, not a verified legal identity."
      />

      {facets.length === 0 ? (
        <EmptyState title="No publishers in the collected sample yet">
          Names appear only after articles from an authorized publisher feed or
          provider are stored. Nothing is invented to fill this list.
        </EmptyState>
      ) : (
        <section aria-labelledby="publisher-index-heading">
          <SectionHeading
            id="publisher-index-heading"
            eyebrow={`${facets.length} publisher name${
              facets.length === 1 ? "" : "s"
            } · ${totalArticles} stored article${
              totalArticles === 1 ? "" : "s"
            }`}
            title="Publisher index"
          />
          <ul className="publisher-list">
            {facets.map((publisher) => {
              const share =
                largestCount > 0
                  ? (publisher.articleCount / largestCount) * 100
                  : 0;
              return (
                <li key={publisher.name}>
                  <div className="publisher-list-row">
                    <PublisherMark name={publisher.name} />
                    <Link
                      className="publisher-list-name"
                      href={`/publishers/${encodeURIComponent(publisher.name)}`}
                    >
                      {publisher.name}
                    </Link>
                    <strong>
                      {publisher.articleCount} article
                      {publisher.articleCount === 1 ? "" : "s"}
                    </strong>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs opacity-70">
                    <span>
                      {publisher.domain ?? "Domain not supplied by provider"}
                    </span>
                    <span className="flex items-center gap-3">
                      <Link
                        className="quiet-link"
                        href={`/search?q=${encodeURIComponent(publisher.name)}`}
                      >
                        Search
                      </Link>
                      <span>
                        {totalArticles > 0
                          ? `${Math.round(
                              (publisher.articleCount / totalArticles) * 100,
                            )}% of stored articles`
                          : "No stored articles"}
                      </span>
                    </span>
                  </div>
                  <span className="publisher-bar" aria-hidden="true">
                    <i style={{ width: `${Math.max(share, 4)}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="method-note">
            Bars are proportional to the largest publisher count in this list.
            Percentages describe stored records only, not Philippine media
            coverage.
          </p>
        </section>
      )}

      <DataDisclosure>
        Provider-attributed names are not verified identities. A provider or
        feed may supply a display name that differs from a publisher&apos;s
        legal name, and several names may describe one organization. Counts are
        persisted records at collection time, not an estimate of reach,
        audience, or national coverage.
      </DataDisclosure>
    </div>
  );
}
