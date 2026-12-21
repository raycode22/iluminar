import type {
  PublisherResearchView,
  ResearchFindingStatus,
  ResearchProposal,
} from "@/modules/research/evidence-research";

const statusOrder: ResearchFindingStatus[] = [
  "verified",
  "escalated",
  "proposed",
  "needs_more_evidence",
  "rejected",
];

const statusLabels: Record<ResearchFindingStatus, string> = {
  proposed: "Proposed",
  needs_more_evidence: "Needs more evidence",
  escalated: "Escalated",
  verified: "Verified",
  rejected: "Rejected",
};

const findingTypeLabels: Record<string, string> = {
  ownership: "Ownership",
  affiliation: "Affiliation",
  funding: "Funding",
  syndication: "Syndication",
  conflict_disclosure: "Conflict disclosure",
  identity: "Identity",
  other: "Other",
};

function findingTypeLabel(value: string): string {
  return findingTypeLabels[value] ?? value.replaceAll("_", " ");
}

function ProposalCard({ proposal }: { proposal: ResearchProposal }) {
  const verified = proposal.evidenceState === "verified";
  return (
    <li className="grid gap-1 rounded-xl border border-base-300 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-sm">
          {findingTypeLabel(proposal.findingType)}
        </strong>
        <span
          className={`signal-chip${verified ? "" : " signal-chip-warning"}`}
        >
          {verified ? "Verified by a human reviewer" : "Unverified proposal"}
        </span>
        <span className="signal-chip">{statusLabels[proposal.status]}</span>
      </div>
      <p className="m-0 text-sm">{proposal.summary}</p>
      <p className="m-0 text-xs opacity-70">
        Proposed relationship:{" "}
        {proposal.proposedRelationshipType ?? "not specified"} · Related entity:{" "}
        {proposal.proposedRelatedEntityName ?? "not linked"}
      </p>
      {verified ? null : (
        <p className="m-0 text-xs opacity-70">
          This is a proposal under review, not a confirmed relationship.
        </p>
      )}
    </li>
  );
}

export function PublisherResearchSection({
  view,
  subjectLinked,
}: {
  view: PublisherResearchView | null;
  subjectLinked: boolean;
}) {
  return (
    <section
      className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-5"
      aria-labelledby="publisher-research-heading"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="publisher-research-heading" className="text-base font-bold">
          Research findings
        </h2>
        {view ? (
          <span
            className={`signal-chip${view.state === "verified_research" ? "" : " signal-chip-warning"}`}
          >
            {view.state === "verified_research"
              ? "Verified research on record"
              : "No verified research"}
          </span>
        ) : null}
      </div>
      <p className="m-0 text-xs opacity-70">
        Separate from orientation. A finding is a proposal until a human
        verifies it, and a documented relationship is not evidence of misconduct
        or editorial interference.
      </p>

      {!subjectLinked ? (
        <p className="m-0 rounded-xl border border-base-300 p-3 text-sm">
          <strong>No research record can be matched.</strong> This publisher
          name does not match a registered source entity, so no findings are
          attached. Nothing is inferred from the provider-supplied name.
        </p>
      ) : !view ? (
        <p className="m-0 rounded-xl border border-base-300 p-3 text-sm">
          <strong>Research record unavailable.</strong> The stored findings
          could not be read. No relationship is shown or inferred.
        </p>
      ) : (
        <>
          <p className="m-0 text-sm">{view.stateDisclosure}</p>
          <ul className="flex list-none flex-wrap gap-2 p-0">
            {statusOrder.map((status) => (
              <li key={status}>
                <span className="signal-chip">
                  {statusLabels[status]}: {view.counts[status]}
                </span>
              </li>
            ))}
          </ul>
          <div className="grid gap-2">
            <h3 className="m-0 text-sm font-bold">Relationship proposals</h3>
            {view.proposals.length === 0 ? (
              <p className="m-0 rounded-xl border border-base-300 p-3 text-sm">
                No relationship proposals are recorded for this publisher.
              </p>
            ) : (
              <ul className="grid list-none gap-2 p-0">
                {view.proposals.map((proposal) => (
                  <ProposalCard key={proposal.findingId} proposal={proposal} />
                ))}
              </ul>
            )}
          </div>
          <p className="m-0 text-xs opacity-70">{view.disclosure}</p>
        </>
      )}
    </section>
  );
}
