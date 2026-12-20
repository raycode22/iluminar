import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { SourceIntelligence } from "@/components/source-intelligence";
import { getSourceIntelligence } from "@/modules/sources/intelligence";

export const dynamic = "force-dynamic";

export default async function LandscapePage() {
  let intelligence: Awaited<ReturnType<typeof getSourceIntelligence>>;
  try {
    intelligence = await getSourceIntelligence();
  } catch {
    return (
      <div className="analysis-page">
        <PageIntro
          eyebrow="Layer 1 · Media Landscape"
          title="Media landscape"
          description="Registered source states and documented publisher relationships."
        />
        <p className="registry-message registry-error" role="alert">
          Source landscape data is temporarily unavailable. No synthetic figures
          are substituted.
        </p>
      </div>
    );
  }

  const { summary } = intelligence;
  const measures = [
    ["Registered sources", summary.registeredSources],
    ["Registered publishers", summary.registeredPublishers],
    [
      "Publishers with verified identity",
      summary.publishersWithVerifiedIdentity,
    ],
    ["Publishers with active ingestion", summary.publishersWithActiveIngestion],
    [
      "Publishers with collected articles",
      summary.publishersWithCollectedArticles,
    ],
    [
      "Publishers with unique contributions",
      summary.publishersWithUniqueContributions,
    ],
    ["Verified parent organizations", summary.verifiedParentOrganizations],
    [
      "Confirmed independent publishers",
      summary.confirmedIndependentPublishers,
    ],
    ["Publishers with unknown ownership", summary.unknownOwnershipPublishers],
  ] as const;

  const sourceDenominator = intelligence.rows.length;
  let sourcesWithGeography = 0;
  let sourcesWithLanguage = 0;
  const geographicCounts = new Map<string, number>();
  const languageCounts = new Map<string, number>();
  for (const row of intelligence.rows) {
    const focuses = [
      ...new Set(
        row.geographicFocus.map((value) => value.trim()).filter(Boolean),
      ),
    ];
    if (focuses.length > 0) sourcesWithGeography += 1;
    for (const focus of focuses.length > 0 ? focuses : ["Not supplied"]) {
      geographicCounts.set(focus, (geographicCounts.get(focus) ?? 0) + 1);
    }
    const language = row.language?.trim();
    if (language) sourcesWithLanguage += 1;
    const languageKey = language || "Not supplied";
    languageCounts.set(languageKey, (languageCounts.get(languageKey) ?? 0) + 1);
  }
  const sortCounts = (counts: Map<string, number>) =>
    [...counts.entries()].sort(
      (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
    );
  const geographicEntries = sortCounts(geographicCounts);
  const languageEntries = sortCounts(languageCounts);

  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 1 · Media Landscape"
        title="Media landscape"
        description="Registered, verified, authorized, active, and ingested are separate states. Directory registration is not authorization, and a verified feed is not permission to collect."
      />
      <AnalysisPanel
        title="Publisher and source measures"
        description="Every measure has an explicit unit. Independent publishers are counted only from verified relationships."
      >
        <dl className="coverage-count-list">
          {measures.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="method-note">
          Multi-feed and provider observations are not independent publishers.
          Syndication is not treated as common ownership, and this monitored set
          is not representative of all Philippine media.
        </p>
      </AnalysisPanel>
      <AnalysisPanel
        title="Regional and language representation"
        description={`Counts are source endpoints in this registered and collected view (denominator: ${sourceDenominator}). A source may name more than one geographic focus, so geographic counts can exceed the denominator.`}
      >
        <dl className="coverage-count-list">
          <div>
            <dt>Source endpoints in this view</dt>
            <dd>{sourceDenominator}</dd>
          </div>
          <div>
            <dt>With a recorded geographic focus</dt>
            <dd>
              {sourcesWithGeography} of {sourceDenominator}
            </dd>
          </div>
          <div>
            <dt>With a recorded language</dt>
            <dd>
              {sourcesWithLanguage} of {sourceDenominator}
            </dd>
          </div>
        </dl>
        {sourceDenominator === 0 ? (
          <p role="status">No source endpoints are registered in this view.</p>
        ) : (
          <>
            <h3 className="reader-panel-subheading">
              Geographic focus (sources naming each)
            </h3>
            <ul className="publisher-list">
              {geographicEntries.map(([label, count]) => (
                <li key={label}>
                  <div className="publisher-list-row">
                    <span className="publisher-list-name">{label}</span>
                    <strong>
                      {count} of {sourceDenominator} sources
                    </strong>
                  </div>
                  <span className="publisher-bar" aria-hidden="true">
                    <i
                      style={{
                        width: `${Math.max(
                          (count / sourceDenominator) * 100,
                          2,
                        )}%`,
                      }}
                    />
                  </span>
                </li>
              ))}
            </ul>
            <h3 className="reader-panel-subheading">Language (sources)</h3>
            <ul className="publisher-list">
              {languageEntries.map(([label, count]) => (
                <li key={label}>
                  <div className="publisher-list-row">
                    <span className="publisher-list-name">{label}</span>
                    <strong>
                      {count} of {sourceDenominator} sources
                    </strong>
                  </div>
                  <span className="publisher-bar" aria-hidden="true">
                    <i
                      style={{
                        width: `${Math.max(
                          (count / sourceDenominator) * 100,
                          2,
                        )}%`,
                      }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="method-note">
          This is the registered and collected sample, not national media.
          Missing metadata is shown as “Not supplied”, never inferred.
        </p>
      </AnalysisPanel>
      <AnalysisPanel
        title="Source ingestion health"
        description="Health, verification, authorization, metadata completeness, attribution, duplicates, and relevance by source."
      >
        <SourceIntelligence
          rows={intelligence.rows.map((row) => ({
            endpointId: row.endpointId,
            publisherName: row.publisherName,
            channel: row.channel,
            feedVerificationStatus: row.feedVerificationStatus,
            active: row.active,
            authorizationStatus: row.authorizationStatus,
            lastSuccessfulCollection:
              row.lastSuccessfulCollection instanceof Date
                ? row.lastSuccessfulCollection.toISOString()
                : row.lastSuccessfulCollection,
            latestRunStatus: row.latestRunStatus,
            failureReason: row.failureReason,
            health: row.health,
            metadata: {
              score: row.metadata.score,
              missing: row.metadata.missing,
              denominator: row.metadata.denominator,
            },
            attributionCompleteness: row.attributionCompleteness,
            relevance: row.relevance,
            duplicateRate: row.duplicateRate,
            unresolvedRecords: row.unresolvedRecords,
            geographicFocus: row.geographicFocus,
            language: row.language,
          }))}
        />
      </AnalysisPanel>
    </div>
  );
}
