import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { getMediaLandscape } from "@/modules/sources/landscape";

export const dynamic = "force-dynamic";

export default async function LandscapePage() {
  let landscape: Awaited<ReturnType<typeof getMediaLandscape>>;
  try {
    landscape = await getMediaLandscape();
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

  const states = [
    ["Registered directory sources", landscape.registeredSources],
    ["Verified feeds", landscape.verifiedFeeds],
    ["Authorized sources", landscape.authorizedSources],
    ["Active sources", landscape.activeSources],
    ["Sources with successful ingestion", landscape.ingestedSources],
    ["Unique publisher outlets", landscape.uniquePublishers],
    ["Parent publishing groups", landscape.parentGroups],
    [
      "Confirmed independent publishers",
      landscape.confirmedIndependentPublishers,
    ],
    ["Publishers with unknown ownership", landscape.unknownOwnershipPublishers],
  ] as const;

  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 1 · Media Landscape"
        title="Media landscape"
        description="Registered, verified, authorized, active, and ingested are separate states. Directory registration is not authorization, and a verified feed is not permission to collect."
      />
      <AnalysisPanel
        title="Source state summary"
        description="Counts are derived from persisted records only."
      >
        <dl className="coverage-count-list">
          {states.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div>
            <dt>Verified geographic metadata</dt>
            <dd>{landscape.regionalSources} source(s)</dd>
          </div>
          <div>
            <dt>Languages recorded on endpoints</dt>
            <dd>{landscape.languages.join(", ") || "None"}</dd>
          </div>
        </dl>
        <p className="method-note">
          A publisher group counts once. Several outlets under one documented
          parent are not treated as independent, and independence is only
          counted when evidence explicitly asserts it.
        </p>
        {landscape.multiOutletGroups.length > 0 ? (
          <ul className="story-list">
            {landscape.multiOutletGroups.map((group) => (
              <li key={group.groupId}>
                Shared group: {group.members.join(", ")}
              </li>
            ))}
          </ul>
        ) : (
          <p className="table-secondary">
            No multi-outlet publisher groups are documented for the observed
            sources.
          </p>
        )}
      </AnalysisPanel>

      <AnalysisPanel
        title="Source states"
        description="Authorization reflects the latest recorded policy decision."
      >
        <div
          className="table-scroll-region"
          role="region"
          aria-label="Source states"
          tabIndex={0}
        >
          <table className="table table-zebra data-table">
            <thead>
              <tr>
                <th scope="col">Publisher / endpoint</th>
                <th scope="col">Feed</th>
                <th scope="col">Authorization</th>
                <th scope="col">Active</th>
                <th scope="col">Articles</th>
                <th scope="col">Language / geography</th>
              </tr>
            </thead>
            <tbody>
              {landscape.rows.map((row) => (
                <tr key={row.endpointId}>
                  <th scope="row">
                    {row.publisherName}
                    <span className="table-secondary break-all">
                      {row.feedUrl}
                    </span>
                  </th>
                  <td>{row.feedVerificationStatus.replaceAll("_", " ")}</td>
                  <td>
                    {row.authorizationStatus?.replaceAll("_", " ") ??
                      "Not reviewed"}
                    <span className="table-secondary">
                      Approval: {row.approvalStatus ?? "none"}
                    </span>
                  </td>
                  <td>
                    {row.endpointStatus === "active" && !row.deactivatedAt
                      ? "Active"
                      : row.endpointStatus}
                  </td>
                  <td>{row.articleCount}</td>
                  <td>
                    {row.language ?? "Not verified"}
                    <span className="table-secondary">
                      {row.geographicCoverage.join(", ") ||
                        "Geography not verified"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AnalysisPanel>
    </div>
  );
}
