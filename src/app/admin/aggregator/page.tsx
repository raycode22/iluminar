import { readFile } from "node:fs/promises";
import path from "node:path";
import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import {
  aggregatorCatalogPath,
  parseAggregatorCatalog,
  tier1Label,
  tier2Label,
  type AggregatorCatalog,
  type AggregatorCatalogRejectionCode,
} from "@/modules/sources/aggregator-catalog";
import {
  GoogleNewsQueryError,
  buildBatchFreshnessFeedUrl,
  buildFreshnessFeedUrl,
  buildTopicTrustedSourcesFeedUrl,
} from "@/modules/sources/google-news-rss";
import { AggregatorTable } from "./aggregator-table";
import {
  buildTableRows,
  categoryOptions,
  readDisplayOnlyFields,
  tierOptions,
  type AggregatorDisplayFields,
} from "./aggregator-view";

export const dynamic = "force-dynamic";

function SummaryTile({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <div className="grid content-start gap-1 rounded-2xl border border-base-300 bg-base-100 p-4">
      <span className="text-xs font-bold tracking-wide uppercase opacity-70">
        {label}
      </span>
      <strong className="text-xl">{value}</strong>
      <span className="text-xs leading-snug opacity-70">{detail}</span>
    </div>
  );
}

type CatalogLoad =
  | {
      status: "ok";
      sourcePath: string;
      catalog: AggregatorCatalog;
      display: Map<number, AggregatorDisplayFields>;
    }
  | { status: "unavailable"; sourcePath: string; reason: string };

async function loadCatalog(): Promise<CatalogLoad> {
  const sourcePath = aggregatorCatalogPath;
  // The literal keeps Turbopack's file tracing static; the guard below keeps it
  // consistent with the module's single source of truth for the path.
  const catalogFile = "data/Philippine_News_Sources_Aggregator_Ready_2026.csv";
  try {
    if (catalogFile !== sourcePath) {
      throw new Error("Catalog path constant does not match the traced file");
    }
    const csv = await readFile(path.join(process.cwd(), catalogFile), "utf8");
    const catalog = parseAggregatorCatalog(csv);
    let display = new Map<number, AggregatorDisplayFields>();
    try {
      display = readDisplayOnlyFields(csv);
    } catch {
      // Display-only enrichment is optional; the catalog above is complete.
    }
    return { status: "ok", sourcePath, catalog, display };
  } catch (error) {
    return {
      status: "unavailable",
      sourcePath,
      reason:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : "Unknown error reading or parsing the catalog file.",
    };
  }
}

type GoogleNewsPreview =
  | { status: "ok"; url: string }
  | { status: "error"; code: string; message: string };

function preview(build: () => string): GoogleNewsPreview {
  try {
    return { status: "ok", url: build() };
  } catch (error) {
    if (error instanceof GoogleNewsQueryError) {
      return { status: "error", code: error.code, message: error.message };
    }
    return {
      status: "error",
      code: "unknown_error",
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

function GoogleNewsPreviewBlock({
  label,
  description,
  result,
}: {
  label: string;
  description: string;
  result: GoogleNewsPreview;
}) {
  return (
    <div className="grid gap-1">
      <strong className="text-sm">{label}</strong>
      <span className="text-xs opacity-70">{description}</span>
      {result.status === "ok" ? (
        <pre className="m-0 overflow-x-auto rounded-lg border border-base-300 bg-base-200 p-3 text-xs">
          <code>{result.url}</code>
        </pre>
      ) : (
        <div className="alert alert-error" role="alert">
          <strong className="text-sm">{result.code}</strong>
          <p className="m-0 text-sm">{result.message}</p>
        </div>
      )}
    </div>
  );
}

const rejectionLabels: Record<AggregatorCatalogRejectionCode, string> = {
  tier3_excluded: "Tier 3 excluded",
  security_hard_block: "Hard-blocked host",
  invalid_row: "Invalid row",
  invalid_url: "Invalid URL",
};

export default async function AggregatorCatalogPage() {
  const loaded = await loadCatalog();
  const catalog = loaded.status === "ok" ? loaded.catalog : null;
  const display =
    loaded.status === "ok"
      ? loaded.display
      : new Map<number, AggregatorDisplayFields>();
  const loadError = loaded.status === "unavailable" ? loaded.reason : null;

  const googleNewsPreviews = [
    {
      label: "Single domain",
      description:
        "Freshness query for one publisher domain, wrapped by buildGoogleNewsRssUrl.",
      result: preview(() => buildFreshnessFeedUrl("rappler.com")),
    },
    {
      label: "Batched domains (maximum 5)",
      description:
        "One query for five publisher domains; a sixth domain is refused by the builder.",
      result: preview(() =>
        buildBatchFreshnessFeedUrl([
          "rappler.com",
          "inquirer.net",
          "philstar.com",
          "gmanetwork.com",
          "abs-cbn.com",
        ]),
      ),
    },
    {
      label: "Topic plus trusted sources",
      description:
        "Two topics combined with two trusted domains over a 48-hour window.",
      result: preview(() =>
        buildTopicTrustedSourcesFeedUrl(
          ["earthquake", "typhoon"],
          ["phivolcs.dost.gov.ph", "rappler.com"],
        ),
      ),
    },
    {
      label: "Invalid input",
      description:
        "A full URL is not a bare domain, so the builder returns a typed error instead of a feed URL.",
      result: preview(() => buildFreshnessFeedUrl("https://rappler.com/news")),
    },
  ];

  return (
    <div className="grid min-w-0 gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Aggregator source catalog"
        description="Tiering, ingestion routing, feed status, and security flags for the supplied Philippine source catalog. A listed feed is not a collection authorization."
      />

      <section
        className="alert alert-warning"
        role="note"
        aria-label="Collection permission notice"
      >
        <strong>Availability is not permission</strong>
        <p>
          Feed availability is not collection permission. The pipeline only
          persists articles for endpoints with an authorized collection-policy
          decision, regardless of whether a native feed or a Google News bridge
          responds.
        </p>
      </section>

      <p className="methodology-note m-0">
        Parsed by <code>src/modules/sources/aggregator-catalog.ts</code> from{" "}
        <code className="break-all">{loaded.sourcePath}</code>. Tiering,
        exclusions, hard-block rejections, and URL validation happen in that
        shared module; this page only presents its result.
      </p>

      {catalog ? (
        <section
          aria-label="Catalog summary"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          <SummaryTile
            label="Data rows"
            value={catalog.summary.dataRows}
            detail="Non-blank rows in the supplied catalog file."
          />
          <SummaryTile
            label="Accepted entries"
            value={catalog.summary.acceptedEntries}
            detail="Rows that passed tier and URL checks."
          />
          <SummaryTile
            label="Tier 1 native"
            value={catalog.summary.tierCounts[tier1Label] ?? 0}
            detail="Native RSS/XML or API ready."
          />
          <SummaryTile
            label="Tier 2 bridge"
            value={catalog.summary.tierCounts[tier2Label] ?? 0}
            detail="Google News RSS bridge is the listed path."
          />
          <SummaryTile
            label="Tier 3 excluded"
            value={catalog.summary.excludedTier3}
            detail="Excluded, defunct, or social-only."
          />
          <SummaryTile
            label="Hard-block rejected"
            value={catalog.summary.rejectedHardBlock}
            detail="Rows touching the hard-blocked host."
          />
          <SummaryTile
            label="Native feed entries"
            value={catalog.summary.nativeFeedEntries}
            detail="Accepted entries routed to native RSS/XML."
          />
          <SummaryTile
            label="Google bridge entries"
            value={catalog.summary.bridgeFeedEntries}
            detail="Accepted entries with a bridge URL."
          />
        </section>
      ) : (
        <AnalysisPanel
          title="Catalog unavailable"
          description="The catalog file could not be read or parsed, so no counts or rows are shown."
        >
          <p className="m-0">
            <code className="break-all">{loaded.sourcePath}</code> could not be
            loaded: {loadError}
          </p>
          <p className="methodology-note m-0">
            No placeholder counts are displayed. Restore the file to see the
            catalog.
          </p>
        </AnalysisPanel>
      )}

      <AnalysisPanel
        title="Ingestion routing"
        description="How a catalog row becomes an attempted collection path."
      >
        <ol className="m-0 grid list-decimal gap-2 pl-5 text-sm">
          <li>
            <strong>Native first.</strong> When a native RSS/XML or API endpoint
            is listed and verified, the pipeline polls that endpoint directly.
            Tier 1 is native-ready.
          </li>
          <li>
            <strong>Fallback triggers.</strong> The bridge is considered only
            when the native path is missing, fails verification, returns
            HTML/invalid XML, is bot-challenged, or goes stale beyond policy. A
            bridge result never overrides an invalid native feed silently.
          </li>
          <li>
            <strong>Bridge-only tier.</strong> Tier 2 rows have no native
            endpoint in the catalog, so the Google News RSS bridge is the only
            listed discovery path.
          </li>
          <li>
            <strong>Tier 3 is not collected.</strong> Excluded, defunct, or
            social-only rows stay out of ingestion until a reviewed change.
          </li>
        </ol>
        <p className="methodology-note m-0">
          This page shows catalog metadata only. It has no collection run to
          summarize, so no run results are displayed.
        </p>
      </AnalysisPanel>

      <AnalysisPanel
        title="Google News RSS URL previews"
        description="Generated on this server by src/modules/sources/google-news-rss.ts; every URL is wrapped by buildGoogleNewsRssUrl. Read-only."
      >
        <div className="grid gap-3">
          {googleNewsPreviews.map((example) => (
            <GoogleNewsPreviewBlock
              key={example.label}
              label={example.label}
              description={example.description}
              result={example.result}
            />
          ))}
        </div>
        <p className="methodology-note m-0">
          Previews show URL construction only. They are not verified working
          queries and do not grant collection permission.
        </p>
      </AnalysisPanel>

      <AnalysisPanel
        title="Excluded and rejected rows"
        description="Typed outcomes from the shared parser. Tier 3 exclusion is a catalog policy, not an error."
      >
        {catalog ? (
          catalog.rejections.length === 0 ? (
            <p className="m-0" role="status">
              No rows were excluded or rejected.
            </p>
          ) : (
            <div className="grid gap-3">
              <p className="m-0 text-sm opacity-70" role="status">
                {catalog.rejections.length} row
                {catalog.rejections.length === 1 ? "" : "s"} excluded or
                rejected ·{" "}
                {Object.entries(
                  catalog.rejections.reduce<Record<string, number>>(
                    (counts, rejection) => {
                      counts[rejection.code] =
                        (counts[rejection.code] ?? 0) + 1;
                      return counts;
                    },
                    {},
                  ),
                )
                  .map(
                    ([code, count]) =>
                      `${rejectionLabels[code as AggregatorCatalogRejectionCode] ?? code}: ${count}`,
                  )
                  .join(" · ")}
              </p>
              <ul className="m-0 grid list-none gap-2 p-0 text-sm">
                {catalog.rejections.map((rejection) => (
                  <li
                    key={`${rejection.rowNumber}-${rejection.code}`}
                    className="grid gap-1 rounded-xl border border-base-300 bg-base-100 p-3"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="badge badge-outline badge-sm">
                        Row {rejection.rowNumber}
                      </span>
                      <strong>
                        {rejection.outletName || "(unnamed outlet)"}
                      </strong>
                      <span className="badge badge-warning badge-outline badge-sm">
                        {rejectionLabels[rejection.code]}
                      </span>
                      <code className="text-xs opacity-70">
                        {rejection.code}
                      </code>
                    </span>
                    {/* Free text only: a hard-blocked host is never a link. */}
                    <span className="table-secondary break-words">
                      {rejection.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : (
          <p className="m-0">
            No rejections are shown because the catalog file is unavailable.
          </p>
        )}
      </AnalysisPanel>

      <AnalysisPanel
        title="Source catalog"
        description="Filter by tier, category, or outlet. Native and bridge URLs are linked only when they are http(s) and not on a hard-blocked host."
      >
        {catalog ? (
          <AggregatorTable
            rows={buildTableRows(catalog, display)}
            categories={categoryOptions(catalog.entries)}
            tiers={tierOptions(catalog.entries)}
          />
        ) : (
          <p className="m-0">
            No rows are shown because the catalog file is unavailable.
          </p>
        )}
      </AnalysisPanel>
    </div>
  );
}
