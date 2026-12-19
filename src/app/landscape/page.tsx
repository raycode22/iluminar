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
