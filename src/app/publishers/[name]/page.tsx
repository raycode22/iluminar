import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublisherDiversity } from "@/modules/articles/queries";
import { getPublisherOrientationView } from "@/modules/orientation/assessment";
import {
  getPublisherResearchView,
  type PublisherResearchView,
} from "@/modules/research/evidence-research";
import {
  listReaderArticles,
  listReaderPublisherFacets,
} from "@/modules/reader/queries";
import { normalizePublisherName } from "@/modules/sources/identity";
import { editorialOrientationLabels } from "@/domain/media-intelligence";
import {
  ArticleCard,
  DataDisclosure,
  EmptyState,
  PublisherMark,
  SectionHeading,
} from "@/components/reader";
import { DistributionChart, MeterBar } from "@/components/reader-charts";
import { displayCategory, formatManilaDate } from "@/lib/presentation";
import { PublisherPracticeSection } from "./practice-section";
import { PublisherResearchSection } from "./publisher-research";

export const dynamic = "force-dynamic";

function decodeSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

type IdentityState = "registered" | "attribution_only" | "unavailable";

const identityLabels: Record<IdentityState, string> = {
  registered: "Registered source identity",
  attribution_only: "Attribution only",
  unavailable: "Identity status unavailable",
};

function countValues(values: (string | null)[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

type OrientationRow = {
  id: string;
  categoryLabel: string;
  state: string | null;
  scope: string | null;
  issueContext: string | null;
  periodStart: string | Date | null;
  periodEnd: string | Date | null;
  confidence: number | null;
  reviewStatus: string | null;
};

type PublisherOrientation = {
  state: string;
  findings: OrientationRow[];
  beingExamined: OrientationRow[];
  separation: string | null;
};

function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readDate(value: unknown): string | Date | null {
  return typeof value === "string" || value instanceof Date ? value : null;
}

function orientationCategoryLabel(value: string | null): string {
  if (!value) return "No category";
  if (Object.hasOwn(editorialOrientationLabels, value)) {
    return editorialOrientationLabels[
      value as keyof typeof editorialOrientationLabels
    ];
  }
  return value.replaceAll("_", " ");
}

function plainOrientationState(value: string | null) {
  const labels: Record<string, string> = {
    category_assigned: "Category assigned",
    unclassified: "Unclassified",
    insufficient_evidence: "Insufficient evidence",
    under_review: "Under review",
  };
  return value ? (labels[value] ?? value.replaceAll("_", " ")) : null;
}

function normalizeOrientationRow(value: unknown): OrientationRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = readText(row.id);
  if (!id) return null;
  const category = readText(row.category) ?? readText(row.umbrella);
  return {
    id,
    categoryLabel:
      readText(row.categoryLabel) ?? orientationCategoryLabel(category),
    state: readText(row.state),
    scope: readText(row.scope),
    issueContext: readText(row.issueContext) ?? readText(row.limitations),
    periodStart: readDate(row.periodStart),
    periodEnd: readDate(row.periodEnd),
    confidence: readNumber(row.confidence),
    reviewStatus: readText(row.reviewStatus),
  };
}

function normalizeOrientationRows(value: unknown): OrientationRow[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(normalizeOrientationRow)
    .filter((row): row is OrientationRow => row !== null);
}

/**
 * Reads the view defensively: the orientation module is being reworked in
 * parallel, and drafts must never be presented as findings.
 */
function normalizeOrientationView(value: unknown): PublisherOrientation {
  const record =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const findings = normalizeOrientationRows(record.findings).filter(
    (row) =>
      row.reviewStatus !== "draft" && row.reviewStatus !== "under_review",
  );
  const candidateUnderReview = [
    ...normalizeOrientationRows(record.underReview).map((row) => ({
      row,
      explicit: true,
    })),
    ...normalizeOrientationRows(record.under_review).map((row) => ({
      row,
      explicit: true,
    })),
    ...normalizeOrientationRows(record.drafts).map((row) => ({
      row,
      explicit: false,
    })),
    ...normalizeOrientationRows(record.disputed).map((row) => ({
      row,
      explicit: false,
    })),
  ];
  const seen = new Set<string>();
  const beingExamined = candidateUnderReview
    .filter(({ row, explicit }) => {
      if (explicit) return row.reviewStatus !== "reviewed";
      return row.reviewStatus === "under_review";
    })
    .map(({ row }) => row)
    .filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    });
  return {
    state: readText(record.state) ?? "none",
    findings,
    beingExamined,
    separation: readText(record.separation),
  };
}

export default async function PublisherProfilePage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const normalizedName = normalizePublisherName(decodeSegment(name));

  let facets: Awaited<ReturnType<typeof listReaderPublisherFacets>>;
  try {
    facets = await listReaderPublisherFacets(100);
  } catch {
    return (
      <div className="reader-page">
        <h1>Publisher profile</h1>
        <EmptyState title="Publisher data is temporarily unavailable">
          The stored article records could not be read. No identity or count is
          estimated or substituted.
        </EmptyState>
      </div>
    );
  }

  const publisher = facets.find(
    (facet) => normalizePublisherName(facet.name) === normalizedName,
  );
  if (!publisher) notFound();

  const totalArticles = facets.reduce(
    (sum, facet) => sum + facet.articleCount,
    0,
  );
  const largestCount = facets[0]?.articleCount ?? 0;
  const share =
    largestCount > 0 ? (publisher.articleCount / largestCount) * 100 : 0;
  const sampleShare =
    totalArticles > 0 ? (publisher.articleCount / totalArticles) * 100 : 0;

  let identity: IdentityState = "unavailable";
  let publisherEntityId: string | null = null;
  try {
    const diversity = await getPublisherDiversity();
    const registered = diversity.publishers.find(
      (entry) => normalizePublisherName(entry.name) === normalizedName,
    );
    publisherEntityId = registered?.entityId ?? null;
    const isAttributed = diversity.attributedPublisherNames.some(
      (entry) => normalizePublisherName(entry.name) === normalizedName,
    );
    identity = registered
      ? "registered"
      : isAttributed
        ? "attribution_only"
        : "unavailable";
  } catch {
    identity = "unavailable";
  }

  let orientation: PublisherOrientation | null = null;
  if (publisherEntityId) {
    try {
      orientation = normalizeOrientationView(
        await getPublisherOrientationView(publisherEntityId),
      );
    } catch {
      orientation = null;
    }
  }

  let researchView: PublisherResearchView | null = null;
  if (publisherEntityId) {
    try {
      researchView = await getPublisherResearchView(publisherEntityId);
    } catch {
      researchView = null;
    }
  }

  let articles: Awaited<ReturnType<typeof listReaderArticles>> | null = null;
  try {
    articles = await listReaderArticles({
      search: publisher.name,
      pageSize: 12,
    });
  } catch {
    articles = null;
  }
  const publisherArticles =
    articles?.rows.filter(
      (row) => normalizePublisherName(row.publisherName) === normalizedName,
    ) ?? [];
  const categories = countValues(publisherArticles.map((row) => row.category));
  const languages = countValues(publisherArticles.map((row) => row.language));

  return (
    <div className="reader-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">News</Link>
        <span aria-hidden="true">/</span>
        <Link href="/publishers">Publishers</Link>
        <span aria-hidden="true">/</span>
        <span>Profile</span>
      </nav>

      <header className="page-intro">
        <p className="eyebrow">Publisher profile</p>
        <h1>{publisher.name}</h1>
        <p>
          Articles attributed to this publisher name in the collected sample.
          Attribution is a delivery-layer observation, not a verified legal
          identity.
        </p>
      </header>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-5"
        aria-labelledby="publisher-summary-heading"
      >
        <div className="flex flex-wrap items-center gap-3">
          <PublisherMark name={publisher.name} />
          <h2 id="publisher-summary-heading" className="text-lg font-bold">
            {publisher.name}
          </h2>
          <span className="signal-chip">{identityLabels[identity]}</span>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="opacity-70">Stored articles</dt>
            <dd className="font-semibold">{publisher.articleCount}</dd>
          </div>
          <div>
            <dt className="opacity-70">Domain</dt>
            <dd className="font-semibold break-all">
              {publisher.domain ?? "Not supplied"}
            </dd>
          </div>
          <div>
            <dt className="opacity-70">Share of sample</dt>
            <dd className="font-semibold">
              {totalArticles > 0 ? `${Math.round(sampleShare)}%` : "No sample"}
            </dd>
          </div>
          <div>
            <dt className="opacity-70">Identity basis</dt>
            <dd className="font-semibold">
              {identity === "registered"
                ? "Name matches a registered source entity"
                : identity === "attribution_only"
                  ? "Provider name, no registered entity match"
                  : "Not determined"}
            </dd>
          </div>
        </dl>
        <MeterBar share={Math.max(share, 4)} />
        <p className="text-xs opacity-70">
          Bar length is proportional to the largest publisher count in the
          sample. It does not measure reach or influence.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link
            className="quiet-link"
            href={`/search?q=${encodeURIComponent(publisher.name)}`}
          >
            Search stored records
          </Link>
          <Link className="quiet-link" href="/articles">
            Article registry
          </Link>
          <Link className="quiet-link" href="/landscape">
            Media landscape
          </Link>
          {publisherEntityId ? (
            <Link
              className="quiet-link"
              href={`/admin/research?subjectEntityId=${encodeURIComponent(publisherEntityId)}`}
            >
              Research findings
            </Link>
          ) : null}
        </div>
      </section>

      {orientation ? (
        <section
          className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-5"
          aria-labelledby="publisher-orientation-heading"
        >
          <h2
            id="publisher-orientation-heading"
            className="text-base font-bold"
          >
            Publisher orientation
          </h2>
          <p className="m-0 text-xs opacity-70">
            Descriptive, time-bound, and never a credibility score. Orientation
            is separate from editorial practice, ownership, article framing, and
            claim evidence.
          </p>

          {orientation.findings.length === 0 ? (
            <p className="m-0 rounded-xl border border-base-300 p-3 text-sm">
              <strong>Not enough information yet.</strong>{" "}
              {orientation.state === "draft_only"
                ? "An assessment is being examined; it is not a finding."
                : orientation.state === "insufficient_evidence"
                  ? "Reviewed evidence does not support a category for the observed scope."
                  : "No reviewed orientation assessment covers this publisher."}
            </p>
          ) : (
            <ul className="grid list-none gap-2 p-0 md:grid-cols-2">
              {orientation.findings.map((finding) => (
                <li
                  key={finding.id}
                  className="grid gap-1 rounded-xl border border-base-300 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{finding.categoryLabel}</strong>
                    {plainOrientationState(finding.state) ? (
                      <span className="signal-chip">
                        {plainOrientationState(finding.state)}
                      </span>
                    ) : null}
                    <span className="signal-chip">Descriptive, time-bound</span>
                    {finding.confidence === null ? null : (
                      <span className="signal-chip">
                        Confidence {finding.confidence} of 100
                      </span>
                    )}
                  </div>
                  <p className="m-0 text-xs opacity-70">
                    {finding.scope ?? "Scope not recorded"} ·{" "}
                    {finding.periodStart || finding.periodEnd
                      ? `${formatManilaDate(finding.periodStart, "date")} – ${formatManilaDate(finding.periodEnd, "date")}`
                      : "No assessment period recorded"}
                  </p>
                  {finding.issueContext ? (
                    <p className="m-0 text-xs opacity-70">
                      Issue context: {finding.issueContext}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {orientation.beingExamined.length > 0 ? (
            <div className="grid gap-2 rounded-xl border border-dashed border-base-300 p-3">
              <strong className="text-sm">Being examined</strong>
              <ul className="grid list-none gap-1 p-0 text-sm">
                {orientation.beingExamined.map((row) => (
                  <li key={row.id}>
                    {row.categoryLabel === "No category"
                      ? "No category proposed"
                      : row.categoryLabel}{" "}
                    · {row.scope ?? "Scope not recorded"} ·{" "}
                    {row.periodStart || row.periodEnd
                      ? `${formatManilaDate(row.periodStart, "date")} – ${formatManilaDate(row.periodEnd, "date")}`
                      : "No assessment period recorded"}
                  </li>
                ))}
              </ul>
              <p className="m-0 text-xs opacity-70">
                These are proposals under review, not findings.
              </p>
            </div>
          ) : null}

          {orientation.separation ? (
            <p className="m-0 text-xs opacity-70">{orientation.separation}</p>
          ) : null}
        </section>
      ) : null}

      <PublisherPracticeSection subjectEntityId={publisherEntityId} />

      <PublisherResearchSection
        view={researchView}
        subjectLinked={publisherEntityId !== null}
      />

      {categories.length > 0 || languages.length > 0 ? (
        <section
          className="grid gap-2"
          aria-labelledby="publisher-observation-heading"
        >
          <h2
            id="publisher-observation-heading"
            className="text-base font-bold"
          >
            Observed in the latest records
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {categories.length > 0 ? (
              <DistributionChart
                caption="Categories"
                rows={categories.map(([category, articleCount]) => ({
                  key: category,
                  label: displayCategory(category),
                  value: articleCount,
                  shareLabel: `${articleCount} of ${publisherArticles.length} readable records`,
                }))}
              />
            ) : null}
            {languages.length > 0 ? (
              <DistributionChart
                caption="Languages"
                rows={languages.map(([language, articleCount]) => ({
                  key: language,
                  label: language,
                  value: articleCount,
                  shareLabel: `${articleCount} of ${publisherArticles.length} readable records`,
                }))}
              />
            ) : null}
          </div>
          <p className="text-xs opacity-70">
            Values are derived from up to 12 readable article records returned
            for this name; they are not a full language or topic inventory.
          </p>
        </section>
      ) : null}

      <section aria-labelledby="publisher-articles-heading">
        <SectionHeading
          id="publisher-articles-heading"
          eyebrow={
            articles
              ? `${articles.pagination.total} stored record${articles.pagination.total === 1 ? "" : "s"} matched the name search`
              : "Name search unavailable"
          }
          title="Latest articles"
        />
        {publisherArticles.length > 0 ? (
          <div className="news-grid">
            {publisherArticles.map((article) => (
              <ArticleCard key={article.id} article={article} />
            ))}
          </div>
        ) : (
          <EmptyState title="No readable articles for this publisher">
            {articles
              ? "The stored records returned for this name are not attributed to this exact publisher name, or none have been collected yet."
              : "The article records could not be read. Nothing is estimated or substituted."}
          </EmptyState>
        )}
      </section>

      <DataDisclosure>
        Provider-attributed names are not verified identities. A profile groups
        records by the display name the delivery layer supplied; it is not proof
        that one organization owns every record, and several names may describe
        one publisher. Identity basis compares normalized names against
        registered source entities that have collected articles.
      </DataDisclosure>
    </div>
  );
}
